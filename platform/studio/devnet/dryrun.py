"""Exercise the actual fixed success controller in LiteSVM, with no RPC or key files."""
from base64 import b64encode
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import sys

from solders.keypair import Keypair
from solders.transaction import Transaction
from solders.transaction_metadata import TransactionMetadata

HERE = Path(__file__).resolve().parent


def dryrun():
    control = run_path(str(HERE / "success.py"))
    trial = run_path(str(HERE.parent / "meteora/devnet-success/replay.py"))["Trial"](2575)
    vm = trial.vm
    hooks = control["p"]
    records = {}
    actors = {"exact/mint": trial.mint, "exact/base": trial.base, "exact/nft": trial.nft,
              **{f"exact/buyer{i}": a for i, a in enumerate(trial.buyers)}}

    for name in ("trader", "cards", "stake", "earn"):
        key = Keypair()
        actors["exact/" + name] = key.pubkey()
        trial.signers[key.pubkey()] = key

    def now():
        return vm.get_clock().unix_timestamp

    def wait(second):
        clock = vm.get_clock()
        clock.slot += max(0, second - now()) * 2
        vm.set_clock(clock)
        trial.time(max(second, now()))
        return now()

    def view(key):
        obj = vm.get_account(key)
        if obj is None:
            return None
        return dict(lamports=obj.lamports, owner=str(obj.owner), executable=obj.executable,
                    data=[b64encode(obj.data).decode(), "base64"])

    def snapshot(keys, earliest=0):
        assert vm.get_clock().slot >= earliest
        return vm.get_clock().slot, now(), {k: view(k) for k in keys}

    def submit(label, signers, group, limit, verify):
        assert label not in records
        payer = signers[0].pubkey()
        keys = {a.pubkey for ix in group for a in ix.accounts if a.is_writable} | {payer}
        before = snapshot(keys)[2]
        vm.expire_blockhash()
        tx = Transaction.new_signed_with_payer(group, payer, signers, vm.latest_blockhash())
        tx.verify()
        assert len(bytes(tx)) <= 1232
        res = vm.send_transaction(tx)
        assert isinstance(res, TransactionMetadata), res
        after = snapshot(keys)[2]
        assert before[payer]["lamports"] - after[payer]["lamports"] <= limit
        verify(before, after)
        records[label] = dict(blockTime=now(), slot=vm.get_clock().slot, signature=str(tx.signatures[0]))
        wait(now()+20)
        return records[label]

    with TemporaryDirectory() as scratch:
        hooks.update(identity=lambda: trial.signers[trial.admin], role=lambda name: trial.signers[actors[name]],
                     rent=vm.minimum_balance_for_rent_exemption, snapshot=snapshot, wait_until=wait,
                     STATE=Path(scratch), step=submit, done=records.get, env={"status": vm.get_balance})
        # run_path returns a copy of globals. The driver references its initial
        # dictionary plus three function aliases bound at module load.
        control["run"].__globals__.update(step=submit, snapshot=snapshot, done=records.get)
        control["run"]()
        count = len(records)
        assert count == 26
        control["run"]()
        assert len(records) == count
        print("PASS actual controller, checked restart, steps", count, "payer debit",
              trial.funds - vm.get_balance(trial.admin))
        assert trial.funds - vm.get_balance(trial.admin) == 60_455_725
        finish = run_path(str(HERE / "finish.py"))
        finish["p"].update(hooks)
        finish["market"]["trade"].__globals__.update(step=submit, done=records.get)
        finish["run"]()
        assert len(records) == 31 and trial.funds - vm.get_balance(trial.admin) == 63_979_265
        finish["run"]()
        assert len(records) == 31
        print("PASS restart after reserve funding and trading", len(records))


if __name__ == "__main__":
    assert len(sys.argv) == 1
    dryrun()
