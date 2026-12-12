"""One synthetic public lookup shared by all payouts in both distributions."""
from copy import copy
from pathlib import Path
from runpy import run_path
from types import SimpleNamespace

from solders.instruction import AccountMeta, Instruction
from solders.system_program import ID as SYSTEM
from solders.transaction_metadata import FailedTransactionMetadata

studio = Path(__file__).resolve().parents[3]
helpers = run_path(str(studio / "meteora" / "versioned" / "lookup.py"))
FrozenLookup, compile_v0 = helpers["FrozenLookup"], helpers["compile_v0"]


class ClaimLookup(FrozenLookup):
    def __init__(self, vm, admin, signers, collection, mint, event, rewards):
        self.common = (collection, mint, event, rewards)
        assert len(set(self.common)) == 4 and admin not in self.common
        assert vm.get_slot_hashes()[0][0] < vm.get_clock().slot
        # Describe only the shared rows to FrozenLookup. This empty-data probe
        # is simulated solely to reject missing and unwarmed tables. It is
        # never submitted. Real payouts compile against the full instructions.
        selector = Instruction(SYSTEM, b"", [AccountMeta(k, False, i == 0) for i, k in enumerate(self.common)])
        super().__init__(SimpleNamespace(vm=vm, admin=admin, signers=signers), [selector])
        assert self.rows == self.common
        for attr, value, reason in (("pin", bytes(32), "Lookup pin mismatch"),
                                    ("rows", self.rows[::-1], "Untrusted lookup contents")):
            altered = copy(self)
            setattr(altered, attr, value)
            try:
                altered.read()
            except AssertionError as error:
                assert str(error) == reason
            else:
                raise AssertionError("Accepted altered lookup")
        print("Rejected alternate pin and reordered rows")

    def send(self, instructions, payer, signers, failure):
        self.vm.expire_blockhash()
        table = self.read()
        assert tuple(table.addresses) == self.common and payer not in self.common
        # The shared compiler resolves all metas and data, confines programs
        # and signers to the static keys and verifies signatures and wire size.
        tx = compile_v0(instructions, payer, self.vm, table, signers)
        lookup, = tx.message.address_table_lookups
        assert len(tx.signatures) == 2 and lookup.account_key == self.key
        assert list(lookup.writable_indexes) == [0] and sorted(lookup.readonly_indexes) == [1, 2, 3]
        result = self.vm.send_transaction(tx)
        if failure:
            assert isinstance(result, FailedTransactionMetadata) and failure in str(result.err()), result
        else:
            assert not isinstance(result, FailedTransactionMetadata), (result.err(), result.meta().logs())
            assert tx.signatures[0] == result.signature()
        return tx, result
