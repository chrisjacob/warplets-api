"""End-to-end native control at the scaled exact floor. No configurable targets."""
from pathlib import Path
from runpy import run_path
from struct import unpack_from
import json
import sys

HERE = Path(__file__).resolve().parent
p = run_path(str(HERE / "proof.py"))
sale_api = run_path(str(HERE.parent / "meteora/devnet-success/adapter.py"))
pool_api = run_path(str(HERE.parent / "meteora/devnet-pool/adapter.py"))
pk, data, step, done, snapshot, amount, supply = (p[k] for k in
    ("pk", "data", "step", "done", "snapshot", "amount", "supply"))
PRESALE, DAMM, NATIVE = sale_api["PRESALE"], pool_api["DAMM"], p["NATIVE"]
unpack = sale_api["instructions"]
ISSUED, BASE = 10**18, 400_000_000 * 10**9
BID, FLOOR, COUNT = 250_000, 10_000_000, 40
DURATION = 780


def run():
    payer = p["identity"]()
    mint, base, nft = (p["role"]("exact/" + name) for name in ("mint", "base", "nft"))
    buyers = [p["role"](f"exact/buyer{i}") for i in range(COUNT)]
    owners = [person.pubkey() for person in buyers]
    owner, asset = payer.pubkey(), mint.pubkey()
    rent = p["rent"](82)
    schedule = p["STATE"] / "exact.time"
    if not schedule.exists():
        slot, now, wallet = snapshot([owner, NATIVE])
        assert supply(wallet[NATIVE]) == 0 and wallet[owner]["lamports"] >= 67_000_000
        assert rent == 540750 and p["rent"](165) == 754475
        p["save"](schedule, dict(start=now + 120, slot=slot, initial=wallet[owner]["lamports"]))
    start = json.loads(schedule.read_text())["start"]
    end = start + DURATION
    args = dict(creator=owner, mint=asset, nft=nft.pubkey(), mint_rent=rent)
    with sale_api["sdk"](**args, base=base.pubkey(), buyers=owners, start=start, duration=DURATION) as build:
        setup = build("setup")
        a = {k: pk(v) for k, v in setup["addresses"].items()}
        rows = [{k: pk(v) for k, v in row.items()} for row in setup["rows"]]
        sale, base_vault, quote, inventory, operator = (a[k] for k in
            ("address", "baseVault", "quoteVault", "creatorBase", "operator"))
        pool, pos, va, vb = (a[k] for k in ("pool", "position", "tokenAVault", "tokenBVault"))
        bids = [row["escrow"] for row in rows]
        accounts = [sale, base_vault, quote, inventory, operator, asset, a["creatorQuote"]]
        print("Exact floor test", sale, "mint", asset, "window", start, end, flush=True)

        def position(state, i, deposited, claimed=0):
            account = state[bids[i]]
            raw = data(account)
            assert account["owner"] == str(PRESALE) and len(raw) == 200
            assert raw[8:72] == bytes(sale) + bytes(owners[i])
            assert unpack_from("<QQBB", raw, 72) == (deposited, claimed, 0, 0)
            assert unpack_from("<Q", raw, 104)[0] == BID

        def minted(old, new):
            assert old[asset] is old[inventory] is None
            assert supply(new[asset]) == amount(new[inventory], asset, owner) == ISSUED

        def initialized(old, new):
            assert old[sale] is old[quote] is old[base_vault] is None
            assert new[sale]["owner"] == str(PRESALE)
            assert amount(new[base_vault], asset) == BASE
            assert amount(new[inventory], asset, owner) == ISSUED - BASE
            assert amount(new[quote], NATIVE) == 0

        def plan(action, indices=()):
            all_bids = action in ("open", "inspect")
            group = list(range(COUNT)) if all_bids else list(indices)
            extra = [rows[i]["quote"] for i in group] if action == "sponsored" else []
            _, now, state = snapshot([*accounts, *[bids[i] for i in group], *extra])
            assert state[sale]["owner"] == str(PRESALE) and state[operator] is None
            assert supply(state[asset]) == ISSUED
            if action in ("open", "admit", "sponsored"):
                assert amount(state[inventory], asset, owner) == ISSUED - BASE
                assert amount(state[base_vault], asset) == BASE and state[a["creatorQuote"]] is None
            if action == "admit":
                assert all(state[bids[i]] is None for i in group)
                assert amount(state[quote], NATIVE) == 0
            if action == "sponsored":
                assert amount(state[quote], NATIVE) == indices[0] * BID
                assert all(state[k] is None for k in extra)
                for i in group:
                    position(state, i, 0)
            if action == "open":
                assert amount(state[quote], NATIVE) == FLOOR
                for i in group:
                    position(state, i, BID)
            payload = dict(state=data(state[sale]), now=now)
            if not all_bids:
                payload["indices"] = list(indices)
            if action != "admit":
                payload["escrows"] = [data(state[bids[i]]) for i in group]
            return build(action, **payload)

        if not done("exact_mint"):
            step("exact_mint", [payer, mint], unpack(setup["mint"]), 1_500_000, minted)
        if not done("exact_setup"):
            _, now, cur = snapshot([asset, inventory])
            assert now < start and supply(cur[asset]) == amount(cur[inventory], asset, owner) == ISSUED
            step("exact_setup", [payer, base], unpack(setup["initialize"]), 6_000_000, initialized)
        p["wait_until"](start)
        for offset in range(0, COUNT, 5):
            label = f"exact_admit_{offset}"
            if done(label):
                continue
            group = list(range(offset, offset + 5))

            def admitted(old, new):
                assert old[operator] is new[operator] is None
                for i in group:
                    assert old[bids[i]] is None
                    position(new, i, 0)

            step(label, [payer, base], unpack(plan("admit", group)["packets"]), 4_500_000, admitted)
        for offset in range(0, COUNT, 3):
            label = f"exact_bid_{offset}"
            if done(label):
                continue
            group = list(range(offset, min(offset+3, COUNT)))

            def added(old, new):
                assert amount(old[quote], NATIVE) == offset * BID
                assert amount(new[quote], NATIVE) == (offset + len(group)) * BID
                expected = len(group) * BID + 5000 * (len(group)+1)
                assert old[owner]["lamports"] - new[owner]["lamports"] == expected
                for i in group:
                    position(old, i, 0)
                    position(new, i, BID)
                    assert old[rows[i]["quote"]] is new[rows[i]["quote"]] is None

            step(label, [payer, *[buyers[i] for i in group]], unpack(plan("sponsored", group)["packets"]),
                 770_000, added)

        def opened(old, new):
            # The only sale proceeds in this fixture go to the new pool.
            assert old[pool] is old[pos] is old[va] is old[vb] is None
            assert new[pool]["owner"] == new[pos]["owner"] == str(DAMM)
            assert amount(old[quote], NATIVE) == FLOOR and amount(new[quote], NATIVE) == 0
            assert old[a["creatorQuote"]] is None and amount(new[a["creatorQuote"]], NATIVE, owner) == 0
            assert amount(new[va], asset, a["poolAuthority"]) == BASE
            assert amount(new[vb], NATIVE, a["poolAuthority"]) == FLOOR
            assert amount(new[inventory], asset, owner) == ISSUED - 2*BASE

        if not done("exact_open"):
            p["wait_until"](end)
            step("exact_open", [payer, nft], unpack(plan("open")["packets"]), 12_000_000, opened)

        def claimed(old, new):
            target = rows[0]["base"]
            assert old[target] is None
            credit = amount(new[target], asset, owners[0])
            assert 0 < credit < BASE // COUNT
            assert amount(new[base_vault], asset) == BASE - credit
            position(old, 0, BID)
            position(new, 0, BID, credit)

        if not done("exact_claim"):
            p["wait_until"](end+5)
            claim = plan("claimSponsored", [0])
            step("exact_claim", [payer, buyers[0]], unpack(claim["packets"]), 950_000, claimed)

        observed = plan("inspect")
        assert not observed["packets"]
        claimed = int(observed["claimed"])
        # Use the pinned DAMM SDK to check the locked position after the
        # protection interval. No swap is submitted in this campaign.
        p["wait_until"](done("exact_open")["blockTime"] + 100)
        slot, now, final = snapshot([*accounts, *bids, pool, pos, va, vb, rows[0]["base"]])
        assert amount(final[rows[0]["base"]], asset, owners[0]) == claimed > 0
        assert amount(final[inventory], asset, owner) == ISSUED - 2*BASE
        assert amount(final[base_vault], asset) == BASE - claimed
        assert amount(final[va], asset, a["poolAuthority"]) == BASE
        assert amount(final[vb], NATIVE, a["poolAuthority"]) == FLOOR
        assert amount(final[quote], NATIVE) == amount(final[a["creatorQuote"]], NATIVE, owner) == 0
        assert final[pool]["owner"] == final[pos]["owner"] == str(DAMM)
        assert final[operator] is None
        for i in range(COUNT):
            position(final, i, BID, claimed if i == 0 else 0)
        with pool_api["sdk"](**args, trader=owners[0]) as verify:
            view = verify("buy", pool=data(final[pool]), position=data(final[pos]), now=now)
            assert all(a[name] == pk(view["addresses"][name]) for name in
                       ["pool", "position", "tokenAVault", "tokenBVault", "positionNftAccount"])
        out = p["STATE"] / "exact.check"
        if not out.exists():
            p["save"](out, dict(start=start, end=end, slot=slot, mint=str(asset), nft=str(nft.pubkey()),
                                 base=str(base.pubkey()), owners=list(map(str, owners)), rows=setup["rows"],
                                 addresses=setup["addresses"], claimed=claimed, principal=FLOOR,
                                 locked=view["locked"], activation=view["before"]["activation"]))
        print("PASS 40 equal approvals, funded and locked, partial vested units", claimed, flush=True)
        p["env"]["status"](owner)


if __name__ == "__main__":
    assert sys.argv[1:] == ["--devnet-once"]
    run()
