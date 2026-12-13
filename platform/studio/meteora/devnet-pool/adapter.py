"""Unsigned instruction adapter. Pass only public data to Node via stdin."""
from base64 import b64decode, b64encode
from contextlib import contextmanager
from hashlib import sha256
import json
from math import isqrt
import os
from pathlib import Path
from shutil import which
from struct import pack
from subprocess import Popen, PIPE

from solders.instruction import AccountMeta, Instruction
from solders.pubkey import Pubkey

HERE = Path(__file__).resolve().parent
DAMM = Pubkey.from_string("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG")


def instructions(packets):
    """Decode unsigned packets only. Validate program, data and account intent separately before signing."""
    return [Instruction(Pubkey.from_string(packet["program"]), b64decode(packet["data"], validate=True),
                        [AccountMeta(Pubkey.from_string(k["pubkey"]), k["isSigner"], k["isWritable"])
                         for k in packet["keys"]]) for packet in packets]


# A fixed interface contract for the local rehearsal. Derive every PDA and encode
# every allowed instruction independently of the JavaScript SDK. Never accept an
# extra signer, optional leg, route, approval, output address or wider minimum.
TOKEN = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
TOKEN22 = Pubkey.from_string("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb")
NATIVE = Pubkey.from_string("So11111111111111111111111111111111111111112")
ATA = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
A, B = 400_000_000 * 10**9, 10_000_000
SQRT = isqrt((B << 128) // A)
DELTA = A * SQRT
LOCKED = DELTA - (100 << 64)


def expected(creator, mint, nft, trader, rent):
    def pda(*seeds, program=DAMM):
        return Pubkey.find_program_address([bytes(s) for s in seeds], program)[0]

    def ata(owner, mint):
        return pda(owner, TOKEN, mint, program=ATA)

    pool = pda(b"cpool", *sorted([bytes(mint), bytes(NATIVE)], reverse=True))
    addresses = dict(
        pool=pool, position=pda(b"position", nft), positionNftAccount=pda(b"position_nft_account", nft),
        tokenAVault=pda(b"token_vault", mint, pool), tokenBVault=pda(b"token_vault", NATIVE, pool),
        poolAuthority=pda(b"pool_authority"), creatorBase=ata(creator, mint), creatorQuote=ata(creator, NATIVE),
        traderBase=ata(trader, mint), traderQuote=ata(trader, NATIVE))
    accounts = dict(**addresses, mint=mint, creator=creator, nft=nft, trader=trader, wsol=NATIVE,
                    spl=TOKEN, ata=ATA, token22=TOKEN22, system=Pubkey.default(), amm=DAMM,
                    event=pda(b"__event_authority"), badgeA=pda(b"token_badge", mint),
                    badgeB=pda(b"token_badge", NATIVE))

    def ix(program, metas, data):
        keys = [AccountMeta(accounts[key.rstrip("*!")], "!" in key, "*" in key) for key in metas.split()]
        return Instruction(accounts[program], data, keys)

    def native(name, metas, params=b""):
        return ix("amm", metas, sha256(("global:" + name).encode()).digest()[:8] + params)

    def create(owner, asset):
        token = "mint" if asset == "Base" else "wsol"
        return ix("ata", f"{owner}*! {owner}{asset}* {owner} {token} system spl", b"\x01")

    def wrap(owner, amount):
        return [ix("system", f"{owner}*! {owner}Quote*", pack("<IQ", 2, amount)),
                ix("spl", f"{owner}Quote*", b"\x11")]

    def close(owner):
        return ix("spl", f"{owner}Quote* {owner}* {owner}!", b"\x09")

    def swap(buy):
        token_in, token_out = ("traderQuote", "traderBase") if buy else ("traderBase", "traderQuote")
        amount, minimum = (100_000, 3_921_180_314_882_661) if buy else (100_000 * 10**9, 2523)
        return native("swap2", f"poolAuthority pool* {token_in}* {token_out}* tokenAVault* tokenBVault* "
                      "mint wsol trader! spl spl amm event amm", pack("<QQB", amount, minimum, 0))

    fees = pack("<QHQQBHBB", 900_000_000, 10, 9, 89_000_000, 0, 5000, 0, 0)
    params = fees + bytes(16) + b"\xff" * 16 + b"\0" + DELTA.to_bytes(16, "little")
    params += SQRT.to_bytes(16, "little") + bytes([1, 2, 0])
    groups = {
        "mint": [
            ix("system", "creator*! mint*!", pack("<IQQ", 0, rent, 82) + bytes(TOKEN)),
            ix("spl", "mint*", bytes([20, 9]) + bytes(creator) + b"\0"),
            create("creator", "Base"),
            ix("spl", "mint* creatorBase* creator!", pack("<BQ", 7, 10**18)),
            ix("spl", "mint* creator!", bytes([6, 0, 0]))],
        "open": [create("creator", "Base"), create("creator", "Quote"), *wrap("creator", B),
                 native("initialize_customizable_pool",
                        "creator nft*! positionNftAccount* creator*! poolAuthority pool* position* mint wsol "
                        "tokenAVault* tokenBVault* creatorBase* creatorQuote* spl spl token22 system event "
                        "amm badgeA badgeB", params),
                 native("permanent_lock_position", "pool* position* positionNftAccount creator! event amm",
                        LOCKED.to_bytes(16, "little"))],
        "buy": [create("trader", "Quote"), create("trader", "Base"), *wrap("trader", 100_000),
                swap(True), close("trader")],
        "sell": [create("trader", "Base"), create("trader", "Quote"), swap(False), close("trader")],
        "claim": [create("creator", "Base"), create("creator", "Quote"),
                  native("claim_position_fee", "poolAuthority pool position* creatorBase* creatorQuote* "
                         "tokenAVault* tokenBVault* mint wsol positionNftAccount creator! spl spl event amm"),
                  close("creator")],
    }
    return {name: str(key) for name, key in addresses.items()}, groups


def check_response(action, result, addresses, groups):
    allowed = {"action", "addresses", "program", "seed", "locked"}
    allowed.update({"mint", "open"} if action == "setup" else {"before"})
    if action in ("buy", "sell", "claim"):
        allowed.update({"packets", "output"})
    if action in ("buy", "sell"):
        allowed.update({"input", "fee"})
    if (set(result) != allowed or result.get("action") != action or result.get("program") != str(DAMM)
            or result.get("addresses") != addresses or result.get("seed") != str(B)
            or result.get("locked") != str(LOCKED)):
        raise ValueError("Unsupported terms or stale snapshot")
    names = ["mint", "open"] if action == "setup" else (["packets"] if action != "inspect" else [])
    for name in names:
        decoded = instructions(result[name])
        if decoded != groups[name if name != "packets" else action]:
            raise ValueError("Instruction mismatch")
    if action != "setup":
        # Additional independent postconditions for this exact test book.
        state = {
            "buy": (A, B, B, 0, 0, 0, 0),
            "sell": (396_078_819_685_117_339, 10_099_400, 10_100_000, 200, 400, 400, 0),
            "claim": (396_178_819_685_117_339, 10_096_861, 10_097_477, 205, 410, 411, 0),
            "inspect": (396_178_819_685_117_339, 10_096_861, 10_097_067, 205, 410, 411, 410),
        }[action]
        keys = ("base", "quote", "vaultB", "protocol", "compounded", "accrued", "claimed")
        if (result["before"]["vaultA"] != str(state[0]) or
                tuple(result["before"][key] for key in keys) != tuple(map(str, state))):
            raise ValueError("State mismatch")
    if action in ("buy", "sell", "claim") and result["output"] != {
            "buy": "3921180314882661", "sell": "2523", "claim": "410"}[action]:
        raise ValueError("Quote mismatch")
    if action in ("buy", "sell") and (result["input"], result["fee"]) != {
            "buy": ("100000", "1000"), "sell": ("100000000000000", "26")}[action]:
        raise ValueError("Fee mismatch")


@contextmanager
def sdk(*, creator, mint, nft, trader, mint_rent):
    """One fixed set of four public keys, mint rent in lamports. All account inputs are public bytes."""
    roles = dict(creator=creator, mint=mint, nft=nft, trader=trader)
    if not all(isinstance(key, Pubkey) for key in roles.values()) or type(mint_rent) is not int:
        raise TypeError("Expected four Pubkey objects and integer mint rent")
    if len(set(roles.values())) != 4 or any(not key.is_on_curve() for key in roles.values()):
        raise ValueError("Use four distinct public keys")
    if not 0 < mint_rent <= 2_000_000:
        raise ValueError("Unsupported rent")
    addresses, groups = expected(creator, mint, nft, trader, mint_rent)
    base = {name: str(key) for name, key in roles.items()}
    # Avoid propagating user secrets, wallet configuration or Node preload flags.
    node = which("node")
    if not node:
        raise RuntimeError("Node not found")
    env = {name: os.environ[name] for name in ("SystemRoot", "TEMP", "TMP") if name in os.environ}
    with Popen([node, "--no-addons", "adapter.mjs"], cwd=HERE, stdin=PIPE, stdout=PIPE,
               env=env, encoding="utf-8", text=True) as process:
        def build(action, *, pool=None, position=None, now=None):
            if type(action) is not str:
                raise ValueError("Invalid action")
            request = dict(**base, mintRent=str(mint_rent), action=action)
            if action == "setup":
                if (pool, position, now) != (None, None, None):
                    raise ValueError("Setup takes no state")
            elif action in ("buy", "sell", "claim", "inspect"):
                if (type(pool) is not bytes or len(pool) != 1112 or type(position) is not bytes
                        or len(position) != 408 or type(now) is not int):
                    raise ValueError("Invalid snapshot")
                request.update(poolState=b64encode(pool).decode(), positionState=b64encode(position).decode(), now=now)
            else:
                raise ValueError("Unknown action")
            process.stdin.write(json.dumps(request) + "\n")
            process.stdin.flush()
            line = process.stdout.readline()
            if not line:
                raise RuntimeError("SDK adapter stopped")
            result = json.loads(line)
            check_response(action, result, addresses, groups)
            if action != "setup" and not 0 < result["before"]["activation"] <= now - 90:
                raise ValueError("Invalid activation")
            return result

        try:
            yield build
        finally:
            process.stdin.close()
            if process.wait(timeout=15):
                raise RuntimeError("SDK adapter failed")
