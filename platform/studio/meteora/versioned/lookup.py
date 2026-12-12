"""Offline v0 encoding and lookup checks on the existing LiteSVM only."""
from hashlib import sha256
from solders.address_lookup_table_account import AddressLookupTable, AddressLookupTableAccount, ID
from solders.message import MessageV0
from solders.system_program import (create_lookup_table, CreateLookupTableParams, extend_lookup_table,
                                    ExtendLookupTableParams, freeze_lookup_table, FreezeLookupTableParams)
from solders.transaction import Transaction, VersionedTransaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__:
    raise RuntimeError("Assertions required")


def addresses(instructions, payer):
    static = {payer, *(ix.program_id for ix in instructions),
              *(meta.pubkey for ix in instructions for meta in ix.accounts if meta.is_signer)}
    return list(dict.fromkeys(meta.pubkey for ix in instructions for meta in ix.accounts
                              if meta.pubkey not in static))


def compile_v0(instructions, payer, vm, table, signers):
    msg = MessageV0.try_compile(payer, instructions, [table], vm.latest_blockhash())
    msg.sanitize()
    assert len(msg.address_table_lookups) == 1
    lookup = msg.address_table_lookups[0]
    assert lookup.account_key == table.key
    # Resolve every original instruction before signing. No extra accounts,
    # swapped indices, changed data or signers loaded from the table.
    keys = msg.account_keys + [table.addresses[i] for i in lookup.writable_indexes + lookup.readonly_indexes]
    assert len(keys) == len(set(keys))
    required = msg.account_keys[:msg.header.num_required_signatures]
    assert required[0] == payer
    assert set(required) == {payer, *(a.pubkey for ix in instructions for a in ix.accounts if a.is_signer)}
    for wire, original in zip(msg.instructions, instructions, strict=True):
        assert wire.program_id_index < len(msg.account_keys) and keys[wire.program_id_index] == original.program_id
        assert wire.data == original.data
        assert [keys[i] for i in wire.accounts] == [a.pubkey for a in original.accounts]
    tx = VersionedTransaction(msg, [signers[k] for k in required])
    tx.sanitize()
    assert all(tx.verify_with_results()) and len(bytes(tx)) <= 1232
    return tx


class FrozenLookup:
    def __init__(self, market, instructions):
        self.vm = vm = market.vm
        payer = market.admin
        slot = vm.get_clock().slot
        recent = vm.get_slot_hashes()[0][0]
        create, self.key = create_lookup_table(CreateLookupTableParams(
            authority_address=payer, payer_address=payer, recent_slot=recent))
        self.rows = tuple(addresses(instructions, payer))
        assert 1 <= len(self.rows) <= 256

        def write(ix):
            vm.expire_blockhash()
            tx = Transaction.new_signed_with_payer([ix], payer, [market.signers[payer]], vm.latest_blockhash())
            assert len(bytes(tx)) <= 1232
            result = vm.send_transaction(tx)
            assert not isinstance(result, FailedTransactionMetadata), result.err()

        def unavailable(reason):
            table = AddressLookupTableAccount(self.key, self.rows)
            tx = compile_v0(instructions, payer, vm, table, market.signers)
            result = vm.simulate_transaction(tx)
            assert isinstance(result, FailedTransactionMetadata) and reason in str(result.err()), result
            print("simulation refused", reason)

        unavailable("AddressLookupTableNotFound")
        write(create)
        for offset in range(0, len(self.rows), 16):
            write(extend_lookup_table(ExtendLookupTableParams(lookup_table_address=self.key,
                authority_address=payer, payer_address=payer, new_addresses=self.rows[offset:offset + 16])))
        unavailable("InvalidAddressLookupTableIndex")
        write(freeze_lookup_table(FreezeLookupTableParams(lookup_table_address=self.key, authority_address=payer)))
        current = vm.get_clock().unix_timestamp
        vm.warp_to_slot(slot + 1)
        assert vm.get_clock().unix_timestamp == current
        self.pin = sha256(bytes(self.key) + vm.get_account(self.key).data).digest()
        self.read()
        print("local frozen lookup", len(self.rows), "keys", vm.get_balance(self.key), "rent lamports")

    def read(self):
        account = self.vm.get_account(self.key)
        assert account is not None and account.owner == ID and not account.executable
        assert self.pin == sha256(bytes(self.key) + account.data).digest(), "Lookup pin mismatch"
        state = AddressLookupTable.deserialize(account.data)
        assert state.meta.authority is None and state.meta.deactivation_slot == 2**64 - 1
        assert self.vm.get_clock().slot > state.meta.last_extended_slot
        assert self.rows == tuple(state.addresses), "Untrusted lookup contents"
        return AddressLookupTableAccount(self.key, state.addresses)

    def submit(self, market, instructions, failure=None):
        assert self.vm is market.vm
        self.vm.expire_blockhash()
        tx = compile_v0(instructions, market.admin, self.vm, self.read(), market.signers)
        if not failure:
            preview = self.vm.simulate_transaction(tx)
            assert not isinstance(preview, FailedTransactionMetadata), preview.err()
        result = self.vm.send_transaction(tx)
        if failure:
            assert isinstance(result, FailedTransactionMetadata)
            assert failure in "\n".join(result.meta().logs()), result.err()
        else:
            assert not isinstance(result, FailedTransactionMetadata), result.err()
            assert tx.signatures[0] == result.signature()
            duplicate = self.vm.send_transaction(tx)
            assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
        self.vm.expire_blockhash()
        return result, len(bytes(tx))
