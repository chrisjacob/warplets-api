"""Complete the cooperative Devnet fixture using only its isolated generated identities."""
import json
from pathlib import Path
from runpy import run_path
import sys

from solders.system_program import transfer, TransferParams

HERE = Path(__file__).resolve().parent
market = run_path(str(HERE / "pool.py"))
p = market["p"]
Allocation = run_path(str(HERE / "reserves.py"))["Allocation"]
sale = run_path(str(HERE.parent / "meteora/devnet-success/adapter.py"))
GIFT = 2_000_000


def run():
    payer = p["identity"]()
    owner = payer.pubkey()
    def role(name):
        return p["role"]("exact/" + name)

    mint, nft, base, trader = map(role, ("mint", "nft", "base", "trader"))
    buyers = [role(f"buyer{i}").pubkey() for i in range(40)]
    reserves = {k: role(k).pubkey() for k in ("cards", "stake", "earn")}
    asset, user = mint.pubkey(), trader.pubkey()
    assert len({*buyers, owner, asset, user, nft.pubkey(), base.pubkey(), *reserves.values()}) == 48
    prior = json.loads((p["STATE"] / "exact.check").read_text())
    done, step = p["done"], p["step"]
    assert prior["mint"] == str(asset) and prior["nft"] == str(nft.pubkey()) and prior["base"] == str(base.pubkey())
    assert prior["owners"] == list(map(str, buyers)) and prior["principal"] == market["SEED_B"]
    assert done("exact_open")["slot"] < done("exact_claim")["slot"] <= prior["slot"]
    rent = p["rent"](165)
    assert rent == 754475
    plan = Allocation(creator=owner, mint=asset, owners=reserves, rent=rent)
    args = dict(creator=owner, mint=asset, nft=nft.pubkey(), mint_rent=p["rent"](82))
    with market["adapter"]["sdk"](**args, trader=user) as build:
        a = {k: p["pk"](v) for k, v in build("setup")["addresses"].items()}
        with sale["sdk"](**args, buyers=buyers, base=base.pubkey(), start=prior["start"],
                         duration=prior["end"]-prior["start"]) as inspect:
            setup = inspect("setup")
            assert setup["addresses"] == prior["addresses"] and setup["rows"] == prior["rows"]
        s = {k: p["pk"](v) for k, v in prior["addresses"].items()}
        for key in ("pool", "position", "tokenAVault", "tokenBVault", "poolAuthority", "creatorBase", "creatorQuote"):
            assert a[key] == s[key]
        assert plan.source == a["creatorBase"]
        pool, pos = a["pool"], a["position"]

        def check_backing():
            keys = [pool, pos, s["address"], s["operator"], s["baseVault"], s["quoteVault"],
                    a["tokenAVault"], a["tokenBVault"]]
            _, now, state = p["snapshot"](keys, prior["slot"])
            assert state[pool]["owner"] == state[pos]["owner"] == str(market["DAMM"])
            assert state[s["address"]]["owner"] == str(sale["PRESALE"]) and state[s["operator"]] is None
            assert p["amount"](state[s["quoteVault"]], p["NATIVE"], s["authority"]) == 0
            assert p["amount"](state[s["baseVault"]], asset, s["authority"]) == market["SEED_A"] - prior["claimed"]
            next_step = next((x for x in ("buy", "sell", "claim") if not done("live_" + x)), "inspect")
            view = build(next_step, pool=p["data"](state[pool]), position=p["data"](state[pos]), now=now)
            assert view["locked"] == prior["locked"] and view["before"]["activation"] == prior["activation"]
            for key, token, field in (("tokenAVault", asset, "vaultA"), ("tokenBVault", p["NATIVE"], "vaultB")):
                assert p["amount"](state[a[key]], token, a["poolAuthority"]) == int(view["before"][field])

        check_backing()
        if not done("live_reserves"):
            plan.check_before(p["snapshot"](plan.keys)[2])
            step("live_reserves", [payer], plan.instructions(), plan.debit, plan.verify)
        slot, _, funded = p["snapshot"](plan.keys, done("live_reserves")["slot"])
        plan.check_after(funded)
        path = p["STATE"] / "reserves.check"
        if not path.exists():
            p["save"](path, dict(mint=str(asset), slot=slot, source=str(plan.source),
                                  owners={k: str(v) for k, v in reserves.items()},
                                  atas={k: str(v) for k, v in plan.atas.items()}))
        if not done("live_fund"):
            def fresh(old, new):
                assert old[user] is None and new[user]["lamports"] == GIFT
                assert new[user]["owner"] == str(p["SYSTEM"]) and not p["data"](new[user])
                assert old[owner]["lamports"] - new[owner]["lamports"] == GIFT + 5000
            move = transfer(TransferParams(from_pubkey=owner, to_pubkey=user, lamports=GIFT))
            step("live_fund", [payer], [move], GIFT+5000, fresh)
        market["trade"]("live", build, a, payer, trader, mint, nft)
        check_backing()
        plan.check_after(p["snapshot"](plan.keys)[2])
        print("PASS reserve funding, same-mint buy, sell and fee claim, buyer backing unchanged")


if __name__ == "__main__":
    assert sys.argv[1:] == ["--devnet-once"]
    run()
