"""Read-only verification of a public Devnet proof.json with Python -I -B.

No driver imports, wallet access or transaction submission. Signed wire proves
the instructions. Finality and state deltas still rely on the public RPC node.
Only the faucet and three named SPL profiles get instruction-level checks.
Deployment hashes, program behavior and unlisted transactions are outside scope.
"""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from struct import pack
import sys
import time
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

import solders
from solders.message import MessageV0
from solders.pubkey import Pubkey
from solders.signature import Signature
from solders.transaction import VersionedTransaction

if not __debug__ or not sys.flags.isolated or not sys.dont_write_bytecode or solders.__version__ != "0.29.0":
    raise RuntimeError("Use the pinned solders lab with -I -B and assertions enabled")

GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"
RPC = "https://api.devnet.solana.com"
SYSTEM = str(Pubkey.default())
TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
UNITS = 10**18


class Direct(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("No redirects")


def rpc(method, *params):
    assert method in ("getGenesisHash", "getSignatureStatuses", "getTransaction")
    body = json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)).encode("ascii")
    request = Request(RPC, data=body, headers={"Content-Type": "application/json"})
    for attempt in range(3):
        if method == "getTransaction":
            time.sleep(0.5)
        try:
            with build_opener(Direct()).open(request, timeout=20) as response:
                assert response.geturl() == RPC and response.status == 200
                data = response.read(2_000_001)
            break
        except HTTPError as exc:
            exc.close()
            if exc.code != 429 or attempt == 2:
                raise
            wait = max(int(exc.headers.get("Retry-After", "0")), 12 * (attempt + 1))
            if wait > 60:
                raise
            time.sleep(wait)
    assert len(data) <= 2_000_000
    reply = json.loads(data)
    assert reply["jsonrpc"] == "2.0" and reply["id"] == 1
    if "error" in reply:
        raise RuntimeError(f"{method} RPC error {reply['error']['code']}")
    return reply["result"]


def no_duplicates(items):
    result = dict(items)
    assert len(result) == len(items), "Repeated JSON key"
    return result


def u64(value):
    assert type(value) is int and 0 <= value < 2**64
    return value


def compare(row, **observations):
    for field, expected in observations.items():
        if field in row:
            assert type(row[field]) is type(expected) and row[field] == expected, field


def address(key):
    return bytes(Pubkey.from_string(key))


def token_units(rows, index, mint, owner):
    assert len(rows) == 1
    row = rows[0]
    assert row["accountIndex"] == index and row["mint"] == mint
    assert row["programId"] == TOKEN and row["owner"] == owner
    assert row["uiTokenAmount"]["decimals"] == 9
    assert row["uiTokenAmount"]["amount"] == str(UNITS)


def supply_step(label, owner, ixs, keys, meta, issued):
    # Classic SPL Token. Bind the signer and its derived recipient to the
    # observed balance change.
    before, after = meta["preTokenBalances"], meta["postTokenBalances"]
    balances, final = meta["preBalances"], meta["postBalances"]
    if label == "burn_close":
        mint, account = issued["burn_mint"]
        assert ixs == [
            (TOKEN, [account, mint, owner], pack("<BQB", 15, UNITS, 9)),
            (TOKEN, [account, owner, owner], bytes([9])),
        ]
        idx = keys.index(account)
        token_units(before, idx, mint, owner)
        assert after == [] and balances[idx] > 0 and final[idx] == 0
        assert final[0] - balances[0] == balances[idx] - meta["fee"]
        return dict(mint=mint, burnedUnits=str(UNITS), accountClosed=True)

    assert len(ixs) == 5 and not before
    mint = ixs[0][1][1]
    account = str(Pubkey.find_program_address(
        [address(owner), address(TOKEN), address(mint)], Pubkey.from_string(ATA))[0])
    mint_idx, idx = keys.index(mint), keys.index(account)
    assert balances[mint_idx] == balances[idx] == 0 and min(final[mint_idx], final[idx]) > 0
    issue = pack("<BQB", 14, UNITS, 9) if label == "burn_mint" else pack("<BQ", 7, UNITS)
    assert ixs == [
        (SYSTEM, [owner, mint], pack("<IQQ", 0, final[mint_idx], 82) + address(TOKEN)),
        (TOKEN, [mint], bytes([20, 9]) + address(owner) + bytes([0])),
        (ATA, [owner, account, owner, mint, SYSTEM, TOKEN], bytes([1])),
        (TOKEN, [mint, account, owner], issue),
        (TOKEN, [mint, owner], bytes([6, 0, 0])),
    ]
    token_units(after, idx, mint, owner)
    assert balances[0] - final[0] == final[mint_idx] + final[idx] + meta["fee"]
    issued[label] = (mint, account)
    return dict(mint=mint, mintedUnits=str(UNITS), mintAuthorityRevoked=True, freezeAuthorityAbsent=True)


def check_step(row, receipt, payer, funded, issued):
    label, sig = row["label"], row["signature"]
    assert receipt and receipt["slot"] == row["slot"]
    encoded, encoding = receipt["transaction"]
    assert encoding == "base64"
    raw = b64decode(encoded, validate=True)
    assert 0 < len(raw) <= 1232
    tx = VersionedTransaction.from_bytes(raw)
    tx.sanitize()
    tx.verify_and_hash_message()
    assert bytes(tx) == raw and str(tx.signatures[0]) == sig
    msg = tx.message
    if isinstance(msg, MessageV0):
        assert label == "faucet" and receipt["version"] == 0 and not msg.address_table_lookups
    else:
        assert receipt["version"] == "legacy"
    keys = list(map(str, msg.account_keys))
    assert len(keys) == len(set(keys))
    ixs = [(keys[ix.program_id_index], [keys[i] for i in ix.accounts], bytes(ix.data))
           for ix in msg.instructions]

    meta = receipt["meta"]
    assert meta["err"] is None and not any(meta.get("loadedAddresses", {}).values())
    before, after, fee = meta["preBalances"], meta["postBalances"], u64(meta["fee"])
    assert len(before) == len(after) == len(keys)
    # The lab never adds a priority fee or extra signature checks.
    assert fee == 5_000 * len(tx.signatures) > 0
    deltas = {key: u64(b) - u64(a) for key, a, b in zip(keys, before, after, strict=True)}
    assert sum(deltas.values()) == -fee
    observed = dict(signer=keys[0], sha256=sha256(raw).hexdigest(), bytes=len(raw), fee=fee,
                    units=meta.get("computeUnitsConsumed"), blockTime=receipt["blockTime"])
    compare(row, **observed)
    if "deltas" in row:
        measured = row["deltas"]
        assert isinstance(measured, dict) and keys[0] in measured
        assert all(type(v) is int and deltas[k] == v for k, v in measured.items())
        assert sum(measured.values()) == -fee and all(k in measured for k, v in deltas.items() if v)
    detail = {}
    if label == "faucet":
        credit = deltas[payer]
        assert keys[0] != payer and credit > 0 and deltas[keys[0]] == -fee - credit
        assert ixs == [(SYSTEM, [keys[0], payer], pack("<IQ", 2, credit))]
        detail = dict(faucetCredit=credit)
    else:
        assert keys[0] in funded and funded[keys[0]] <= row["slot"], "Unlinked transaction fee payer"
        if keys[0] == payer:
            for program, accounts, data in ixs:
                if (program == SYSTEM and len(accounts) == 2 and accounts[0] == payer
                        and Pubkey.from_string(accounts[1]).is_on_curve() and deltas[accounts[1]] > 0
                        and data == pack("<IQ", 2, deltas[accounts[1]])):
                    funded.setdefault(accounts[1], row["slot"])
        if label in ("pool_mint", "burn_mint", "burn_close"):
            assert keys[0] == payer
            detail = supply_step(label, payer, ixs, keys, meta, issued)
    change = dict(payerDelta=deltas.get(payer, 0), signerDelta=deltas[keys[0]])
    compare(row, **change, **detail)
    return dict(label=label, signature=sig, slot=row["slot"], **change, **observed, **detail)


def validate(proof):
    payer, steps = proof["payer"], proof["steps"]
    assert Pubkey.from_string(payer).is_on_curve()
    assert proof["genesis"] == GENESIS
    assert isinstance(steps, list) and 1 <= len(steps) <= 64
    assert steps[0]["label"] == "faucet" and all(a["slot"] < b["slot"] for a, b in zip(steps, steps[1:]))
    sigs = [step["signature"] for step in steps]
    assert len(set(sigs)) == len(steps), "Duplicate transaction"
    assert len({step["label"] for step in steps}) == len(steps), "Duplicate label"
    for row in steps:
        assert {"label", "signature", "slot", "signer", "sha256", "bytes", "fee"} <= row.keys()
        if row["label"] != "faucet":
            assert {"deltas", "units", "blockTime"} <= row.keys()
        assert row["label"].isascii() and row["label"].isidentifier() and len(row["label"]) <= 64
        assert not row.get("simulationOnly") and u64(row["slot"]) > 0
        assert str(Signature.from_string(row["signature"])) == row["signature"]
    return sigs


def audit(proof, capture=None):
    sigs = validate(proof)
    assert rpc("getGenesisHash") == GENESIS
    statuses = rpc("getSignatureStatuses", sigs, {"searchTransactionHistory": True})
    receipts = {}
    for step, status in zip(proof["steps"], statuses["value"], strict=True):
        assert status and status["confirmationStatus"] == "finalized" and status["err"] is None
        assert status["slot"] == step["slot"] <= statuses["context"]["slot"]
        receipts[step["label"]] = rpc("getTransaction", step["signature"],
            dict(commitment="finalized", encoding="base64", maxSupportedTransactionVersion=0))
    report = verify(proof, receipts)
    if capture is not None:
        capture.update(receipts)
    return dict(finalizedTransactions=len(receipts), **report)


def verify(proof, receipts):
    """Verify signed content and supplied execution records. Finality requires audit()."""
    validate(proof)
    payer, steps = proof["payer"], proof["steps"]
    assert set(receipts) == {row["label"] for row in steps}
    result, funded, issued = [], {payer: 0}, {}
    for step in steps:
        receipt = receipts[step["label"]]
        try:
            result.append(check_step(step, receipt, payer, funded, issued))
        except Exception as exc:
            raise ValueError(f"Verification failed for {step['label']}") from exc
    totals = dict(payerDelta=sum(x["payerDelta"] for x in result),
                  totalFees=sum(x["fee"] for x in result),
                  payerFees=sum(x["fee"] for x in result if x["signer"] == payer))
    compare(proof, finalizedTransactions=len(result), **totals)
    return dict(genesis=GENESIS, payer=payer, steps=result, **totals)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Expected one public Devnet proof.json path")
    path = Path(sys.argv[1])
    assert path.suffix == ".json" and path.is_file() and path.stat().st_size <= 2_000_000
    manifest = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=no_duplicates)
    print(json.dumps(audit(manifest), sort_keys=True))
