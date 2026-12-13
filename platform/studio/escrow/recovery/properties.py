"""Stateful accounting checks for the expired LiteSVM recovery fixture only."""
from collections import Counter
from datetime import datetime, timezone
from itertools import product
from pathlib import Path
from random import Random
from runpy import run_path

# The harness reads only the compiled bytes supplied by verify.mjs, checks the
# image digest and rejects disabled assertions. Its example runner stays idle.
fixture = run_path(str(Path(__file__).with_name("check.py")))
Lab = fixture["Lab"]
SOL = 1_000_000_000
MIN, MAX = SOL // 10, 100 * SOL
DAY = 86_400
OPEN = int(datetime(2024, 1, 1, tzinfo=timezone.utc).timestamp())
END = int(datetime(2025, 1, 1, tzinfo=timezone.utc).timestamp())
NOTICE = OPEN + 3 * DAY
GRACE = 3_600
SEED = 0x102024
STATS = Counter()


def cases():
    # Edge cases vary the clipped amount independently of total deposits.
    yield [0]
    yield [MIN, 0]
    yield [MAX] * 39
    for delta in (-1, 0, 1):
        yield [MAX] * 39 + [SOL + delta]
        yield [SOL] * 39 + [SOL // 2, SOL // 2 + delta, 0]
        yield [SOL] * 39 + [MIN] * 8 + [2 * MIN + delta]
    yield [MIN] * 400  # all minimum-sized positions, exactly at the threshold
    rng = Random(SEED)
    for count in (39, 40, 41, 51, 73, 100):
        yield [rng.choice((0, MIN, SOL - 1, SOL, SOL + 1, MAX, rng.randint(MIN, MAX)))
               for _ in range(count)]


class Ledger(Lab):
    """Keep the expected state using only intended deltas and measured fees."""

    def __init__(self, size, initial_sol=103):
        self.fees = Counter()
        super().__init__()
        self.initial = initial_sol * SOL
        self.buyers = [self.wallet(initial_sol) for _ in range(size)]
        self.keys = [buyer.pubkey() for buyer in self.buyers]
        self.principal = [0] * size
        self.sequence = [0] * size
        self.returned = [0] * size
        self.gross = self.withdrawn = self.admitted = self.closed = 0

    def send(self, signer, *ixs, reject=None):
        fee = super().send(signer, *ixs, reject=reject)
        self.fees[signer.pubkey()] += fee
        return fee

    def reconcile(self, indices):
        # Recompute both aggregates over the entire book. Principal stays
        # frozen after close, while each refund reduces the amount still due.
        total = sum(self.principal)
        funded = sum(x > 0 for x in self.principal)
        coverage = total - sum(max(x - SOL, 0) for x in self.principal)
        paid = sum(self.returned)
        assert self.gross == self.withdrawn + total
        assert self.state() == (self.closed, coverage, funded, total - paid, paid)
        balance = self.vm.get_balance
        assert balance(self.sale) == self.rent + total - paid
        assert balance(self.key) + self.fees[self.key] + self.rent + self.admitted * self.bid_rent == 4 * SOL
        sponsor = self.payer.pubkey()
        assert balance(sponsor) + self.fees[sponsor] == 4 * SOL
        for i in indices:
            owner = self.keys[i]
            left = self.principal[i] - self.returned[i]
            assert left in (0, self.principal[i])
            assert self.position(owner) == (left, self.sequence[i])
            assert balance(self.bid(owner)) == self.bid_rent
            assert (balance(owner) or 0) + self.fees[owner] + left == self.initial

    def set_amount(self, i, target):
        assert target == 0 or MIN <= target <= MAX
        delta = target - self.principal[i]
        if not delta:
            return
        self.send(self.buyers[i], self.change(self.keys[i], self.sequence[i], abs(delta), delta > 0))
        if delta > 0:
            self.gross += delta
            STATS["deposits"] += 1
        else:
            self.withdrawn -= delta
            STATS["withdrawals"] += 1
        self.sequence[i] += 1
        self.principal[i] = target
        self.reconcile([i])


def exhaustive_balances():
    # Every ordered triple from a finite boundary alphabet, each starting at
    # zero and ending with a full exit. Keep the same account across triples.
    edges = (0, MIN, SOL - 1, SOL, SOL + 1, MAX)
    lab = Ledger(1)
    lab.register(lab.keys[0])
    lab.admitted = 1
    lab.time(OPEN)
    for states in product(edges, repeat=3):
        for amount in (*states, 0):
            lab.set_amount(0, amount)
        assert lab.gross == lab.withdrawn
    lab.time(END)
    lab.send(lab.payer, lab.refund(lab.keys[0]), reject=5)
    lab.reconcile([0])
    print("PASS ordered balance triples", len(edges) ** 3, "changes", lab.sequence[0])


def empty_recipient():
    lab = Ledger(1, initial_sol=1)
    owner = lab.keys[0]
    # Derive the fee for one signature from initialization in this same VM.
    amount = lab.initial - lab.fees[lab.key]
    lab.register(owner)
    lab.admitted = 1
    lab.admin = None
    lab.time(OPEN)
    lab.set_amount(0, amount)
    assert lab.vm.get_account(owner) is None
    lab.buyers.clear()
    lab.time(END)
    lab.send(lab.payer, lab.refund(owner))
    lab.returned[0] = amount
    lab.reconcile([0])
    assert lab.vm.get_balance(owner) == amount
    print("PASS sponsor-only recovery after buyer account disappears", amount)


def exercise(targets, number, early):
    lab = Ledger(len(targets))
    rng = Random(SEED + number)
    indices = range(len(targets))
    order = rng.sample(indices, len(targets))
    if early:
        order.reverse()
    for i in order:
        lab.register(lab.keys[i])
        lab.admitted += 1
        lab.reconcile([i])
    lab.time(OPEN)
    for i in order:
        lab.set_amount(i, rng.choice((MIN, SOL - 1, SOL, SOL + 1, MAX)))
    # Every book passes through a full exit and re-entry, then a sequence
    # of arbitrary legal top-ups, partial exits and total withdrawals.
    lab.set_amount(order[0], 0)
    lab.set_amount(order[0], MAX)
    for _ in range(len(targets)):
        lab.set_amount(rng.choice(order), rng.choice((0, MIN, MAX, rng.randint(MIN, MAX))))

    cutoff = NOTICE if early else END
    lab.time(cutoff - 1)
    for i in order:
        lab.set_amount(i, targets[i])
    assert lab.principal == targets
    lab.reconcile(indices)

    # At this fixed price 40 full 1-SOL shares suffice. Every missing
    # share must be made up by smaller deposits. Count empty seats as zero.
    full = sum(x >= SOL for x in targets)
    viable = sum(x for x in targets if x < SOL) >= (40 - full) * SOL
    if early:
        lab.send(lab.admin, lab.close(), reject=2)
        lab.time(NOTICE)
        lab.send(lab.admin, lab.close(), reject=None if viable else 2)
        if viable:
            lab.closed = NOTICE
            STATS["early"] += 1
    lab.admin = None
    if not lab.closed:
        lab.time(END - 1)
        lab.send(lab.payer, lab.refund(lab.keys[0]), reject=4)
        lab.time(END)
        STATS["deadline" if viable else "below"] += 1
    lab.send(lab.buyers[0], lab.change(lab.keys[0], lab.sequence[0], MIN), reject=1)
    if viable:
        lab.send(lab.payer, lab.refund(lab.keys[0]), reject=4)
        expiry = (lab.closed or END) + GRACE
        lab.time(expiry - 1)
        lab.send(lab.buyers[0], lab.refund(lab.keys[0]), reject=4)
        lab.time(expiry)
    lab.reconcile(indices)

    # Reverse the second run and switch the payer for every logical buyer.
    payouts = rng.sample(indices, len(targets))
    if early:
        payouts.reverse()
    for j, i in enumerate(payouts):
        if j and j + 1 == len(payouts):
            lab.time(END + 5 * 365 * DAY)
        personal = (i % 2 == 0) == early
        payer = lab.buyers[i] if personal else lab.payer
        ix = lab.refund(lab.keys[i])
        if targets[i]:
            lab.send(payer, ix)
            lab.returned[i] = targets[i]
            STATS["buyer" if personal else "sponsor"] += 1
            lab.reconcile([i])
        # Zero positions and a retry with a fresh blockhash must pay nothing.
        lab.send(lab.payer if personal else lab.buyers[i], ix, reject=5)
        lab.reconcile([i])
    lab.reconcile(indices)
    assert lab.vm.get_balance(lab.sale) == lab.rent
    assert lab.returned == targets
    STATS["books"] += 1
    STATS["fees"] += sum(lab.fees.values())
    STATS["principal"] += sum(lab.returned)
    return lab.returned


if __name__ == "__main__":
    for case, book in enumerate(cases()):
        try:
            deadline = exercise(book, case, False)
            manual = exercise(book, case, True)
            assert manual == deadline == book
        except Exception as exc:
            raise RuntimeError(f"Seed {SEED}, book {case}, {len(book)} positions") from exc
    assert STATS["books"] == 38
    assert STATS["deadline"] == STATS["early"] == 9 and STATS["below"] == 20
    assert STATS["buyer"] == STATS["sponsor"] > 1_000
    assert STATS["fees"] == fixture["TOTALS"]["fees"]
    print("PASS stateful custody in LiteSVM", dict(STATS))
    print("Recovery transaction counts", {k: fixture["TOTALS"][k] for k in ("landed", "rejected")})
    exhaustive_balances()
    empty_recipient()
    print("Including boundary tests", {k: fixture["TOTALS"][k] for k in ("landed", "rejected", "fees")})
