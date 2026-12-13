"""Conditional arithmetic proofs for the expired Rust recovery fixture only.

Model review and local VM tests are separate. This script never loads a
program, calls a network, or consumes a key. See ARITHMETIC.md for assumptions.
"""
from hashlib import sha256
from pathlib import Path
import sys

import z3 as z

if not __debug__ or not sys.flags.isolated or not sys.dont_write_bytecode or len(sys.argv) != 1:
    raise RuntimeError("Run with -I -B and no arguments")
if z.get_version() != (4, 15, 4, 0):
    raise RuntimeError("Expected z3-solver 4.15.4.0")

# Drift detector only. The model below is a manual translation of this source.
SOURCE = "edbf3d1a46b2bae0cbd805b8008c7e784c34f3c51c5f7287f8bf6154d0ee366f"
source = Path(__file__).with_name("lab.rs").read_bytes().replace(b"\r\n", b"\n")
if sha256(source).hexdigest() != SOURCE:
    raise RuntimeError("Review the model against the changed Rust source before updating the pin")

U64, I64 = 2**64 - 1, 2**63 - 1
SOL = 10**9
MIN, MAX, FLOOR = SOL // 10, 100 * SOL, 40 * SOL
OPEN, DEADLINE = 1_704_067_200, 1_735_689_600
NOTICE, GRACE = OPEN + 3 * 86_400, 3_600
proofs, controls = [], []


def check(name, assumptions, *claims):
    # First obtain a witness. A contradictory precondition must fail the run.
    solver = z.Solver()
    solver.set(timeout=10_000)
    solver.add(assumptions)
    status = solver.check()
    if status != z.sat:
        raise RuntimeError(f"{name} preconditions {status}, {solver.reason_unknown()}")
    if not claims:
        controls.append(name)
        print("SAT control", name)
        return
    solver.add(z.Not(z.And(*claims)))
    status = solver.check()
    if status != z.unsat:
        reason = solver.model() if status == z.sat else solver.reason_unknown()
        raise RuntimeError(f"{name} {status}, {reason}")
    proofs.append(name)
    print("UNSAT counterexample", name)


def u64(*values):
    return z.And(*(z.And(v >= 0, v <= U64) for v in values))


def valid(amount):
    return z.Or(amount == 0, z.And(MIN <= amount, amount <= MAX))


def clipped(amount):
    return z.If(amount > SOL, SOL, amount)


def funded(amount):
    return z.If(amount > 0, 1, 0)


def book(owed, cover, count):
    # Necessary bounds for any sum of valid positions. Checking this superset
    # allows symbolic reasoning without enumerating the other accounts.
    return z.And(u64(owed, cover, count), count * MIN <= cover, cover <= count * SOL,
                 cover <= owed, owed <= count * MAX)


def machine_width():
    x, y = z.BitVecs("x y", 64)
    for op, wide, low, guard in (
        ("add", z.ZeroExt(1, x) + z.ZeroExt(1, y), x + y, z.ULE(x, ~y)),
        ("sub", z.ZeroExt(1, x) - z.ZeroExt(1, y), x - y, z.UGE(x, y)),
    ):
        check(f"u64 checked {op}", True, guard == (z.Extract(64, 64, wide) == 0),
              guard == (wide == z.ZeroExt(1, low)))
        check(f"{op} rejects an out-of-range result", z.Not(guard))


def setup():
    rent, existing, sponsor, gift, owed, vault = z.Ints("rent existing sponsor gift owed vault")
    missing = z.If(existing < rent, rent - existing, 0)
    after = existing + missing
    check("sponsor tops up only missing rent", z.And(u64(existing, rent, sponsor), sponsor >= missing),
          u64(missing, after, sponsor - missing), after >= rent, after >= existing,
          after == z.If(existing > rent, existing, rent),
          sponsor + existing == sponsor - missing + after)
    cover, count = z.Ints("cover count")
    check("empty admission leaves zero incremental liability", book(owed, cover, count),
          book(owed + 0, cover + clipped(0), count + funded(0)),
          cover + clipped(0) == cover, count + funded(0) == count)
    check("external credit increases only surplus",
          z.And(u64(gift, owed, vault, rent, vault + gift), vault >= owed + rent),
          vault + gift >= owed + rent, (vault + gift) - owed == (vault - owed) + gift)


def change(deposit):
    # Split the current buyer out of the rest of the book. The rest is
    # unchanged by this transition. All arithmetic below is mathematical
    # integer arithmetic bounded at the exact Rust intermediate results.
    other, cover, count = z.Ints("other cover count")
    b, wallet, reserve, seq, d = z.Ints("balance wallet reserve sequence amount")
    debt = other + b
    coverage = cover + clipped(b)
    holders = count + funded(b)
    vault = debt + reserve
    delta = d if deposit else -d
    new = b + delta
    new_debt = (debt - b) + new
    new_cover = (coverage - clipped(b)) + clipped(new)
    new_count = (holders - funded(b)) + funded(new)
    new_vault, new_wallet = vault + delta, wallet - delta

    before = z.And(book(other, cover, count), valid(b), u64(vault, reserve, wallet, seq, d), d > 0)
    checks = u64(new, debt - b, new_debt, coverage - clipped(b), new_cover,
                 holders - funded(b), new_count, new_vault, new_wallet, seq + 1)
    # Solvent external transfer and legal target are sufficient for every
    # intermediate to fit, independently of the program's arithmetic guards.
    allowed = z.And(before, valid(new), seq < U64, u64(new_vault, new_wallet))
    name = "deposit" if deposit else "withdraw"
    check(name + " intermediate bounds", allowed,
          book(debt, coverage, holders), vault >= debt, checks)
    success = z.And(before, valid(new), checks)
    check(name + " preserves ledger and funds", success,
          book(new_debt, new_cover, new_count), new_debt == other + new,
          new_cover == cover + clipped(new), new_count == count + funded(new),
          new_vault - new_debt == reserve, new_wallet + new == wallet + b,
          new_vault + new_wallet == vault + wallet, seq + 1 > seq)
    supplied = z.Int("supplied_sequence")
    check(name + " consumes the submitted sequence", z.And(success, supplied == seq),
          supplied != seq + 1, z.Implies(seq == U64 - 1, seq + 1 == U64))
    check(name + " sequence exhaustion rejects", z.And(before, seq == U64, valid(new)), z.Not(checks))
    check(name + " crosses the one-SOL clipping point",
          z.And(success, b < SOL, new > SOL) if deposit else z.And(success, b > SOL, new < SOL))
    if deposit:
        check("last sequence and last vault lamport accepted",
              z.And(success, seq == U64 - 1, d == 1, vault == U64 - 1, reserve > 0))
        check("one lamport above vault capacity rejects", z.And(before, vault == U64, d == 1, valid(new)),
              z.Not(checks))
    else:
        check("withdrawal greater than position rejects", z.And(before, d > b), z.Not(checks))


def timing():
    stored, now, later, count, cover, total = z.Ints("stored now later count cover total")
    effective = z.If(stored == 0, DEADLINE, stored)
    viable = z.And(count >= 40, cover >= FLOOR)
    open_now = z.And(now >= OPEN, now < effective)
    can_close = z.And(open_now, now >= NOTICE, viable)

    def ready(t):
        return z.Not(z.Or(t < effective, z.And(viable, t < effective + GRACE)))

    state = z.And(z.Or(stored == 0, z.And(NOTICE <= stored, stored < DEADLINE)),
                  0 <= now, now <= I64, book(total, cover, count))
    check("cutoff and expiry fit the clock", state, u64(effective + GRACE),
          effective + GRACE <= I64, z.Implies(cover >= FLOOR, count >= 40))
    # Before any manual close the field is zero. A later time cannot precede
    # that stored close under the stated monotone-clock assumption.
    check("manual close freezes immediately", z.And(state, stored == 0, can_close),
          now >= NOTICE, now < DEADLINE, count >= 40, cover >= FLOOR, now + GRACE <= I64)
    check("failed minimum unlocks at cutoff", z.And(state, stored == 0, z.Not(viable)),
          z.Not(can_close), ready(now) == (now >= DEADLINE))
    check("viable book waits the full grace period", z.And(state, viable),
          ready(now) == (now >= effective + GRACE))
    check("no overlap or reopening after cutoff", z.And(state, now >= effective, later >= now, later <= I64),
          z.Not(open_now), z.Not(can_close), later >= effective,
          z.Implies(ready(now), ready(later)))
    check("early close cannot be repeated or admit later funding",
          z.And(state, stored == 0, can_close, later >= now, later <= I64),
          z.Not(z.And(later >= OPEN, later < z.If(now == 0, DEADLINE, now))))
    check("all books unlock without an operator", z.And(state, now >= DEADLINE + GRACE),
          ready(now), z.Not(open_now))


def recovery():
    # Let b be a single positive outstanding position in a frozen book.
    # Two unchanged terms capture all other active positions and past refunds.
    b, others, paid, wallet, reserve = z.Ints("b others paid wallet reserve")
    unpaid = b + others
    frozen = unpaid + paid
    vault = unpaid + reserve
    received = wallet + b
    remaining, returned, after = unpaid - b, paid + b, vault - b
    state = z.And(valid(b), b > 0, u64(others, paid, reserve, frozen, vault, wallet))
    checks = u64(received, remaining, returned, after)
    check("refund arithmetic fits with recipient headroom", z.And(state, wallet <= U64 - b), checks)
    check("pair-wide bound implies recipient headroom", z.And(state, vault + wallet <= U64),
          wallet <= U64 - b)
    check("maximum recipient without headroom blocks payment", z.And(state, wallet == U64), z.Not(checks))
    check("refund reduces liability by exactly the buyer balance", z.And(state, checks),
          remaining == others, returned + remaining == frozen,
          after - remaining == reserve, received - wallet == returned - paid,
          after + received == vault + wallet, remaining < unpaid,
          unpaid - remaining >= MIN, returned <= frozen)
    check("last refund leaves exactly the reserve", z.And(state, checks, others == 0),
          after == reserve, returned == frozen, remaining == 0)
    # After a successful refund the program writes zero. Another call
    # cannot pass the positive-balance guard. No later funding can restore
    # this balance if the prior cutoff remains frozen and time is monotone.
    cutoff, now, later = z.Ints("cutoff now later")
    success = z.And(checks, now >= cutoff, b > 0)
    post = z.If(success, 0, b)
    check("no second payment or funding after a successful refund",
          z.And(state, success, cutoff >= NOTICE, cutoff <= DEADLINE, now <= later, later <= I64),
          z.Not(post > 0), z.Not(z.And(later >= OPEN, later < cutoff)))
    check("full recipient after exact refund", z.And(state, checks, wallet + b == U64))
    # Require the check suite to expose a deliberately wrong one-lamport
    # payout in a separate model. This never mutates the program or any VM.
    check("underpayment would break reserve equality",
          z.And(state, checks, vault - (b - 1) - remaining != reserve))


def order():
    # Two arbitrary distinct recipients plus a remainder. Swapping adjacent
    # payouts must preserve balances and every arithmetic precondition.
    x, y, other, paid, excess, wx, wy = z.Ints("x y other paid excess wx wy")

    def step(state, amount, first):
        vault, owed, returned, a, b = state
        return (vault - amount, owed - amount, returned + amount,
                a + amount if first else a, b if first else b + amount)

    unpaid = other + x + y
    initial = unpaid + excess, unpaid, paid, wx, wy
    base = z.And(valid(x), valid(y), x > 0, y > 0, u64(*initial, other, excess, paid + unpaid),
                 wx <= U64 - x, wy <= U64 - y)
    one, two = step(initial, x, True), step(initial, y, False)
    xy, yx = step(one, y, False), step(two, x, True)
    check("distinct refunds commute and all intermediates fit", base, u64(*one, *two, *xy, *yx),
          *(a == b for a, b in zip(xy, yx, strict=True)),
          xy[0] == excess + other, xy[1] == other, xy[2] == paid + x + y,
          xy[3] == wx + x, xy[4] == wy + y)


if __name__ == "__main__":
    print("Expired recovery model", SOURCE, z.get_full_version())
    machine_width()
    setup()
    change(True)
    change(False)
    timing()
    recovery()
    order()
    print(f"PASS {len(proofs)} conditional arithmetic claims and {len(controls)} satisfiable controls")
