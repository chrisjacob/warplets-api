"""Two isolated LiteSVM runs. The child consumes only public fixture data via pipes."""
from base64 import b64encode
import json
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen

from solders.transaction_metadata import FailedTransactionMetadata

root = Path(__file__).resolve().parent
initialize = run_path(root / "replay.py")["initialize"]
# Test plumbing only. No conversion of the modeled USD upgrade price.
ILLUSTRATIVE_LAMPORTS = 123_456


def execute(child, pair):
    def read():
        line = child.stdout.readline()
        if not line:
            raise RuntimeError("Private Core checker stopped before confirmation")
        return json.loads(line)

    def report(data):
        child.stdin.write(json.dumps(data) + "\n")
        child.stdin.flush()

    times = read()
    lab = initialize(times["opensAt"])
    vm, ops, send = lab.vm, lab.ops, lab.send
    admin, machine, collection, destination, buyer = lab.keys[:5]
    indices = [1, 2] if pair else [0]
    assets = [lab.assets[i] for i in indices]

    def tick(at):
        clock = vm.get_clock()
        assert at >= clock.unix_timestamp
        clock.unix_timestamp = at
        vm.set_clock(clock)

    def account(address):
        item = vm.get_account(address)
        return None if item is None else {"program": str(item.owner), "data": b64encode(item.data).decode()}

    def snapshot():
        return {"assets": [account(a) for a in assets], "buyer": vm.get_balance(buyer),
                "destination": vm.get_balance(destination), "counter": account(lab.counter),
                "machine": account(machine), "guard": account(lab.guard)}

    def transact(label, packets, payer, failure=None, amount=None):
        before = snapshot()
        tx, result = send(label, packets, payer, failure, amount)
        tx.verify()
        failed = isinstance(result, FailedTransactionMetadata)
        assert failed == (failure is not None)
        after = snapshot()
        if failed:
            assert before == after  # admin pays network fees on the rejected writes
        return {"tx": b64encode(bytes(tx)).decode(), "failed": failed,
                "at": vm.get_clock().unix_timestamp, "before": before, "after": after}

    tick(times["opensAt"] if pair else times["committedAt"])
    first = snapshot()
    send("wrong mint destination", ops["wrongPayment"], buyer, "PublicKeyMismatch")
    # Network fees are distinct from mint consideration.
    assert snapshot() == {**first, "buyer": vm.get_balance(buyer)}
    assert vm.get_account(lab.assets[0]) is None
    mints = [transact("buyer-paid mint", ops["mints"][i], buyer) for i in indices]
    if pair:
        # Earlier issues have real simulated payments and explicitly trusted
        # fixture attributes. Only their upgrade has a signed beacon round.
        send("install seed attributes", ops["reveal"])
    tick(times["committedAt"])
    report({"admin": str(admin), "machine": str(machine), "collection": str(collection),
            "destination": str(destination), "buyer": str(buyer), "assets": list(map(str, assets)),
            "mints": mints, "prior": snapshot()})
    tick(times["at"])
    amount = ILLUSTRATIVE_LAMPORTS if pair else None
    bad = transact("holder-only attribute write", read()["invalid"], admin,
                   "custom program error: 0x1a", amount)
    report(bad)
    good = transact("signed proof-bound writes", read()["approved"], admin, amount=amount)
    report(good)
    assert read() == {"confirmed": True}
    print("PASS", "paired upgrade" if pair else "mint reveal", "signed bytes:", lab.wire_bytes[-1],
          "illustrative upgrade lamports:" if pair else "buyer-paid mint lamports:",
          amount if pair else good["after"]["destination"] - first["destination"])


if __name__ == "__main__":
    for mode in ("mint", "upgrade"):
        with Popen(["node", "--no-addons", "bound.mjs", mode], cwd=root,
                   stdin=PIPE, stdout=PIPE, text=True, encoding="utf-8") as process:
            try:
                execute(process, mode == "upgrade")
                process.stdin.close()
                assert process.wait(timeout=10) == 0
            finally:
                if process.poll() is None:
                    process.kill()
