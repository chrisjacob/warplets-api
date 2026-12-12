"""Adversarial purchase timing on standalone, isolated DAMM fixtures only."""
from base64 import b64decode
from pathlib import Path
from runpy import run_path
from subprocess import Popen, PIPE, check_output
import json

from solders.instruction import AccountMeta, Instruction
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
Market, pk, SOL, START = (lab[k] for k in ("Market", "pk", "SOL", "START"))


def exercise(builder, signer_inputs, sdk=False, boundary=False):
    market = Market(builder, [0, 0])
    vm = market.vm
    first, second = market.buyers
    ops = market.build("pool")
    if not sdk:
        init = ops["create"][-2]
        schedules = json.loads(check_output(["node", "--no-addons", "schedules.mjs"],
                               input=init["data"], cwd=HERE.parent / "schedule", text=True))
        init["data"] = next(s["initializer"] for s in schedules if s["name"] == "exact-10")
    market.send("initialize and lock", ops["create"])
    market.time(START + (8 if boundary else 90))

    def state():
        return market.build("decode", pool=market.encoded(pk(ops["pool"])),
                            position=market.encoded(pk(ops["position"])))

    def sign(order, payer):
        ix = []
        for packet in order["packets"]:
            metas = [AccountMeta(pk(k["pubkey"]), k["isSigner"], k["isWritable"]) for k in packet["keys"]]
            ix.append(Instruction(pk(packet["program"]), b64decode(packet["data"]), metas))
        tx = Transaction.new_signed_with_payer(ix, payer, [market.signers[payer]], vm.latest_blockhash())
        assert len(bytes(tx)) <= 1232
        tx.verify()
        return tx

    def prepare(kind, trader=first, delay=0):
        elapsed = vm.get_clock().unix_timestamp - START
        request = dict(kind=kind, payer=str(trader), mint=str(market.mint), market=state(),
                       second=elapsed, at=elapsed + delay)
        signer_inputs.stdin.write(json.dumps(request) + "\n")
        signer_inputs.stdin.flush()
        order = json.loads(signer_inputs.stdout.readline())
        assert order["kind"] == kind and order["pool"] == ops["pool"]
        verdict = {"dust": "fee-ceiling", "fee": "fee-ceiling", "delay": "stale-quote",
                   "step": "stale-quote", "expired": "expired-blockhash"}
        assert order["verdict"] == verdict.get(kind, "within-limits")
        return order, sign(order, trader)

    def include(pair, rejection=None, retry=False):
        order, tx = pair
        initial = state()
        recipient = order["recipient"]
        old_units = market.balance(recipient)
        old_sol = market.balance(ops["tokenBVault"])
        a, b = int(initial["amountA"]), int(initial["amountB"])
        gross = int(order["spend"])
        rate = 811_000_000 if boundary else (10_000_080 if sdk else 10_000_000)
        fee = (gross * rate + SOL - 1) // SOL
        assert (900_000_000 if boundary else fee) == int(order["fee"])
        net, protocol = gross - fee, fee // 5
        compound = (fee - protocol) // 2
        output = a * net // (b + net)
        if not retry and not boundary and order["kind"] != "queued":
            assert output == int(order["expected"])
        result = vm.send_transaction(tx)
        after = state()
        if rejection:
            assert isinstance(result, FailedTransactionMetadata)
            assert rejection in "\n".join(result.meta().logs()) + str(result.err()), result.err()
            if rejection == "ExceededSlippage":
                assert int(order["minimum"]) > output
            assert after == initial and old_sol == market.balance(ops["tokenBVault"])
            assert old_units == market.balance(recipient) and market.balance(ops["tokenAVault"]) == a
            print(order["kind"], "rejected", rejection, "state unchanged")
        else:
            if isinstance(result, FailedTransactionMetadata):
                raise RuntimeError(f'{order["kind"]} failed: {result.err()} {result.meta().logs()}')
            assert output >= int(order["minimum"])
            assert market.balance(recipient) - old_units == output
            assert market.balance(ops["tokenBVault"]) - old_sol == gross
            assert int(after["amountA"]) == market.balance(ops["tokenAVault"]) == a - output
            assert int(after["amountB"]) == b + net + compound
            assert int(after["protocolB"]) - int(initial["protocolB"]) == protocol
            assert after["locked"] == initial["locked"] and after["unlocked"] == "0"
            print(order["kind"], "local", order["verdict"], "VM filled", output, "fee", fee)

    if boundary:
        after_drop = prepare("step", delay=1)
        market.time(START + 9)
        include(after_drop)
        return
    if sdk:
        # A valid minimum alone still permits 80 lamports above a 1% fee.
        include(prepare("fee"))
        return
    include(prepare("one-short"), "ExceededSlippage")
    include(prepare("at-minimum"))
    include(prepare("dust"))
    queued = prepare("queued")
    include(prepare("compete", second))
    include(queued, "ExceededSlippage")
    delayed = prepare("delay", delay=15)
    # Advance only the program timestamp. Model a still valid blockhash.
    market.time(START + 105)
    include(delayed)
    expired = prepare("expired")
    vm.expire_blockhash()
    include(expired, "BlockhashNotFound")
    original = prepare("repeat")
    include(original)
    include(original, "AlreadyProcessed", retry=True)
    vm.expire_blockhash()
    replacement = sign(original[0], first)
    assert replacement.signatures != original[1].signatures
    include((original[0], replacement), retry=True)


def session(script):
    return Popen(["node", "--no-addons", script.name], cwd=script.parent,
                 stdin=PIPE, stdout=PIPE, text=True, encoding="utf-8")


with session(lab["ROOT"] / "packets.mjs") as codec, session(HERE / "guard.mjs") as builder:
    try:
        exercise(codec, builder)
        exercise(codec, builder, sdk=True)
        exercise(codec, builder, boundary=True)
    finally:
        codec.stdin.close()
        builder.stdin.close()
print("PASS signed local purchase controls")
