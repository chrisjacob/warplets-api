"""Offline fee-schedule comparison on the same pinned executable as ../replay."""
from pathlib import Path
from runpy import run_path
from subprocess import check_output, Popen, PIPE
import json

HERE = Path(__file__).resolve().parent
# The original self-testing harness also runs its baseline scenarios on load.
# Keep its image pins, VM setup, transaction bounds and SDK builder unchanged.
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
Market, pk, SOL, START = (lab[k] for k in ("Market", "pk", "SOL", "START"))


def compare(market, ops, curve):
    trader = market.buyers[0]
    ops["create"][-2]["data"] = curve["initializer"]
    market.send("initialize and lock", ops["create"])

    def state():
        return market.build("decode", pool=market.encoded(pk(ops["pool"])),
                            position=market.encoded(pk(ops["position"])))

    initial = state()
    liquidity, locked = int(initial["liquidity"]), int(initial["locked"])
    assert initial["unlocked"] == "0" and locked == liquidity - (100 << 64)
    assert initial["protocolPercent"] == 20 and initial["compoundingBps"] == 5000
    assert initial["mode"] == 2 and initial["dynamic"] == 0
    assert initial["activationType"] == 1 and initial["activation"] == START
    assert int(initial["cliff"]) == curve["rates"]["0"]
    assert int(initial["reduction"]) == curve["reduction"]
    assert initial["periods"] == curve["periods"] and int(initial["frequency"]) == curve["frequency"]
    rounding = [0, 0, 0]

    def swap(second, rate, buy):
        market.time(START + second)
        before = state()
        a, b = int(before["amountA"]), int(before["amountB"])
        amount = SOL if buy else 100_000 * SOL
        gross = amount if buy else b * amount // (a + amount)
        fee = (gross * rate + SOL - 1) // SOL
        protocol = fee // 5
        compound = (fee - protocol) // 2
        lp = fee - protocol - compound
        output = a * (gross - fee) // (b + gross - fee) if buy else gross - fee
        old_b = market.balance(ops["tokenBVault"])
        old_a = market.balance(ops["traderBase"])
        prior = market.vm.get_balance(trader)
        receipt = market.send("buy" if buy else "sell", ops["buy" if buy else "sell"], trader)
        after = state()
        protocol_delta = int(after["protocolB"]) - int(before["protocolB"])
        reserve_delta = int(after["amountB"]) - b
        vault_delta = market.balance(ops["tokenBVault"]) - old_b
        assert protocol_delta == protocol and reserve_delta == (gross - fee if buy else -gross) + compound
        assert vault_delta - reserve_delta - protocol_delta == lp
        assert int(after["amountA"]) - a == (-output if buy else amount)
        assert market.balance(ops["tokenAVault"]) == int(after["amountA"])
        assert vault_delta == (amount if buy else -output)
        assert market.balance(ops["traderBase"]) - old_a == (output if buy else -amount)
        if not buy:
            assert market.vm.get_balance(trader) - prior + receipt.fee() == output
        assert int(after["locked"]) == locked and after["unlocked"] == "0"
        rounding[0] += int(gross * rate % SOL != 0)
        rounding[1] += int(fee % 5 != 0)
        rounding[2] += (fee - protocol) % 2
        if second == 90 and not curve.get("edge"):
            print("buy" if buy else "sell", gross, fee, protocol, compound, lp, output)
        return lp, (lp << 128) // int(before["liquidity"])

    def claim(ix, owner, expected):
        before = market.balance(ops["tokenBVault"])
        market.send("collect position fees", ix, owner)
        received = before - market.balance(ops["tokenBVault"])
        assert received == expected, (received, expected)
        return received

    total = accumulator = 0
    if not curve.get("edge"):
        print("schedule", curve["name"])
    for sec, rate in curve["rates"].items():
        for buy in [True, False]:
            reward, delta = swap(int(sec), rate, buy)
            total += reward
            accumulator += delta
    received = claim(ops["claim"], market.admin, accumulator * locked >> 128)
    if curve.get("edge"):
        print("PASS", curve["name"], curve["rates"]["90"])
        return
    assert all(n > 0 for n in rounding)
    print("lp budget, received, rounding counts", total, received, rounding)
    if curve["name"] in ("exact-10", "exact-end"):
        # Add a tenth of current liquidity. Check independent floors after
        # each position's checkpoint, then verify only the added share exits.
        extra = market.build("additionalLp", reserves=state())
        market.send("create secondary position", extra["create"], trader)
        market.send("supply additional liquidity", extra["add"], trader)
        delta = int(extra["delta"])
        assert int(state()["liquidity"]) == liquidity + delta
        reward, growth = swap(2_592_001, curve["rates"]["90"], True)
        ours = claim(ops["claim"], market.admin, growth * locked >> 128)
        theirs = claim(extra["claim"], trader, growth * delta >> 128)
        assert 0 < theirs < ours < reward
        print("diluted lp budget, locked, added", reward, ours, theirs)
        market.send("remove added liquidity", extra["remove"], trader)
        assert int(state()["liquidity"]) == liquidity and int(state()["locked"]) == locked
    print("PASS", curve["name"], len(curve["rates"]), "buy/sell pairs")


with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        first = Market(sdk, [0])
        packets = first.build("pool")
        source = packets["create"][-2]["data"]
        variants = json.loads(check_output(["node", "--no-addons", "schedules.mjs"], cwd=HERE,
                                           input=source, text=True, encoding="ascii"))
        assert len(variants) == 31 and sum(c.get("edge", False) for c in variants) == 23
        for index, variant in enumerate(variants):
            market = Market(sdk, [0]) if index else first
            ops = market.build("pool") if index else packets
            assert ops["create"][-2]["data"] == source
            compare(market, ops, variant)
    finally:
        sdk.stdin.close()
