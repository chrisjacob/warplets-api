"""Unsigned fixed-profile native Presale + DAMM instructions, independently checked."""
from base64 import b64encode
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
from runpy import run_path
from shutil import which
from struct import pack
from subprocess import Popen, PIPE

from solders.instruction import AccountMeta, Instruction
from solders.pubkey import Pubkey

HERE = Path(__file__).resolve().parent
presale = run_path(str(HERE.parent / "devnet-refund/adapter.py"))
pool = run_path(str(HERE.parent / "devnet-pool/adapter.py"))
PRESALE, DAMM, TOKEN, NATIVE, ATA = presale["PRESALE"], pool["DAMM"], pool["TOKEN"], pool["NATIVE"], pool["ATA"]
MEMO = Pubkey.from_string("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")
instructions = presale["instructions"]
AMOUNT, FLOOR, MAXIMUM, ALLOCATION = 250_000, 10_000_000, 100_000_000, 400_000_000 * 10**9


def reference(creator, mint, base, nft, buyers, rent, start, end):
    """Reconstruct every instruction without the JS SDK using the pinned sibling layouts."""
    profiles = [presale["reference"](dict(creator=creator, base=base, mint=mint, buyer=b), rent, start)
                for b in buyers]
    liquidity, plan = pool["expected"](creator, mint, nft, buyers[0], rent)
    first = profiles[0]["setup"]
    rows = [{short: entry["setup"]["addresses"][long] for short, long in
             [("base", "buyerBase"), ("quote", "buyerQuote"), ("escrow", "escrow")]} for entry in profiles]
    addresses = {k: v for k, v in first["addresses"].items() if k not in ("buyerQuote", "buyerBase", "escrow")}
    addresses.update({k: v for k, v in liquidity.items() if k not in ("traderQuote", "traderBase")})
    authority = Pubkey.find_program_address([b"presale_authority"], PRESALE)[0]
    event = Pubkey.find_program_address([b"__event_authority"], PRESALE)[0]
    addresses["authority"] = str(authority)
    keys = {k: Pubkey.from_string(v) for k, v in addresses.items()}
    sale = keys["address"]
    system = Pubkey.default()

    def native(name, args, metas, writable, signers):
        data = sha256(("global:" + name).encode()).digest()[:8] + args
        return Instruction(PRESALE, data, [AccountMeta(k, i in signers, i in writable)
                                         for i, k in enumerate(metas)])

    def create(payer, owner, account, asset, idempotent=False):
        return Instruction(ATA, bytes([1]) if idempotent else bytes(),
                           [AccountMeta(k, i == 0, i < 2) for i, k in
                            enumerate([payer, account, owner, asset, system, TOKEN])])

    init = (sha256(b"global:initialize_presale").digest()[:8]
            + pack("<4Q4B", MAXIMUM, FLOOR, start, end, 2, 1, 0, 0)
            + bytes(30) + pack("<H3Q", 0, 0, 30 * 86400, end) + bytes(24 + 32)
            + pack("<I3QH", 1, 1, MAXIMUM, ALLOCATION, 0) + bytes(32 + 4))
    setup = {"mint": plan["mint"], "initialize": [Instruction(PRESALE, init,
             instructions(first["initialize"])[0].accounts)]}
    withdraw = native("creator_withdraw", bytes(4), [sale, authority, keys["creatorQuote"], creator,
                      TOKEN, MEMO, event, PRESALE, keys["quoteVault"], NATIVE], [0, 2, 8], [3])
    opening = [create(creator, creator, keys["creatorQuote"], NATIVE, True), withdraw, *plan["open"][-2:]]

    def group(action, indices):
        if action == "open":
            return opening
        if action == "inspect":
            return []
        if action == "admit":
            groups = [instructions(profiles[i]["admit"]["packets"]) for i in indices]
            return [groups[0][0], *(items[1] for items in groups), groups[-1][2]]
        ixs = []
        for i in indices:
            buyer = buyers[i]
            account, quote, asset = (Pubkey.from_string(rows[i][k]) for k in ("escrow", "quote", "base"))
            if action in ("claim", "claimSponsored"):
                payer = buyer if action == "claim" else creator
                claim = native("claim", bytes(4), [sale, keys["baseVault"], mint, authority, account,
                               asset, buyer, TOKEN, MEMO, event, PRESALE], [0, 1, 4, 5], [6])
                ixs += [create(payer, buyer, asset, mint, action == "claim"), claim]
            else:
                direct = instructions(profiles[i]["deposit"]["packets"])
                if action == "sponsored":
                    wrap = Instruction(system, pack("<IQ", 2, AMOUNT),
                                       [AccountMeta(creator, True, True), AccountMeta(quote, False, True)])
                    close = Instruction(TOKEN, bytes([9]), [AccountMeta(quote, False, True),
                                        AccountMeta(creator, False, True), AccountMeta(buyer, True, False)])
                    ixs += [create(creator, buyer, quote, NATIVE), wrap, direct[2], direct[3], close]
                elif action == "deposit":
                    ixs += direct
                else:
                    raise ValueError("Unexpected group")
        return ixs

    return addresses, rows, setup, group


@contextmanager
def sdk(*, creator, mint, base, nft, buyers, mint_rent, start, duration=900):
    buyers = tuple(buyers)
    roles = dict(creator=creator, base=base, mint=mint, nft=nft)
    keys = [*roles.values(), *buyers]
    if len(keys) != 44 or not all(isinstance(k, Pubkey) and k.is_on_curve() for k in keys) or len(set(keys)) != 44:
        raise ValueError("Expected four distinct roles plus 40 distinct buyers")
    if type(start) is not int or type(duration) is not int or duration not in (780, 900) or type(mint_rent) is not int:
        raise ValueError("Invalid schedule or rent")
    end = start + duration
    addresses, rows, setup, group = reference(creator, mint, base, nft, buyers, mint_rent, start, end)
    identities = {name: str(k) for name, k in roles.items()}
    node = which("node")
    if not node:
        raise RuntimeError("Node missing")
    env = {name: os.environ[name] for name in ("SystemRoot", "TEMP", "TMP") if name in os.environ}
    with Popen([node, "--no-addons", "adapter.mjs"], cwd=HERE, stdin=PIPE, stdout=PIPE,
               env=env, encoding="utf-8", text=True) as process:
        def build(action, *, state=None, now=None, indices=(), escrows=()):
            request = dict(**identities, mintRent=str(mint_rent), action=action, start=start,
                           duration=duration, buyers=list(map(str, buyers)))
            indices = list(indices)
            if action == "setup":
                if state is not None or now is not None or indices or escrows:
                    raise ValueError("Setup takes no state")
            else:
                limits = {"admit": 5, "deposit": 3, "sponsored": 3, "open": 0,
                          "claim": 1, "claimSponsored": 1, "inspect": 0}
                if action not in limits or type(state) is not bytes or len(state) != 1272 or type(now) is not int:
                    raise ValueError("Invalid snapshot")
                if (not all(type(i) is int and 0 <= i < 40 for i in indices) or indices != sorted(set(indices))
                        or not int(limits[action] > 0) <= len(indices) <= limits[action]):
                    raise ValueError("Invalid batch")
                if action in ("deposit", "sponsored", "admit"):
                    if not start <= now < end:
                        raise ValueError("Funding closed")
                elif now < end or (action.startswith("claim") and now == end):
                    raise ValueError("Not open")
                count = 0 if action == "admit" else (len(indices) or 40)
                if len(escrows) != count or not all(type(data) is bytes and len(data) == 200 for data in escrows):
                    raise ValueError("Invalid escrow set")
                request.update(state=b64encode(state).decode(), indices=indices, now=now,
                               escrows=[b64encode(data).decode() for data in escrows])
            process.stdin.write(json.dumps(request) + "\n")
            process.stdin.flush()
            line = process.stdout.readline()
            if not line:
                raise RuntimeError("SDK adapter stopped")
            result = json.loads(line)
            header = dict(program=str(PRESALE), action=action, addresses=addresses, rows=rows, start=start,
                          end=end, deposit=str(AMOUNT), minimum=str(FLOOR), maximum=str(MAXIMUM))
            if any(result.get(k) != v for k, v in header.items()):
                raise ValueError("Unexpected accounts, profile or sale state")
            expected = setup if action == "setup" else {"packets": group(action, indices)}
            for name, packets in expected.items():
                if instructions(result[name]) != packets:
                    raise ValueError(f"Unexpected {name} instruction")
            return result

        try:
            yield build
        finally:
            process.stdin.close()
            if process.wait(timeout=15):
                raise RuntimeError("SDK adapter failed")
