"""Offline reserve checks on the same local 40-buyer signed fixture."""
from base64 import b64decode, b64encode
from copy import deepcopy
from pathlib import Path
from runpy import run_path
from struct import pack

from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

HERE = Path(__file__).resolve().parent
allocation = run_path(str(HERE / "reserves.py"))
fixture = run_path(str(HERE.parent / "meteora/devnet-success/replay.py"))


def reject(callback):
    try:
        callback()
    except ValueError:
        return
    raise AssertionError("Unexpected acceptance")


def verify_book(m):
    vm = m.vm
    owners = {name: Keypair().pubkey() for name in ("cards", "stake", "earn")}
    rent = vm.minimum_balance_for_rent_exemption(165)
    args = dict(creator=m.admin, mint=m.mint, owners=owners, rent=rent)
    plan = allocation["Allocation"](**args)
    assert str(plan.source) == m.accounts["creatorBase"]
    assert list(allocation["AMOUNTS"].values()) == [100_000_000 * 10**9, 50_000_000 * 10**9, 50_000_000 * 10**9]
    assert plan.debit == 2_268_425
    group = plan.instructions()
    assert len(group) == 6
    writable = {a.pubkey for ix in group for a in ix.accounts if a.is_writable}
    assert writable == set(plan.keys) - {m.mint}
    assert {a.pubkey for ix in group for a in ix.accounts if a.is_signer} == {m.admin}
    for j, (name, units) in enumerate(allocation["AMOUNTS"].items()):
        create, send = group[2 * j:2 * j + 2]
        assert create.program_id == allocation["ASSOCIATED"] and create.data == b""
        assert [a.pubkey for a in create.accounts][:4] == [m.admin, plan.atas[name], owners[name], m.mint]
        assert send.program_id == allocation["TOKEN"] and send.data == pack("<BQB", 12, units, 9)
        assert [a.pubkey for a in send.accounts] == [plan.source, m.mint, plan.atas[name], m.admin]

    def view(key):
        account = vm.get_account(key)
        if account is None:
            return None
        return dict(owner=str(account.owner), executable=account.executable, lamports=account.lamports,
                    data=[b64encode(account.data).decode(), "base64"], space=len(account.data))

    def snapshot():
        return {key: view(key) for key in plan.keys}

    def signed(ixs):
        vm.expire_blockhash()
        tx = Transaction.new_signed_with_payer(ixs, m.admin, [m.signers[m.admin]], vm.latest_blockhash())
        tx.verify()
        assert len(bytes(tx)) <= 1232 and len(tx.signatures) == 1
        return tx

    def rollback(ixs, index):
        before = snapshot()
        result = vm.send_transaction(signed(ixs))
        assert isinstance(result, FailedTransactionMetadata) and result.err().index == index
        assert result.meta().fee() == 5000
        before[m.admin]["lamports"] -= 5000
        assert snapshot() == before
        return result.err()

    def altered(state, key, offset, replacement):
        changed = deepcopy(state)
        raw = bytearray(b64decode(changed[key]["data"][0]))
        raw[offset:offset + len(replacement)] = replacement
        changed[key]["data"][0] = b64encode(raw).decode()
        return changed

    # Source amount exactly 200M after the verified native sale and locked pool.
    before = snapshot()
    plan.check_before(before)
    for name in ("cards", "stake", "earn"):
        reject(lambda: allocation["Allocation"](**{**args, "owners": {**owners, name: m.admin}}))
    reject(lambda: allocation["Allocation"](**{**args, "owners": {**owners, "stake": owners["earn"]}}))
    reject(lambda: plan.check_before(altered(before, m.mint, 0, b"\x01")))
    reject(lambda: plan.check_before(altered(before, m.mint, 46, b"\x01")))
    reject(lambda: plan.check_before(altered(before, m.mint, 44, b"\x08")))
    reject(lambda: plan.check_before(altered(before, plan.source, 64, pack("<Q", allocation["TOTAL"] - 1))))
    reject(lambda: plan.check_before(altered(before, plan.source, 32, bytes(owners["cards"]))))
    low = deepcopy(before)
    low[m.admin]["lamports"] = plan.debit - 1
    reject(lambda: plan.check_before(low))
    wrong = deepcopy(before)
    wrong[plan.source]["owner"] = str(allocation["SYSTEM"])
    reject(lambda: plan.check_before(wrong))

    # Only the final transfer exceeds available supply by one base unit.
    # Verify rollback of every preceding ATA creation and transfer apart from fees.
    excess = [*group[:-1], Instruction(group[-1].program_id, pack("<BQB", 12, 50_000_000 * 10**9 + 1, 9),
                                       group[-1].accounts)]
    err = rollback(excess, 5)
    assert err.err.code == 1  # classic SPL Token InsufficientFunds
    before = snapshot()
    plan.check_before(before)
    tx = signed(group)
    receipt = vm.send_transaction(tx)
    assert isinstance(receipt, TransactionMetadata)
    assert receipt.fee() == 5_000 and receipt.signature() == tx.signatures[0]
    after = snapshot()
    plan.verify(before, after)
    plan.check_after(after)
    plan.verify({k: before[k] for k in writable}, {k: after[k] for k in writable})
    assert m.balance("creatorBase") == 0
    assert sum(m.balance(str(k)) for k in plan.atas.values()) == allocation["TOTAL"]
    assert sum(m.balance(name) for name in ("tokenAVault", "baseVault")) + allocation["TOTAL"] + 347_222_222_222 == 10**18
    for name, destination in plan.atas.items():
        reject(lambda: plan.check_after(altered(after, destination, 32, bytes(m.admin))))
        reject(lambda: plan.check_after(altered(after, destination, 0, bytes(owners[name]))))
        reject(lambda: plan.check_after(altered(after, destination, 64, pack("<Q", 1))))
    for account in (plan.source, *plan.atas.values()):
        for offset, value in [(72, 1), (108, 2), (109, 1), (121, 1), (129, 1)]:
            reject(lambda: plan.verify(before, altered(after, account, offset, bytes([value]))))
    reject(lambda: plan.check_before(after))
    reject(lambda: plan.verify(after, after))
    rollback(group, 0)
    plan.check_after(snapshot())
    print("PASS reserve setup", len(bytes(tx)), "bytes", receipt.compute_units_consumed(), "CU",
          plan.debit, "lamports including fee. Insufficient and repeat transactions rolled back.")


if __name__ == "__main__":
    m = fixture["Trial"](2575)
    with fixture["sdk"](creator=m.admin, mint=m.mint, base=m.base, nft=m.nft, buyers=m.buyers,
                        mint_rent=m.rent, start=fixture["START"], duration=fixture["DURATION"]) as builder:
        fixture["exercise"](m, builder)
    verify_book(m)
