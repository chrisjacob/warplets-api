"""Unsigned instructions for one fixed synthetic failed-sale profile."""
from base64 import b64decode, b64encode
from contextlib import contextmanager
from pathlib import Path
from subprocess import Popen, PIPE
from shutil import which
import os
import json
from hashlib import sha256
from struct import pack

from solders.instruction import AccountMeta, Instruction
from solders.pubkey import Pubkey

HERE = Path(__file__).resolve().parent
PRESALE = Pubkey.from_string("presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj")


def instructions(packets):
    """Caller must independently verify account, instruction and signing intent."""
    return [Instruction(Pubkey.from_string(packet["program"]), b64decode(packet["data"], validate=True),
                        [AccountMeta(Pubkey.from_string(k["pubkey"]), k["isSigner"], k["isWritable"])
                         for k in packet["keys"]]) for packet in packets]


def reference(roles, mint_rent, start):
    """Independent reconstruction from the IDL and legacy token instruction layouts."""
    creator, base, mint, buyer = [roles[name] for name in ("creator", "base", "mint", "buyer")]
    token = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
    quote = Pubkey.from_string("So11111111111111111111111111111111111111112")
    ata = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
    memo = Pubkey.from_string("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")
    metadata = Pubkey.from_string("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s")
    system = Pubkey.default()

    def derive(*seeds, program=PRESALE):
        return Pubkey.find_program_address([bytes(seed) for seed in seeds], program)[0]

    def associated(owner, asset):
        return derive(owner, token, asset, program=ata)

    def discriminator(name):
        return sha256(("global:" + name).encode("ascii")).digest()[:8]

    address = derive(b"presale", base, mint, quote)
    addresses = dict(address=address, baseVault=derive(b"base_vault", address),
                     quoteVault=derive(b"quote_vault", address), escrow=derive(b"escrow", address, buyer, b"\0"),
                     operator=derive(b"operator", creator, base), creatorBase=associated(creator, mint),
                     creatorQuote=associated(creator, quote), buyerQuote=associated(buyer, quote),
                     buyerBase=associated(buyer, mint))
    keys = dict(**roles, **addresses, token=token, ata=ata, quote=quote, system=system, memo=memo, program=PRESALE,
                event=derive(b"__event_authority"), authority=derive(b"presale_authority"),
                metadata=derive(b"metadata", metadata, mint, program=metadata))
    if len(set(keys.values())) != len(keys) or not all(key.is_on_curve() for key in roles.values()):
        raise ValueError("Invalid or aliased role")
    if not 0 < mint_rent <= 2_000_000 or not 1_700_000_000 <= start <= 4_000_000_000:
        raise ValueError("Rent or date outside profile")

    def packet(program, data, accounts):
        # + writable, ! signer. Preserve duplicates and original meta order.
        metas = [dict(pubkey=str(keys[name.rstrip("+!")]), isSigner="!" in name, isWritable="+" in name)
                 for name in accounts.split()]
        return dict(program=str(keys[program]), data=b64encode(data).decode("ascii"), keys=metas)

    end = start + 240
    floor, ceiling, deposit, partial = 1_000_000, 10_000_000, 250_000, 50_000
    remaining = deposit - partial
    header = dict(program=str(PRESALE), addresses={name: str(key) for name, key in addresses.items()},
                  start=start, end=end, minimum=str(floor), maximum=str(ceiling),
                  deposit=str(deposit), partial=str(partial), remainder=str(remaining))
    mint_packets = [
        packet("system", pack("<IQQ", 0, mint_rent, 82) + bytes(token), "creator+! mint+!"),
        packet("token", bytes([20, 9]) + bytes(creator) + bytes(1), "mint+"),
        packet("ata", b"\x01", "creator+! creatorBase+ creator mint system token"),
        packet("token", pack("<BQ", 7, 10**18), "mint+ creatorBase+ creator!"),
        packet("token", bytes([6, 0, 0]), "mint+ creator!"),
    ]
    # Authority whitelist, Pro Rata, unsold inventory refundable, one registry, zero fees.
    init = (discriminator("initialize_presale") + pack("<4Q4B", ceiling, floor, start, end, 2, 1, 0, 0)
            + bytes(30) + pack("<H3Q", 0, 0, 30 * 86400, end) + bytes(24 + 32)
            + pack("<I3QH", 1, 1, ceiling, 400_000_000 * 10**9, 0) + bytes(32 + 4))
    initialize = [packet("program", init, "mint address+ authority quote baseVault+ quoteVault+ creatorBase+ "
                         "creator base! creator+! token token system event program metadata")]
    admit = [
        packet("program", discriminator("create_operator"), "operator+ base creator+! system event program"),
        packet("program", discriminator("create_permissioned_escrow_with_creator") + pack("<BQ", 0, deposit) + bytes(32),
               "address+ escrow+ buyer operator base! creator+! system event program"),
        packet("program", discriminator("revoke_operator"), "operator+ creator+! event program"),
    ]
    owner_ata = packet("ata", b"\x01", "buyer+! buyerQuote+ buyer quote system token")
    fund = [
        owner_ata,
        packet("system", pack("<IQ", 2, deposit), "buyer+! buyerQuote+"),
        packet("token", b"\x11", "buyerQuote+"),
        packet("program", discriminator("deposit") + pack("<QI", deposit, 0),
               "address+ quoteVault+ quote escrow+ buyerQuote+ buyer! token event program"),
        packet("token", b"\x09", "buyerQuote+ buyer+ buyer!"),
    ]
    payout = "address+ quoteVault+ quote authority escrow+ buyerQuote+ buyer! token memo event program"
    withdraw = [owner_ata, packet("program", discriminator("withdraw") + pack("<QI", partial, 0), payout)]
    refund = [owner_ata, packet("program", discriminator("withdraw_remaining_quote") + bytes(4), payout)]

    def step(name, packets, total, refunded=0):
        return dict(**header, action=name, packets=packets, before=dict(total=str(total), refunded=str(refunded)))

    return dict(setup=dict(**header, action="setup", mint=mint_packets, initialize=initialize),
                admit=step("admit", admit, 0), deposit=step("deposit", fund, 0),
                withdraw=step("withdraw", withdraw, deposit), refund=step("refund", refund, remaining),
                inspect=step("inspect", [], remaining, remaining), refundFull=step("refundFull", refund, deposit),
                inspectFull=step("inspectFull", [], deposit, deposit))


def verify(actual, expected):
    if json.dumps(actual, sort_keys=True) != json.dumps(expected, sort_keys=True):
        raise ValueError("Unexpected packet, profile or account")


@contextmanager
def sdk(*, creator, base, mint, buyer, mint_rent, start):
    roles = dict(creator=creator, base=base, mint=mint, buyer=buyer)
    if not all(isinstance(key, Pubkey) for key in roles.values()) or type(mint_rent) is not int or type(start) is not int:
        raise TypeError("Expected four public keys, integer mint rent and start")
    expected = reference(roles, mint_rent, start)
    identities = {name: str(key) for name, key in roles.items()}
    node = which("node")
    if not node:
        raise RuntimeError("Node not found")
    env = {name: os.environ[name] for name in ("SystemRoot", "TEMP", "TMP") if name in os.environ}
    with Popen([node, "--no-addons", "adapter.mjs"], cwd=HERE, stdin=PIPE, stdout=PIPE,
               env=env, encoding="utf-8", text=True) as process:
        def build(action, *, state=None, escrow=None, now=None):
            request = dict(**identities, mintRent=str(mint_rent), action=action, start=start)
            if action == "setup":
                if (state, escrow, now) != (None, None, None):
                    raise ValueError("Setup takes no state")
            elif action in expected:
                if type(state) is not bytes or len(state) != 1272 or type(now) is not int:
                    raise ValueError("Invalid sale snapshot")
                if not (start <= now < start + 240 if action in ("admit", "deposit", "withdraw") else now >= start + 240):
                    raise ValueError("Wrong window")
                request.update(state=b64encode(state).decode(), now=now)
                if action == "admit":
                    if escrow is not None:
                        raise ValueError("Admission requires a new escrow")
                else:
                    if type(escrow) is not bytes or len(escrow) != 200:
                        raise ValueError("Invalid position")
                    request["escrow"] = b64encode(escrow).decode()
            else:
                raise ValueError("Unexpected action")
            process.stdin.write(json.dumps(request) + "\n")
            process.stdin.flush()
            line = process.stdout.readline()
            if not line:
                raise RuntimeError("SDK adapter stopped")
            result = json.loads(line)
            if result.get("action") != action or result.get("program") != str(PRESALE):
                raise ValueError("Unsupported terms or stale snapshot")
            verify(result, expected[action])
            return result

        try:
            yield build
        finally:
            process.stdin.close()
            if process.wait(timeout=15):
                raise RuntimeError("SDK adapter failed")
