"""One native Devnet failure, holder-only withdrawal and recovery. No creator release."""
from pathlib import Path
from runpy import run_path
from struct import unpack_from
import json
import sys

HERE = Path(__file__).resolve().parent
p = run_path(str(HERE / "proof.py"))
api = run_path(str(HERE.parent / "meteora/devnet-refund/adapter.py"))
pk, amount, supply, done, step, data = (p[k] for k in ("pk", "amount", "supply", "done", "step", "data"))
PRESALE, unpack = api["PRESALE"], api["instructions"]
NATIVE = p["NATIVE"]
TOTAL, ALLOCATION = 10**18, 400_000_000 * 10**9
GROSS, EXIT, NET = 250_000, 50_000, 200_000


def run():
    payer = p["identity"]()
    mint, base, buyer = (p["role"](k) for k in ("refund/mint", "refund/base", "buyer"))
    owner, asset, user = payer.pubkey(), mint.pubkey(), buyer.pubkey()
    p["fund"]("buyer", payer, user)
    schedule = p["STATE"] / "refund.time"
    if not schedule.exists():
        p["save"](schedule, dict(start=p["snapshot"]([])[1] + 120))
    start = json.loads(schedule.read_text())["start"]
    end = start + 240
    roles = dict(creator=owner, base=base.pubkey(), mint=asset, buyer=user)
    rent = p["rent"](82)
    with api["sdk"](**roles, mint_rent=rent, start=start) as build:
        setup = build("setup")
        keys = {k: pk(v) for k, v in setup["addresses"].items()}
        sale, position, vault, quote = (keys[k] for k in ("address", "escrow", "quoteVault", "buyerQuote"))
        operator, inventory = keys["operator"], keys["creatorBase"]
        print("Devnet sale", sale, "buyer", user, "window", start, end, flush=True)

        def minted(old, new):
            assert old[asset] is None and old[inventory] is None
            assert supply(new[asset]) == amount(new[inventory], asset, owner) == TOTAL

        def initialized(old, new):
            assert old[sale] is old[vault] is old[keys["baseVault"]] is None
            assert new[sale]["owner"] == str(PRESALE)
            assert amount(new[keys["baseVault"]], asset) == ALLOCATION
            assert amount(new[inventory], asset, owner) == TOTAL - ALLOCATION
            assert amount(new[vault], NATIVE) == 0

        def record(state, expected, paid=0):
            row = data(state[position])
            assert state[position]["owner"] == state[sale]["owner"] == str(PRESALE)
            assert len(row) == 200 and row[8:72] == bytes(sale) + bytes(user)
            assert unpack_from("<QQBB", row, 72) == (expected, 0, paid, 0)
            assert unpack_from("<Q", row, 104)[0] == GROSS

        def admitted(old, new):
            assert old[operator] is new[operator] is old[position] is None
            record(new, 0)

        def funded(old, new):
            assert old[quote] is new[quote] is None
            record(new, GROSS)
            assert amount(new[vault], NATIVE) == GROSS
            assert old[user]["lamports"] - new[user]["lamports"] == GROSS + 5_000

        def withdrawn(old, new):
            record(new, NET)
            assert amount(new[vault], NATIVE) == NET
            assert old[quote] is None and amount(new[quote], NATIVE, user) == EXIT

        def request(action):
            _, now, state = p["snapshot"]([sale, position, vault, quote, operator, keys["baseVault"],
                                             inventory, keys["buyerBase"], asset, keys["creatorQuote"]])
            assert state[sale]["owner"] == str(PRESALE) and state[operator] is None
            assert supply(state[asset]) == TOTAL
            assert amount(state[inventory], asset, owner) == TOTAL - ALLOCATION
            assert amount(state[keys["baseVault"]], asset) == ALLOCATION
            assert state[keys["buyerBase"]] is state[keys["creatorQuote"]] is None
            escrow = None if action == "admit" else data(state[position])
            if action in ("deposit", "withdraw"):
                assert state[quote] is None and state[position]["owner"] == str(PRESALE)
            if action.startswith("refund"):
                full = action == "refundFull"
                due = GROSS if full else NET
                record(state, due)
                assert amount(state[vault], NATIVE) == due
                assert state[quote] is None if full else amount(state[quote], NATIVE, user) == EXIT
            return build(action, state=data(state[sale]), escrow=escrow, now=now)["packets"]

        if not done("sale_mint"):
            step("sale_mint", [payer, mint], unpack(setup["mint"]), 4_000_000, minted)
        if not done("sale_initialize"):
            _, now, cur = p["snapshot"]([NATIVE, asset, inventory])
            assert now < start and supply(cur[asset]) == amount(cur[inventory], asset, owner) == TOTAL
            assert supply(cur[NATIVE]) == 0
            step("sale_initialize", [payer, base], unpack(setup["initialize"]), 16_000_000, initialized)
        if not done("sale_admit"):
            p["wait_until"](start)
            step("sale_admit", [payer, base], unpack(request("admit")), 4_000_000, admitted)
        # No creator instruction or signature from here on.
        del payer, base, mint
        if not done("sale_deposit"):
            step("sale_deposit", [buyer], unpack(request("deposit")), 255_000, funded)

        def rejection(label, code):
            path = p["STATE"] / (label + ".simulation")
            if path.exists():
                return
            group = api["reference"](roles, rent, start)["refund"]["packets"]
            result = step(label, [buyer], unpack(group), 0, None,
                          negative={"InstructionError": [1, {"Custom": code}]})
            p["save"](path, result)

        if not done("sale_withdraw") and not done("sale_refund") and p["snapshot"]([])[1] < end - 45:
            rejection("early_refund", 6014)
            step("sale_withdraw", [buyer], unpack(request("withdraw")), 3_000_000, withdrawn)
        partial = bool(done("sale_withdraw"))
        suffix = "" if partial else "Full"
        due = NET if partial else GROSS

        def paid(old, new):
            record(old, due)
            record(new, due, 1)
            assert amount(old[vault], NATIVE) == due and amount(new[vault], NATIVE) == 0
            assert amount(new[quote], NATIVE, user) == GROSS

        if not done("sale_refund"):
            p["wait_until"](end)
            step("sale_refund", [buyer], unpack(request("refund" + suffix)), 3_000_000, paid)
        assert not request("inspect" + suffix)
        rejection("duplicate_refund", 6022)
        slot, _, last = p["snapshot"]([vault, sale, position, quote])
        record(last, due, 1)
        assert amount(last[vault], NATIVE) == 0 and amount(last[quote], NATIVE, user) == GROSS
        file = p["STATE"] / "refund.check"
        if not file.exists():
            p["save"](file, dict(slot=slot, addresses=setup["addresses"], start=start, end=end,
                                 buyer=str(user), mint=str(asset), deposit=GROSS, withdrawn=GROSS-due,
                                 refund=due, walletWrapped=GROSS, remainingVault=0))
        print("PASS returned", GROSS, "wSOL lamports to original buyer", flush=True)
        p["env"]["status"](owner)


if __name__ == "__main__":
    assert sys.argv[1:] == ["--devnet-once"]
    run()
