"""Two 40-wallet comparisons. Pass means a measured disagreement, never approval."""
import json
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from struct import unpack_from
from subprocess import PIPE, Popen, check_output

from solders.pubkey import Pubkey

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
Market, ROOT, START, END, SOL, DAY, ALLOCATION, pk = (
    lab[k] for k in ("Market", "ROOT", "START", "END", "SOL", "DAY", "ALLOCATION", "pk"))
GROSS = [100 * SOL] * 39 + [2 * SOL]


def escrow(market, sale, buyer, amount, claimed=None):
    """Presale 0.1.1 Escrow IDL, registry 0. Check the actual on-program ledger."""
    program = market.vm.get_account(sale).owner
    address, _ = Pubkey.find_program_address([b"escrow", bytes(sale), bytes(buyer), b"\0"], program)
    account = market.vm.get_account(address)
    assert account.owner == program and not account.executable
    data = account.data
    assert len(data) == 200 and data[:8] == sha256(b"account:Escrow").digest()[:8]
    assert data[8:72] == bytes(sale) + bytes(buyer)
    deposited, paid, refunded, registry = unpack_from("<QQBB", data, 72)
    cap, _, fee = unpack_from("<QQQ", data, 104)
    assert deposited == amount and registry == fee == 0 and cap == 100 * SOL
    assert paid == (claimed or 0) and refunded == int(claimed is not None)


def compare(codec, extra):
    market = Market(codec, GROSS)
    actions = market.setup_sale()
    participants = list(zip(market.buyers, actions["rows"], strict=True))
    for (wallet, row), gross in zip(participants, GROSS, strict=True):
        market.send("admit", row["approve"], wallet)
        before = market.balance("quoteVault")
        market.send("deposit", row["fund"], wallet)
        assert market.balance("quoteVault") == before + gross
        assert market.balance(row["quote"]) == 0
    assert market.balance("quoteVault") == sum(GROSS)

    # The final wallet draws down at the last whole second of the funding window.
    market.time(END - 1)
    withdrawal = SOL + extra
    sale = pk(market.accounts["address"])
    inputs = dict(buyers=list(map(str, market.buyers)), funds=GROSS, withdrawal=withdrawal,
                  start=START, end=END, mint=str(market.mint), address=str(sale),
                  mints=market.input["mints"], state=market.encoded(sale))
    studio = json.loads(check_output(["node", "--no-addons", "compare.mjs"], cwd=HERE,
                                    input=json.dumps(inputs).encode()))
    wallet, last = participants[-1]
    market.send("partial withdrawal", studio["packets"], wallet)
    assert market.balance(last["quote"]) == withdrawal
    net = GROSS[:-1] + [GROSS[-1] - withdrawal]
    total = sum(net)
    assert all(SOL // 10 <= amount <= 100 * SOL for amount in net)
    assert market.balance("quoteVault") == total == int(studio["current"])
    assert int(studio["peak"]) == sum(GROSS) and studio["qualifying"] == 40
    for buyer, amount in zip(market.buyers, net, strict=True):
        escrow(market, sale, buyer, amount)

    # With exactly 40 wallets every accepted share must be equal. Verify this
    # bound separately from both the Studio Sale and the SDK packet helper.
    feasible = 40 * min(net)
    success = feasible >= 40 * SOL
    accepted = feasible if success else 0
    assert int(studio["feasible"]) == feasible
    assert int(studio["accepted"]) == accepted
    assert int(studio["refund"]) == total - accepted
    assert studio["status"] == ("awaiting-pool" if success else "refunding")
    for buyer, amount, view in zip(market.buyers, net, studio["rows"], strict=True):
        assert view["wallet"] == str(buyer) and int(view["claimable"]) == 0
        assert int(view["tokens"]) == (ALLOCATION // 40 if success else 0)
        assert int(view["pendingRefund"]) == (amount - min(net) if success else 0)
        assert int(view["refundable"]) == (0 if success else amount)

    market.time(END)
    # Use the net ledger in the harness's own independent settlement call too.
    creator = market.build("creator", funds=net, state=market.encoded(sale))
    assert creator["close"] == END and int(creator["total"]) == total
    assert int(creator["expectedAccepted"]) == accepted
    assert int(creator["expectedFirstTokens"]) == int(studio["rows"][0]["tokens"])
    assert market.balance("creatorQuote") == 0
    market.send("creator withdraw", creator["withdraw"])
    received = market.balance("creatorQuote")
    assert received == 400 * SOL and market.balance("quoteVault") == total - received

    # The last buyer already holds the pre-close withdrawal in their wSOL ATA.
    # Measure only the incremental refund here to avoid counting it twice.
    refunds = []
    for i, ((buyer, row), amount) in enumerate(zip(participants, net, strict=True)):
        prior = market.balance(row["quote"])
        assert prior == (withdrawal if i == 39 else 0)
        market.send("overflow", row["refund"], buyer)
        delta = market.balance(row["quote"]) - prior
        assert delta == (total - received) * amount // total
        refunds.append(delta)
    quote_dust = market.balance("quoteVault")
    assert quote_dust == 9 and received + sum(refunds) + quote_dust == total
    assert sum(GROSS) == received + quote_dust + sum(market.balance(r["quote"]) for _, r in participants)

    market.time(END + 30 * DAY)
    claims = []
    for (buyer, row), amount in zip(participants, net, strict=True):
        assert market.balance(row["base"]) == 0
        market.send("fully vested", row["claim"], buyer)
        units = market.balance(row["base"])
        assert units == ALLOCATION * amount // total and units > 0
        escrow(market, sale, buyer, amount, units)
        claims.append(units)
    base_dust = market.balance("baseVault")
    assert base_dust == (25 if extra else 5) and sum(claims) + base_dust == ALLOCATION
    assert sum(units > ALLOCATION // 40 for units in claims) == 39
    assert market.balance("creatorBase") + sum(claims) + base_dust == 10**18
    print("PASS comparison", json.dumps({
        "lastNet": net[-1], "studio": {k: studio[k] for k in ("status", "feasible", "accepted", "refund")},
        "native": {"creator": received, "refunds": sum(refunds), "largeRefundEach": refunds[0],
                   "lastRefund": refunds[-1], "claimants": len(claims), "largeTokensEach": str(claims[0]),
                   "lastTokens": str(claims[-1]), "quoteDust": quote_dust, "baseDust": base_dust},
        "maxBytes": market.max_bytes}))


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            for extra_lamports in (0, 1):
                compare(sdk, extra_lamports)
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
