"""Local all-reserve funding, Merkle vesting and public-style opening in one v0 packet."""
import json
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import PIPE, Popen, check_output

from solders.address_lookup_table_account import AddressLookupTableAccount
from solders.compute_budget import set_compute_unit_limit, set_compute_unit_price
from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.message import MessageV0
from solders.system_program import transfer, TransferParams
from solders.token import ID as TOKEN
from solders.transaction import Transaction, VersionedTransaction

METEORA = Path(__file__).resolve().parents[1]
STUDIO = METEORA.parent
lab = run_path(str(METEORA / "replay" / "replay.py"))
lookup = run_path(str(METEORA / "versioned" / "lookup.py"))
vesting = run_path(str(STUDIO / "vesting" / "distribution.py"))
Market, pk, SOL, START, AMOUNT = (lab[k] for k in ("Market", "pk", "SOL", "START", "ALLOCATION"))
Distribution, account, ata, meta, send = (vesting[k] for k in ("Distribution", "account", "ata", "meta", "send"))
QUOTE = 120 * SOL
OUT = AMOUNT * (SOL // 10) // (QUOTE + SOL // 10)
DAMM = pk("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG")


def build(folder, name, **data):
    return json.loads(check_output(["node", "--no-addons", name], cwd=folder,
                                   input=json.dumps(data).encode()))


def measure(market, ixs):
    admin, recent = market.admin, market.vm.latest_blockhash()
    keys = lookup["addresses"](ixs, admin)
    table = AddressLookupTableAccount(Keypair().pubkey(), keys)
    msg = MessageV0.try_compile(admin, ixs, [table], recent)
    required = msg.account_keys[:msg.header.num_required_signatures]
    assert len(required) == 5
    signers = [market.signers[key] for key in required]
    legacy = Transaction.new_signed_with_payer(ixs, admin, signers, recent)
    tx = VersionedTransaction(msg, signers)
    assert all(tx.verify_with_results())
    print("opening sizes", len(bytes(legacy)), len(bytes(tx)), "keys", len(keys), "ix", len(ixs))
    return len(bytes(legacy)), len(bytes(tx))


def run(sdk, late):
    market = Market(sdk, [0])
    vm, admin, mint, trader = market.vm, market.admin, market.mint, market.buyers[0]
    # Keep the final swap's named error after the preceding 16 instructions.
    vm.with_log_bytes_limit(65536)
    source, seed = Keypair(), Keypair()
    market.signers.update({k.pubkey(): k for k in [source, seed]})
    vm.airdrop(source.pubkey(), QUOTE)
    buyers = [Keypair() for _ in range(100)]
    plan = build(METEORA / "versioned", "forecast.mjs", mint=str(mint),
                 wallets=[str(key.pubkey()) for key in buyers])
    assert plan["start"] == START and plan["close"] == START - 60
    ops = market.build("pool", activation=START)
    init, lock = ops["create"][-2:]
    swap = ops["buy"][-2]
    data = build(METEORA / "atomic-open", "packets.mjs", init=init["data"],
                 lock=lock["data"], swap=swap["data"], start=START)["120"]
    init["data"] = data["fixed"]
    assert data["locked"] == lock["data"] and data["liquidity"] == ops["liquidity"]
    verdict = build(STUDIO / "activation", "clock.probe.mjs", initializer=init, plan=plan)
    assert verdict == dict(scheduledAt=START, activationObserved=False, executable=False)
    dist = Distribution(vm, market.signers[admin], mint, buyers, plan, 10**18, seed_key=seed)
    alice = buyers[0].pubkey()
    vm.airdrop(alice, SOL)
    reserves = [(Keypair().pubkey(), n * SOL) for n in (100_000_000, 50_000_000, 50_000_000)]
    send(vm, [account(admin, mint, address) for address in [alice, *(key for key, _ in reserves)]],
         admin, market.signers)
    prefix = [set_compute_unit_limit(600000), set_compute_unit_price(1),
              transfer(TransferParams(from_pubkey=source.pubkey(), to_pubkey=admin, lamports=QUOTE)),
              *market.instructions(ops["create"])]
    for owner, amount in reserves:
        prefix.append(Instruction(TOKEN, pack("<BQB", 12, amount, 9), [
            meta(ata(mint, admin), True), meta(mint), meta(ata(mint, owner), True), meta(admin, False, True)]))

    def packet(limit="exact", deposit=AMOUNT):
        swap["data"] = data[limit]
        return [*prefix, dist.funding_instruction(deposit), *market.instructions(ops["buy"])]

    assert measure(market, packet()) == (1881, 1235)
    # The mint setup already created the creator's base ATA. Require the
    # exact idempotent instruction and a funded, verified source account.
    assert prefix[3] == account(admin, mint, admin), prefix[3]
    assert dist.initial == dist.amount(admin) == 10**18
    del prefix[3]
    ready = packet()
    legacy, size = measure(market, ready)
    assert (legacy, size) == (1871, 1225) and len(ready) == 18
    assert ready[6].program_id == ready[7].program_id == ready[16].program_id == DAMM
    assert ready[11].program_id == vesting["PROGRAM"]
    required = {a.pubkey for ix in ready for a in ix.accounts if a.is_signer}
    assert required == {admin, source.pubkey(), seed.pubkey(), pk(market.input["keys"][4]), trader}
    assert {a.pubkey for ix in ready[12:] for a in ix.accounts if a.is_signer} == {trader}
    table = lookup["FrozenLookup"](market, ready)
    assert len(table.rows) == 22
    writable = {a.pubkey for ix in ready for a in ix.accounts if a.is_writable} - {admin}
    pool, position = pk(ops["pool"]), pk(ops["position"])

    def unfunded():
        assert vm.get_balance(source.pubkey()) == QUOTE and dist.amount(admin) == 10**18
        assert all(dist.amount(owner) == 0 for owner, _ in reserves)
        assert all(vm.get_account(key) is None for key in [pool, position, dist.dist, dist.vault,
                   *[pk(ops[name]) for name in ["tokenAVault", "tokenBVault", "traderBase", "traderQuote"]]])

    def rollback(ixs, reason, index):
        unfunded()
        prior = {key: vm.get_account(key) for key in writable}
        cash = vm.get_balance(admin)
        result, actual = table.submit(market, ixs, reason)
        assert actual == size and f"InstructionError(({index}," in str(result.err()), result.err()
        code = {"failed": 5, "InvalidActivationPoint": 6011, "PoolDisabled": 6003, "ExceededSlippage": 6002}
        assert f"InstructionErrorCustom({code[reason]})" in str(result.err())
        assert cash - vm.get_balance(admin) == result.meta().fee()
        assert all(vm.get_account(key) == value for key, value in prior.items())
        unfunded()
        print("rollback", vm.get_clock().unix_timestamp - START, index, reason, code[reason],
              "fee", result.meta().fee(), "CU", result.meta().compute_units_consumed())

    if late:
        market.time(START + 1)
        rollback(ready, "InvalidActivationPoint", 6)
        return
    market.time(START - 1)
    rollback(ready, "PoolDisabled", 16)
    market.time(START)
    rollback(packet(deposit=AMOUNT - 1), "failed", 11)
    rollback(packet("strict"), "ExceededSlippage", 16)
    cash, creator = vm.get_balance(trader), vm.get_balance(admin)
    landed, actual = table.submit(market, ready)
    assert actual == size and vm.get_clock().unix_timestamp == plan["start"]
    assert not vm.get_balance(source.pubkey()) and dist.amount(admin) == 0
    assert market.balance("creatorQuote") == 0 and vm.get_account(pk(ops["traderQuote"])) is None
    assert cash - vm.get_balance(trader) == SOL + vm.get_account(ata(mint, trader)).lamports
    assert dist.amount(trader) == OUT and dist.snapshot(alice) == (0, 0)
    assert all(dist.amount(owner) == amount for owner, amount in reserves)
    assert market.balance(ops["tokenAVault"]) == AMOUNT - OUT and dist.amount(dist.dist) == AMOUNT
    assert market.balance(ops["tokenBVault"]) == QUOTE + SOL
    assert (dist.amount(trader) + dist.amount(dist.dist) + market.balance(ops["tokenAVault"]) +
            sum(dist.amount(owner) for owner, _ in reserves)) == 10**18
    assert vm.get_account(pool).owner == vm.get_account(position).owner == DAMM
    state = market.build("decode", pool=market.encoded(pool), position=market.encoded(position))
    assert state["activationType"] == 1 and state["activation"] == plan["start"]
    assert state["periods"] == 10 and state["frequency"] == "9" and state["dynamic"] == 0
    assert state["cliff"] == "900000000" and state["reduction"] == "89000000"
    assert state["compoundingBps"] == 5000 and state["protocolPercent"] == 20
    assert state["mode"] == 2 and state["feeVersion"] == 1
    assert int(state["amountA"]) == AMOUNT - OUT and int(state["amountB"]) == QUOTE + 460_000_000
    assert int(state["protocolB"]) == 180_000_000 and state["unlocked"] == "0"
    assert int(state["liquidity"]) == int(ops["liquidity"])
    assert int(state["locked"]) == int(state["permanent"]) == int(state["liquidity"]) - (100 << 64)
    print("open", actual, "CU", landed.compute_units_consumed(), "fee", landed.fee(),
          "creator debit", creator - vm.get_balance(admin), "trader out", OUT)
    dist.attempt(alice, START, 1, "InstructionErrorCustom(6)")
    dist.attempt(alice, START + 1, 0)
    paid = 10**16 // (30 * 86400)
    assert dist.snapshot(alice) == (paid, paid)
    print("PASS first claim at +1", paid)


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            run(sdk, True)
            run(sdk, False)
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
