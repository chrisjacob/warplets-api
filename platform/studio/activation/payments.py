"""Shared local SOL accounting for disposable LiteSVM fixtures only."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path

from solders.system_program import transfer, TransferParams
from solders.transaction_metadata import FailedTransactionMetadata

send = run_path(str(Path(__file__).resolve().parents[1] / "vesting" / "distribution.py"))["send"]


class Payments:
    def __init__(self, vm, signers):
        self.vm, self.signers = vm, signers
        self.observations = []
        self.capture = []
        self.fees = {}

    def pin(self):
        record = json.dumps(["10x.vm.movements.v1", self.capture], separators=(",", ":"))
        return sha256(record.encode("ascii")).hexdigest()

    def at(self, slot, second):
        clock = self.vm.get_clock()
        assert slot > clock.slot and second >= clock.unix_timestamp
        clock.slot, clock.unix_timestamp = slot, second
        self.vm.set_clock(clock)

    def pay(self, source, destination, amount, payer):
        vm = self.vm
        assert vm.get_sigverify() and source != destination and amount > 0
        before = {k: vm.get_balance(k) or 0 for k in (source, destination, payer)}
        clock = vm.get_clock()
        ix = transfer(TransferParams(from_pubkey=source, to_pubkey=destination, lamports=amount))
        tx, result = send(vm, [ix], payer, self.signers)
        self.capture.append([clock.slot, clock.unix_timestamp, str(result.signature())])
        self.fees[payer] = self.fees.get(payer, 0) + result.fee()
        expected = before.copy()
        expected[source] -= amount
        expected[destination] += amount
        expected[payer] -= result.fee()
        assert all((vm.get_balance(k) or 0) == value for k, value in expected.items())
        repeat = vm.send_transaction(tx)
        assert isinstance(repeat, FailedTransactionMetadata) and "AlreadyProcessed" in str(repeat.err())
        assert all((vm.get_balance(k) or 0) == value for k, value in expected.items())
        self.observations.append(dict(slot=clock.slot, at=clock.unix_timestamp,
                                      packet=b64encode(bytes(tx)).decode("ascii")))
