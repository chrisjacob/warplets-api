"""Finite native DAMM rehearsal for isolated Devnet identities and scaled amounts."""
from pathlib import Path
from runpy import run_path
import sys

HERE = Path(__file__).resolve().parent
p = run_path(str(HERE / "proof.py"))
adapter = run_path(str(HERE.parent / "meteora/devnet-pool/adapter.py"))
pk, amount, supply, done, step, data = (p[k] for k in ("pk", "amount", "supply", "done", "step", "data"))
unpack = adapter["instructions"]
DAMM = adapter["DAMM"]
NATIVE = p["NATIVE"]
TOTAL = 10**18
SEED_A, SEED_B = 400_000_000 * 10**9, 10_000_000
BOUGHT, SOLD = 3_921_180_314_882_661, 100_000 * 10**9


def trade(prefix, build, a, payer, trader, mint, nft):
    remaining = {"pool": TOTAL - SEED_A, "live": 0}[prefix]
    owner, asset, user = payer.pubkey(), mint.pubkey(), trader.pubkey()
    pool, pos, va, vb = (a[k] for k in ("pool", "position", "tokenAVault", "tokenBVault"))
    creator_base, trader_base = a["creatorBase"], a["traderBase"]

    def vaults(state, base, quote):
        assert amount(state[va], asset, a["poolAuthority"]) == base
        assert amount(state[vb], NATIVE, a["poolAuthority"]) == quote

    def read(action):
        _, now, state = p["snapshot"]([pool, pos, va, vb, asset, creator_base, trader_base])
        assert state[pool]["owner"] == state[pos]["owner"] == str(DAMM)
        assert supply(state[asset]) == TOTAL and amount(state[creator_base], asset, owner) == remaining
        response = build(action, pool=data(state[pool]), position=data(state[pos]), now=now)
        check = response["before"]
        vaults(state, int(check["vaultA"]), int(check["vaultB"]))
        print(action, "verified locked position and pool", check, flush=True)
        return response

    def bought(old, new):
        assert old[trader_base] is None and old[a["traderQuote"]] is None
        assert amount(new[trader_base], asset, user) == BOUGHT and new[a["traderQuote"]] is None
        assert old[user]["lamports"] - new[user]["lamports"] == 105_000 + new[trader_base]["lamports"]
        vaults(new, SEED_A - BOUGHT, SEED_B + 100_000)

    def sold(old, new):
        assert amount(new[trader_base], asset, user) == BOUGHT - SOLD
        assert old[a["traderQuote"]] is new[a["traderQuote"]] is None
        assert new[user]["lamports"] - old[user]["lamports"] == 2_523 - 5_000
        vaults(new, SEED_A - BOUGHT + SOLD, 10_097_477)

    def claimed(old, new):
        quote = a["creatorQuote"]
        assert amount(old[quote], NATIVE, owner) == 0 and new[quote] is None
        assert new[owner]["lamports"] - old[owner]["lamports"] == 410 + old[quote]["lamports"] - 5_000
        vaults(new, SEED_A - BOUGHT + SOLD, 10_097_067)

    if not done(prefix + "_buy"):
        # The exact-floor controller has already waited through this interval.
        if prefix == "pool":
            p["wait_until"](p["snapshot"]([])[1] + 90)
        step(prefix + "_buy", [trader], unpack(read("buy")["packets"]), 3_000_000, bought)
    if not done(prefix + "_sell"):
        step(prefix + "_sell", [trader], unpack(read("sell")["packets"]), 5_000, sold)
    if not done(prefix + "_claim"):
        step(prefix + "_claim", [payer], unpack(read("claim")["packets"]), 5_000, claimed)
    result = read("inspect")
    out = p["STATE"] / (prefix + ".check")
    if not out.exists():
        p["save"](out, dict(mint=str(asset), nft=str(nft.pubkey()), trader=str(user), **result))


def run():
    payer = p["identity"]()
    mint, nft, trader = (p["role"](name) for name in ("pool/mint", "pool/nft", "trader"))
    owner, asset, user = payer.pubkey(), mint.pubkey(), trader.pubkey()
    with adapter["sdk"](creator=owner, mint=asset, nft=nft.pubkey(), trader=user, mint_rent=p["rent"](82)) as build:
        setup = build("setup")
        a = {k: pk(v) for k, v in setup["addresses"].items()}
        pool, pos, va, vb = (a[k] for k in ("pool", "position", "tokenAVault", "tokenBVault"))
        creator_base = a["creatorBase"]
        print("Public Devnet pool", pool, "position", pos, "mint", asset, flush=True)

        def minted(old, new):
            assert old[asset] is None and old[creator_base] is None
            assert supply(new[asset]) == amount(new[creator_base], asset, owner) == TOTAL

        def vaults(state, base, quote):
            assert amount(state[va], asset, a["poolAuthority"]) == base
            assert amount(state[vb], NATIVE, a["poolAuthority"]) == quote

        def opened(old, new):
            assert all(old[key] is None for key in [pool, pos, va, vb, nft.pubkey()])
            assert old[a["creatorQuote"]] is None
            assert new[pool]["owner"] == new[pos]["owner"] == str(DAMM)
            assert amount(new[creator_base], asset, owner) == TOTAL - SEED_A
            assert amount(new[a["creatorQuote"]], NATIVE, owner) == 0
            vaults(new, SEED_A, SEED_B)

        if not done("pool_mint"):
            step("pool_mint", [payer, mint], unpack(setup["mint"]), 4_000_000, minted)
        if not done("pool_open"):
            _, _, accounts = p["snapshot"]([asset, creator_base])
            assert supply(accounts[asset]) == amount(accounts[creator_base], asset, owner) == TOTAL
            step("pool_open", [payer, nft], unpack(setup["open"]), 45_000_000, opened)
        p["fund"]("trader", payer, user)

        trade("pool", build, a, payer, trader, mint, nft)
        p["env"]["status"](owner)


if __name__ == "__main__":
    assert sys.argv[1:] == ["--devnet-once"]
    run()
