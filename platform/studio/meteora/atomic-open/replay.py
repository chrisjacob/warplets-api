"""Offline DAMM timing control, not a v1 activation receipt or a launch path."""
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output

from solders.compute_budget import set_compute_unit_limit, set_compute_unit_price
from solders.keypair import Keypair
from solders.system_program import transfer, TransferParams
from solders.transaction import Transaction

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
FrozenLookup = run_path(str(HERE.parent / "versioned" / "lookup.py"))["FrozenLookup"]
Market, START, SOL, BASE, pk = (lab[k] for k in ("Market", "START", "SOL", "ALLOCATION", "pk"))
DAMM = pk("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG")
NET = SOL // 10


def exercise(codec, templates, mode, shift, rejection=None, sol=120):
    quote = sol * SOL
    output = BASE * NET // (quote + NET)
    market = Market(codec, [0])
    vm, admin, trader = market.vm, market.admin, market.buyers[0]
    # Unconstrained synthetic treasury. No Presale withdrawal or escrow rule.
    source = Keypair()
    escrow = source.pubkey()
    market.signers[escrow] = source
    vm.airdrop(escrow, quote)
    ops = market.build("pool", activation=START)
    initial, swap = ops["create"][-2], ops["buy"][-2]
    lock = ops["create"][-1]
    inputs = dict(init=initial["data"], lock=lock["data"], swap=swap["data"], start=START)
    if not templates:
        templates["source"] = inputs
        templates.update(json.loads(check_output(["node", "--no-addons", "packets.mjs"], cwd=HERE,
                                               input=json.dumps(inputs).encode())))
    assert inputs == templates["source"]
    patches = templates[str(sol)]
    initial["data"] = patches[mode]
    lock["data"] = patches["locked"]
    prefix = [set_compute_unit_limit(600000), set_compute_unit_price(1),
              transfer(TransferParams(from_pubkey=escrow, to_pubkey=admin, lamports=quote)),
              *market.instructions(ops["create"])]

    def wrap(amount):
        return transfer(TransferParams(from_pubkey=admin, to_pubkey=pk(market.accounts["creatorQuote"]),
                                       lamports=amount))

    assert prefix[5] == wrap(120 * SOL)
    prefix[5] = wrap(quote)

    def order(limit):
        swap["data"] = patches[limit]
        return prefix + market.instructions(ops["buy"])

    exact, strict = order("exact"), order("strict")
    assert len(exact) == 15
    for i, name in [(7, "initialize_customizable_pool"), (8, "permanent_lock_position"), (13, "swap2")]:
        assert exact[i].program_id == DAMM and exact[i].data[:8] == sha256(("global:" + name).encode()).digest()[:8]
    # A normal trader signs the buy, distinct from both pool creator and treasury.
    assert {a.pubkey for ix in exact[9:] for a in ix.accounts if a.is_signer} == {trader}
    position_mint = pk(market.input["keys"][4])
    required = {m.pubkey for ix in exact for m in ix.accounts if m.is_signer}
    assert len(required) == 4 and required == {admin, escrow, trader, position_mint}
    legacy = Transaction.new_signed_with_payer(exact, admin, [market.signers[k] for k in required],
                                              vm.latest_blockhash())
    fixed = mode == "fixed"
    assert len(bytes(legacy)) == (1436 if fixed else 1428)
    table = FrozenLookup(market, exact)
    assert len(table.rows) == 16
    at = START + shift
    market.time(at)
    size = 976 if fixed else 968
    writable = {a.pubkey for ix in exact for a in ix.accounts if a.is_writable} - {admin}
    assert vm.get_balance(escrow) == quote and market.balance("creatorBase") == 10**18
    assert all(vm.get_account(pk(ops[field])) is None for field in
               ["pool", "position", "traderQuote", "traderBase", "tokenAVault", "tokenBVault"])

    def fail(instructions, reason):
        prior = {key: vm.get_account(key) for key in writable}
        cash = vm.get_balance(admin)
        result, packet = table.submit(market, instructions, reason)
        index = 7 if reason == "InvalidActivationPoint" else 13
        assert packet == size and f"InstructionError(({index}," in str(result.err())
        assert cash - vm.get_balance(admin) == result.meta().fee()
        assert all(vm.get_account(key) == value for key, value in prior.items())
        print(mode, sol, shift, reason, "rolled back except payer fee", result.meta().fee(),
              "CU", result.meta().compute_units_consumed())

    if rejection:
        fail(exact, rejection)
        return
    # Requiring just one more base unit must roll back the preceding lock,
    # initializer, wrapped SOL accounts and synthetic funding too.
    fail(strict, "ExceededSlippage")
    cash = vm.get_balance(trader)
    creator_cash = vm.get_balance(admin)
    landed, packet = table.submit(market, exact)
    assert packet == size and vm.get_clock().unix_timestamp == at
    assert not vm.get_balance(escrow) and market.balance("creatorBase") == 10**18 - BASE
    assert market.balance("creatorQuote") == 0 and vm.get_account(pk(ops["traderQuote"])) is None
    recipient = vm.get_account(pk(ops["traderBase"]))
    assert recipient.data[:64] == bytes(market.mint) + bytes(trader)
    assert cash - vm.get_balance(trader) == SOL + recipient.lamports
    assert market.balance(ops["traderBase"]) == output
    assert market.balance(ops["tokenAVault"]) == BASE - output
    assert market.balance(ops["tokenBVault"]) == quote + SOL
    pool, position = pk(ops["pool"]), pk(ops["position"])
    assert vm.get_account(pool).owner == vm.get_account(position).owner == DAMM
    state = market.build("decode", pool=market.encoded(pool), position=market.encoded(position))
    assert state["activation"] == at and state["activationType"] == 1
    assert state["periods"] == 10 and state["frequency"] == "9"
    assert state["cliff"] == "900000000" and state["reduction"] == "89000000"
    assert state["dynamic"] == 0 and state["mode"] == 2 and state["feeVersion"] == 1
    assert state["compoundingBps"] == 5000 and state["protocolPercent"] == 20
    assert int(state["amountA"]) == BASE - output
    assert int(state["amountB"]) == quote + NET + 360_000_000
    assert int(state["protocolB"]) == 180_000_000
    assert int(state["liquidity"]) == int(patches["liquidity"])
    assert int(state["locked"]) == int(state["permanent"]) == int(state["liquidity"]) - (100 << 64)
    assert state["unlocked"] == "0"
    print("PASS", mode, sol, shift, "stored activation", at, "bytes", packet, "CU",
          landed.compute_units_consumed(), "output", output, "fee", landed.fee(), "creator debit",
          creator_cash - vm.get_balance(admin), "trader ATA", recipient.lamports)


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            templates = {}
            exercise(sdk, templates, "fixed", -1, "PoolDisabled")
            exercise(sdk, templates, "fixed", 0)
            exercise(sdk, templates, "fixed", 1, "InvalidActivationPoint")
            for offset in (-1, 0, 1, 100):
                exercise(sdk, templates, "immediate", offset)
            for sol in (40, 400):
                exercise(sdk, templates, "immediate", 0, sol=sol)
        finally:
            sdk.stdin.close()
            status = sdk.wait(timeout=15)
            assert status == 0
