"""Re-run the exact native withdrawal + DAMM + lock exercise with a frozen lookup table."""
from pathlib import Path
from runpy import run_path
from subprocess import Popen, PIPE
from solders.compute_budget import set_compute_unit_price, set_compute_unit_limit
from solders.transaction import Transaction

HERE = Path(__file__).resolve().parent
FrozenLookup = run_path(str(HERE / "lookup.py"))["FrozenLookup"]
lab = run_path(str(HERE.parent / "replay" / "replay.py"))


class VersionedMarket(lab["Market"]):
    lookup = None
    combined_observed = False

    def send(self, label, packets, payer=None, error=None):
        if label not in ("one lamport short", "combined settlement and lock"):
            return super().send(label, packets, payer, error)
        assert not payer
        ixs = self.instructions(packets)
        required = {self.admin, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_signer)}
        keys = [self.signers[p] for p in required]
        with_budget = [set_compute_unit_limit(300000), set_compute_unit_price(1), *ixs]
        sizes = []
        for variant in (ixs, with_budget):
            legacy = Transaction.new_signed_with_payer(variant, self.admin, keys, self.vm.latest_blockhash())
            sizes.append(len(bytes(legacy)))
        assert sizes == [1205, 1257]
        print(label, "legacy plain / with compute instructions", *sizes)
        if not self.lookup:
            self.lookup = FrozenLookup(self, with_budget)
            trusted = self.lookup.pin
            self.lookup.pin = bytes(32)
            try:
                self.lookup.read()
            except AssertionError as e:
                assert str(e) == "Lookup pin mismatch"
            else:
                raise AssertionError("Mismatched pin allowed")
            self.lookup.pin = trusted
        result, size = self.lookup.submit(self, with_budget, error)
        assert size == 642 and len(self.lookup.rows) == 21
        self.max_bytes = max(self.max_bytes, size)
        if not error:
            VersionedMarket.combined_observed = True
        print(label, "v0 budget", size)
        return result


with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        lab["atomic_replay"](sdk, VersionedMarket)
        assert VersionedMarket.combined_observed
        print("PASS native v0 accounting. Early claim still possible in simulation.")
    finally:
        sdk.stdin.close()
