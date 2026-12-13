"""Recheck finalized public transactions offline. Only --refresh contacts Devnet."""
import json
from pathlib import Path
from runpy import run_path
import sys

HERE = Path(__file__).resolve().parent
METEORA = HERE.parent / "meteora"
common = run_path(str(HERE / "audit.py"))
PROOF = HERE / "proof.json"
ARCHIVE = HERE / "receipts.json"
META = ("err", "fee", "preBalances", "postBalances", "preTokenBalances", "postTokenBalances",
        "innerInstructions", "loadedAddresses", "computeUnitsConsumed")


def read(path):
    assert 0 < path.stat().st_size <= 2_000_000
    return json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=common["no_duplicates"])


def write(path, archive):
    # Exclusive creation protects prior evidence. One line per transaction.
    with path.open("x", encoding="ascii", newline="\n") as stream:
        lines = [json.dumps(key) + ":" + json.dumps(record, separators=(",", ":"), sort_keys=True)
                 for key, record in archive.items()]
        stream.write("{\n" + ",\n".join(lines) + "\n}\n")


def capture(proof):
    raw = {}
    report = common["audit"](proof, capture=raw)
    return {key: compact(receipt) for key, receipt in raw.items()}, report


def compact(receipt):
    meta = {k: receipt["meta"][k] for k in META if k in receipt["meta"]}
    for field in ("preTokenBalances", "postTokenBalances"):
        for balance in meta[field]:
            amount = balance["uiTokenAmount"]
            balance["uiTokenAmount"] = dict(decimals=amount["decimals"], amount=amount["amount"])
    result = {k: receipt[k] for k in ("slot", "version", "blockTime", "transaction")}
    result["meta"] = meta
    return result


def module(name):
    return run_path(str(METEORA / ("devnet-" + name) / "audit.py"))


def initial(proof, rows, receipts, *, current=False):
    """Recompute pool trades and refund history, then verify unused test float."""
    from base64 import b64decode
    from solders.message import Message
    from solders.pubkey import Pubkey
    from solders.system_program import transfer, TransferParams
    from solders.transaction import Transaction

    def select(mapping, pairs):
        return {key: mapping[label] for key, label in pairs.items()}

    pool = {name: "pool_" + name for name in ("mint", "open", "buy", "sell", "claim")}
    pool["fund"] = "fund_trader"
    market = module("pool")["replay"](proof, select(rows, pool), select(receipts, pool))
    sale = {"fund": "fund_buyer"}
    sale.update({name: "sale_" + name for name in ("mint", "initialize", "admit", "deposit", "withdraw", "refund")})
    roles, failed = module("refund")["history"](proof, select(rows, sale), select(receipts, sale))
    if current:
        return dict(failedSale=module("refund")["current"](proof["refund"], roles),
                    firstPool=module("pool")["current"](proof["pool"], rows["pool_claim"]["slot"], proof["payer"]))

    payer = Pubkey.from_string(proof["payer"])
    for role, key in (("buyer", proof["refund"]["buyer"]), ("trader", proof["pool"]["trader"])):
        sender = Pubkey.from_string(key)
        label = "return_" + role
        msg = Transaction.from_bytes(b64decode(receipts[label]["transaction"][0])).message
        move = transfer(TransferParams(from_pubkey=sender, to_pubkey=payer, lamports=4_500_000))
        assert msg == Message.new_with_blockhash([move], sender, msg.recent_blockhash)
        assert rows[label]["deltas"] == {key: -4_505_000, str(payer): 4_500_000}
    return dict(firstPool=market["afterClaim"], failedSale={k: v for k, v in failed.items() if k != "records"})


def reconcile(proof, receipts):
    """Verify continuity of native wallet balances across this ordered evidence set."""
    from base64 import b64decode
    from solders.transaction import VersionedTransaction

    wallets = {key: 0 for key in [proof["payer"], proof["refund"]["buyer"], proof["pool"]["trader"],
                                  proof["live"]["trader"], *proof["exact"]["owners"]]}
    assert len(wallets) == 44
    count = 0
    for step in proof["steps"]:
        receipt = receipts[step["label"]]
        tx = VersionedTransaction.from_bytes(b64decode(receipt["transaction"][0]))
        count += len(tx.signatures)
        for index, key in enumerate(map(str, tx.message.account_keys)):
            if key in wallets:
                assert wallets[key] == receipt["meta"]["preBalances"][index], step["label"]
                wallets[key] = receipt["meta"]["postBalances"][index]
    assert all(wallets[buyer] == 0 for buyer in proof["exact"]["owners"])
    return dict(signatures=count, payerRemaining=wallets[proof["payer"]], nativeWalletTotal=sum(wallets.values()))


def history(proof, receipts):
    base = common["verify"](proof, receipts)
    assert base["steps"][0]["faucetCredit"] == 100_000_000
    rows = {r["label"]: r for r in proof["steps"]}
    success = module("success")
    labels = ["faucet", "burn_mint", "burn_close", "pool_mint", "pool_open", "fund_trader",
              "pool_buy", "pool_sell", "pool_claim", "fund_buyer", "sale_mint", "sale_initialize",
              "sale_admit", "sale_deposit", "sale_withdraw", "sale_refund", "return_buyer", "return_trader",
              *("exact_" + k for k in success["ACTIONS"]),
              "live_reserves", "live_fund", "live_buy", "live_sell", "live_claim"]
    assert list(rows) == labels
    start = initial(proof, rows, receipts)
    launched = success["history"](proof, rows, receipts)
    allocated = run_path(str(HERE / "reserve_audit.py"))["history"](proof, rows, receipts)

    def combined(mapping):
        return {**{key: mapping["exact_" + key] for key in ("mint", "open")},
                **{key: mapping["live_" + key] for key in ("fund", "buy", "sell", "claim")}}

    trading = module("pool")["replay"](proof, combined(rows), combined(receipts), launched=True)
    wallets = reconcile(proof, receipts)
    assert wallets["payerRemaining"] == base["payerDelta"]
    return dict(transactions=len(labels), networkFees=base["totalFees"], payerFees=base["payerFees"],
                **wallets, **start, sale={k: v for k, v in launched.items() if k != "transactions"},
                reserves=allocated, secondPool=trading["afterClaim"])


if __name__ == "__main__":
    if sys.argv[1:] not in ([], ["--refresh"]):
        raise SystemExit("Use no arguments for offline checks, or --refresh for public readback")
    manifest = read(PROOF)
    records = read(ARCHIVE)
    result = history(manifest, records)
    if sys.argv[1:]:
        fresh, report = capture(manifest)
        assert fresh == records
        result["finalizedTransactions"] = report["finalizedTransactions"]
        indexed = {r["label"]: r for r in manifest["steps"]}
        result["current"] = initial(manifest, indexed, fresh, current=True)
        result["current"]["sale"] = module("success")["current"](manifest)
        result["current"]["secondPool"] = module("pool")["current"](
            manifest["live"], indexed["live_claim"]["slot"], manifest["payer"])
    print(json.dumps(result, indent=2))
