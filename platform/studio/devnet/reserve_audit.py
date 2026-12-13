"""Offline public receipt audit of the three exact-floor reserve transfers.

No launcher imports, RPC, key access or signing. Signed messages authenticate
instructions. Historical balances, CPIs and finality depend on the outer
auditor's authenticated Devnet receipts. No emissions or custody claim.
"""
from base64 import b64decode, b64encode
from hashlib import sha256
from struct import pack

from solders.message import Message
from solders.pubkey import Pubkey
from solders.transaction import VersionedTransaction

if not __debug__:
    raise RuntimeError("Reserve audit requires Python assertions")

DEVNET = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
SYSTEM = "11111111111111111111111111111111"
TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
PRESALE = "presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj"
DAMM = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG"
WSOL = "So11111111111111111111111111111111111111112"
UNITS = {"cards": 100_000_000 * 10**9, "stake": 50_000_000 * 10**9, "earn": 50_000_000 * 10**9}
TOTAL = 200_000_000 * 10**9
ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def u64(n):
    assert type(n) is int and 0 <= n < 2**64
    return n


def key(value):
    result = Pubkey.from_string(value)
    assert str(result) == value
    return bytes(result)


def associated(owner, mint):
    return str(Pubkey.find_program_address([key(owner), key(TOKEN), key(mint)], Pubkey.from_string(ATA))[0])


def base58(raw):
    # Inner instructions in a base64 transaction receipt use base58 data.
    n, result = int.from_bytes(raw, "big"), ""
    while n:
        n, digit = divmod(n, 58)
        result = ALPHABET[digit] + result
    return "1" * (len(raw) - len(raw.lstrip(bytes(1)))) + result


def wire(receipt):
    encoded, kind = receipt["transaction"]
    assert kind == "base64"
    data = b64decode(encoded, validate=True)
    assert 0 < len(data) <= 1232 and b64encode(data).decode() == encoded
    tx = VersionedTransaction.from_bytes(data)
    tx.sanitize()
    tx.verify_and_hash_message()
    assert bytes(tx) == data
    return tx


def signed(label, rows, receipts, signers):
    row, receipt = rows[label], receipts[label]
    assert row["label"] == label and not row.get("simulationOnly")
    assert 0 < u64(row["slot"]) == u64(receipt["slot"])
    tx = wire(receipt)
    assert isinstance(tx.message, Message) and receipt["version"] == "legacy"
    assert row["signature"] == str(tx.signatures[0]) and row["signer"] == signers[0]
    assert row["sha256"] == sha256(bytes(tx)).hexdigest() and u64(row["bytes"]) == len(bytes(tx))
    msg, meta = tx.message, receipt["meta"]
    keys = list(map(str, msg.account_keys))
    assert len(set(keys)) == len(keys) and len(tx.signatures) == len(signers)
    assert keys[:len(signers)] == signers
    assert meta["err"] is None and not any(meta.get("loadedAddresses", {}).values())
    assert u64(meta["fee"]) == u64(row["fee"]) == 5000 * len(signers)
    pre, post = meta["preBalances"], meta["postBalances"]
    balances = {k: (u64(a), u64(b)) for k, a, b in zip(keys, pre, post, strict=True)}
    deltas = {k: b - a for k, (a, b) in balances.items()}
    assert sum(deltas.values()) == -meta["fee"]
    if "deltas" in row:
        measured = row["deltas"]
        assert all(type(v) is int and deltas[k] == v for k, v in measured.items())
        assert all(k in measured for k, v in deltas.items() if v)
    instructions = [(keys[ix.program_id_index], [keys[i] for i in ix.accounts], bytes(ix.data))
                    for ix in msg.instructions]
    return keys, instructions, meta, balances, msg.header


def token_set(entries, keys, mint):
    result = {}
    for row in entries:
        idx = u64(row["accountIndex"])
        account = keys[idx]
        assert account not in result and row["programId"] == TOKEN and row["mint"] == mint
        data = row["uiTokenAmount"]
        assert u64(data["decimals"]) == 9
        amount = u64(int(data["amount"]))
        assert str(amount) == data["amount"]
        result[account] = (row["owner"], amount)
    return result


def history(proof, rows, receipts):
    """Verify the historical reserve creation against the exact sale issuer and opening."""
    assert proof["genesis"] == DEVNET
    payer, exact, reserve = proof["payer"], proof["exact"], proof["reserves"]
    mint, source, owners, atas = reserve["mint"], reserve["source"], reserve["owners"], reserve["atas"]
    assert mint == exact["mint"] and source == exact["addresses"]["creatorBase"] == associated(payer, mint)
    assert len(exact["owners"]) == 40 and u64(exact["principal"]) == 10_000_000
    assert set(owners) == set(atas) == set(UNITS)
    roles = [payer, mint, exact["nft"], exact["base"], *exact["owners"], *owners.values()]
    assert len(set(roles)) == len(roles) and all(Pubkey.from_string(k).is_on_curve() for k in roles)
    assert not set(roles).intersection((SYSTEM, TOKEN, ATA, WSOL, PRESALE, DAMM))
    assert atas == {name: associated(owners[name], mint) for name in UNITS}
    assert len({source, *atas.values()}) == 4
    label = "live_reserves"
    assert (rows["exact_mint"]["slot"] < rows["exact_open"]["slot"] <= u64(exact["slot"])
            < rows[label]["slot"] <= u64(reserve["slot"]))
    # Fresh recipients cannot be borrowed from the other submitted profiles.
    fresh = {*owners.values(), *atas.values()}
    for other, receipt in receipts.items():
        if other != label:
            assert fresh.isdisjoint(map(str, wire(receipt).message.account_keys))

    # Match mint initialization, supply and revocation to the issuer's classic ATA.
    keys, ixs, meta, native, _ = signed("exact_mint", rows, receipts, [payer, mint])
    assert native[mint][0] == native[source][0] == 0 and min(native[mint][1], native[source][1]) > 0
    assert ixs == [
        (SYSTEM, [payer, mint], pack("<IQQ", 0, native[mint][1], 82) + key(TOKEN)),
        (TOKEN, [mint], bytes([20, 9]) + key(payer) + bytes(1)),
        (ATA, [payer, source, payer, mint, SYSTEM, TOKEN], bytes([1])),
        (TOKEN, [mint, source, payer], pack("<BQ", 7, 10**18)),
        (TOKEN, [mint, payer], bytes([6, 0, 0])),
    ]
    assert meta["preTokenBalances"] == []
    assert token_set(meta["postTokenBalances"], keys, mint) == {source: (payer, 10**18)}
    source_rent = native[source][1]

    # The separate sale audit checks all participant actions. Here require
    # the exact issuer inventory transition in the signed pool opening.
    keys, ixs, meta, native, _ = signed("exact_open", rows, receipts, [payer, exact["nft"]])
    assert [ix[0] for ix in ixs] == [ATA, PRESALE, DAMM, DAMM]
    assert ixs[1][2][:8] == sha256(b"global:creator_withdraw").digest()[:8]
    assert ixs[2][2][:8] == sha256(b"global:initialize_customizable_pool").digest()[:8]
    assert ixs[3][2][:8] == sha256(b"global:permanent_lock_position").digest()[:8]
    a = exact["addresses"]
    assert ixs[1][1][0] == a["address"] and ixs[1][1][3] == payer
    assert ixs[2][1][5:10] == [a["pool"], a["position"], mint, WSOL, a["tokenAVault"]]
    assert ixs[2][1][11] == source and ixs[3][1][:2] == [a["pool"], a["position"]]
    for side, units in [("preTokenBalances", 600_000_000 * 10**9), ("postTokenBalances", TOTAL)]:
        inventory = token_set([row for row in meta[side] if row["accountIndex"] == keys.index(source)], keys, mint)
        assert inventory == {source: (payer, units)}
    assert native[source] == (source_rent, source_rent)

    keys, ixs, meta, native, header = signed(label, rows, receipts, [payer])
    # The signed legacy message merges account flags across all six instructions.
    assert header.num_required_signatures == 1 and header.num_readonly_signed_accounts == 0
    assert header.num_readonly_unsigned_accounts == 7 and len(keys) == 12
    assert set(keys[:5]) == {payer, source, *atas.values()}
    assert set(keys[5:]) == {mint, SYSTEM, TOKEN, ATA, *owners.values()}
    expected = []
    post = {source: (payer, 0)}
    groups = meta["innerInstructions"]
    assert [u64(group["index"]) for group in groups] == [0, 2, 4]
    for group, (name, units) in zip(groups, UNITS.items(), strict=True):
        owner, recipient = owners[name], atas[name]
        expected += [(ATA, [payer, recipient, owner, mint, SYSTEM, TOKEN], b""),
                     (TOKEN, [source, mint, recipient, payer], pack("<BQB", 12, units, 9))]
        post[recipient] = (owner, units)
        assert native[recipient] == (0, source_rent)
        inner = group["instructions"]
        assert all(u64(ix["stackHeight"]) == 2 for ix in inner)
        actual = [(keys[u64(ix["programIdIndex"])], [keys[u64(i)] for i in ix["accounts"]], ix["data"])
                  for ix in inner]
        assert actual == [
            (TOKEN, [mint], base58(bytes([21, 7, 0]))),
            (SYSTEM, [payer, recipient], base58(pack("<IQQ", 0, source_rent, 165) + key(TOKEN))),
            (TOKEN, [recipient], base58(bytes([22]))),
            (TOKEN, [recipient, mint], base58(bytes([18]) + key(owner))),
        ]
    assert ixs == expected
    assert token_set(meta["preTokenBalances"], keys, mint) == {source: (payer, TOTAL)}
    assert token_set(meta["postTokenBalances"], keys, mint) == post
    assert native[source] == (source_rent, source_rent)
    assert all(native[k][0] == native[k][1] for k in keys[5:])
    assert native[payer][0] - native[payer][1] == 3 * source_rent + 5000
    return dict(signature=rows[label]["signature"], slot=rows[label]["slot"], mint=mint,
                reserveUnits={name: str(amount) for name, amount in UNITS.items()},
                sourceRemaining="0", rentLamports=3 * source_rent, fee=5000)
