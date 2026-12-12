"""Offline native deadline comparison. A passing test confirms the mismatch."""
import json
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
Market, ROOT, START, SOL, DAY, ALLOCATION, pk = (
    lab[k] for k in ("Market", "ROOT", "START", "SOL", "DAY", "ALLOCATION", "pk"))
TARGET = START + 3 * DAY
END = START + 30 * DAY
CAP = 400 * SOL
EXCESS = SOL // 100
FUNDS = [10 * SOL + EXCESS] + [10 * SOL] * 39


def exercise(codec):
    market = Market(codec, FUNDS)
    vm = market.vm
    address = pk(market.accounts["address"])
    # The existing year control uses 365 days. Also test the exact anniversary
    # for this start date, which spans a leap day.
    market.input["end"] = START + 366 * DAY
    controls = market.build("initialize")
    for days, case in ((365, "year"), (366, "regular")):
        market.send(f"{days}-day vault", controls[case], error="InvalidPresaleInfo")
        assert vm.get_account(address) is None and market.balance("creatorBase") == 10**18
    market.input["end"] = END
    actions = market.setup_sale()
    for wallet, row in zip(market.buyers, actions["rows"], strict=True):
        market.send("approved buyer", row["approve"], wallet)
        market.send("deposit", row["fund"], wallet)
    assert market.balance("quoteVault") == sum(FUNDS) == CAP + EXCESS
    buyer, row = market.buyers[0], actions["rows"][0]
    market.time(TARGET)
    model = json.loads(check_output(["node", "--no-addons", "founding.mjs"], cwd=HERE, input=json.dumps({
        "buyers": list(map(str, market.buyers)), "funds": FUNDS, "start": START, "target": TARGET}).encode()))
    assert model["status"] == "awaiting-pool" and int(model["accepted"]) == CAP
    assert int(model["refund"]) == EXCESS and model["deadline"] == START + 366 * DAY

    # The SDK constructs creator instructions only for an ended presale. Ask
    # the offline codec to describe that future operation using the current
    # account bytes. Never advance the VM to build a packet or rewind its clock.
    request = dict(market.input, action="creator", state=market.encoded(address), now=END)
    codec.stdin.write(json.dumps(request) + "\n")
    codec.stdin.flush()
    planned = json.loads(codec.stdout.readline())
    assert vm.get_clock().unix_timestamp == TARGET
    assert planned["close"] == END and int(planned["total"]) == CAP + EXCESS
    assert int(planned["expectedAccepted"]) == CAP

    def snapshot():
        keys = [str(address), row["quote"], *(market.accounts[k] for k in
                ("baseVault", "quoteVault", "creatorBase", "creatorQuote"))]
        return [vm.get_account(pk(key)) for key in keys]

    def rejected(label, at, error):
        market.time(at)
        assert vm.get_clock().unix_timestamp == at
        before = snapshot()
        market.send(label, planned["withdraw"], error=error)
        assert snapshot() == before

    early_error = "PresaleNotOpenForWithdraw"
    rejected("day 3 oversubscribed", TARGET, early_error)
    assert market.balance("creatorQuote") == 0 and market.balance(row["quote"]) == 0
    market.time(TARGET + 1)
    market.send("buyer withdrawal after target", actions["withdraw"], buyer)
    assert market.balance(row["quote"]) == EXCESS and market.balance("quoteVault") == CAP
    rejected("day 3 exact cap", TARGET + 1, early_error)
    rejected("one second before deadline", END - 1, early_error)
    market.time(END)
    actual = market.build("creator", state=market.encoded(address), funds=[10 * SOL] * 40)
    assert actual["close"] == END and int(actual["total"]) == int(actual["expectedAccepted"]) == CAP
    assert actual["withdraw"] == planned["withdraw"]
    market.send("creator at deadline", actual["withdraw"])
    assert market.balance("creatorQuote") == CAP and market.balance("quoteVault") == 0
    # Market.send expires each blockhash. This is a newly signed second request.
    rejected("second creator withdrawal", END + 1, "CreatorAlreadyWithdrawn")
    assert market.balance("baseVault") == ALLOCATION
    assert market.balance("creatorQuote") + market.balance(row["quote"]) == sum(FUNDS)
    print("PASS founding timing mismatch", json.dumps({
        "wallets": len(FUNDS), "studioAtTarget": model["status"], "targetDay": 3, "nativeEndDay": 30,
        "buyerWithdrawal": market.balance(row["quote"]), "creatorAtDeadline": market.balance("creatorQuote"),
        "maxBytes": market.max_bytes}))


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            exercise(sdk)
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
