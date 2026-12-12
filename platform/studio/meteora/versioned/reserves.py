"""Offline test: can a single v0 transaction fund all five reserves, and does that enforce start time?"""
import json
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import CalledProcessError, check_output, Popen, PIPE

from solders.compute_budget import set_compute_unit_limit, set_compute_unit_price
from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.system_program import transfer, TransferParams
from solders.token import ID as TOKEN
from solders.transaction import Transaction

HERE = Path(__file__).resolve().parent
STUDIO = HERE.parents[1]
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
vesting = run_path(str(STUDIO / "vesting" / "distribution.py"))
FrozenLookup = run_path(str(HERE / "lookup.py"))["FrozenLookup"]
endpoint_schedule = run_path(str(STUDIO / "activation" / "pool.py"))["endpoint_schedule"]
Market, SOL, START, AMOUNT = (lab[k] for k in ("Market", "SOL", "START", "ALLOCATION"))
Distribution, send, account, ata, meta = (vesting[k] for k in ("Distribution", "send", "account", "ata", "meta"))


def run(codec, delay, *, native_counterexample=False):
    market = Market(codec, [0])
    vm, admin, mint = market.vm, market.admin, market.mint
    # The previous full-cycle exercise checks actual deposits and refunds.
    # Here a separate test account supplies exactly the accepted synthetic SOL.
    escrow, seed = Keypair(), Keypair()
    market.signers.update({key.pubkey(): key for key in [escrow, seed]})
    vm.airdrop(escrow.pubkey(), 120 * SOL)
    keys = [Keypair() for _ in range(100)]
    recipients = [key.pubkey() for key in keys]
    plan = json.loads(check_output(["node", "--no-addons", "forecast.mjs"], cwd=HERE,
        input=json.dumps(dict(mint=str(mint), wallets=list(map(str, recipients)))).encode()))
    assert plan["start"] == START and plan["close"] == START - 60
    ops = endpoint_schedule(market.build("pool", activation=START + delay))
    # Compare against the actual initializer bytes before creating or signing
    # any all-reserve packet. The matching case remains a forecast only.
    try:
        verdict = json.loads(check_output(["node", "--no-addons", "clock.probe.mjs"],
            cwd=STUDIO / "activation", stderr=PIPE,
            input=json.dumps(dict(initializer=ops["create"][-2], plan=plan)).encode()))
    except CalledProcessError as error:
        if not delay or b"Vesting interval differs from trading activation" not in error.stderr:
            raise
        print("offline veto before signing, offset seconds", delay)
        if not native_counterexample:
            return
        # Deliberately bypass only in the original isolated negative control
        # to show what the native programs permit without this local check.
        assert delay == 60
    else:
        assert not delay and not native_counterexample
        assert verdict == dict(scheduledAt=START, activationObserved=False, executable=False)
    dist = Distribution(vm, market.signers[admin], mint, keys, plan, 10**18, seed_key=seed)
    alice = recipients[0]
    vm.airdrop(alice, SOL)
    send(vm, [account(admin, mint, alice)], admin, market.signers)
    ixs = [set_compute_unit_limit(600000), set_compute_unit_price(1),
           transfer(TransferParams(from_pubkey=escrow.pubkey(), to_pubkey=admin, lamports=120 * SOL)),
           *market.instructions(ops["create"])]
    reserves = []
    for n in [100_000_000, 50_000_000, 50_000_000]:
        owner = Keypair().pubkey()
        amount = n * 10**9
        send(vm, [account(admin, mint, owner)], admin, market.signers)
        ixs.append(Instruction(TOKEN, pack("<BQB", 12, amount, 9), [
            meta(ata(mint, admin), True), meta(mint), meta(ata(mint, owner), True), meta(admin, False, True)]))
        reserves.append((owner, amount))

    ready = [*ixs, dist.funding_instruction(AMOUNT)]
    short = [*ixs, dist.funding_instruction(AMOUNT - 1)]
    signers = {admin, *(m.pubkey for ix in ready for m in ix.accounts if m.is_signer)}
    assert len(signers) == 4
    legacy = Transaction.new_signed_with_payer(ready, admin, [market.signers[k] for k in signers], vm.latest_blockhash())
    assert len(bytes(legacy)) == 1630
    print("legacy bytes", len(bytes(legacy)), "delay", delay)
    lookup = FrozenLookup(market, ready)
    failed, _ = lookup.submit(market, short, "failed")
    assert "InstructionError((12, Tagged(InstructionErrorCustom(5)))" in str(failed.err()), failed.err()
    assert vm.get_balance(escrow.pubkey()) == 120 * SOL
    assert dist.amount(admin) == 10**18 and all(dist.amount(owner) == 0 for owner, _ in reserves)
    for address in [dist.dist, dist.vault, lab["pk"](market.input["keys"][4]),
                    lab["pk"](ops["create"][-2]["keys"][2]["pubkey"]), lab["pk"](market.accounts["creatorQuote"]),
                    *[lab["pk"](ops[name]) for name in ["position", "pool", "tokenAVault", "tokenBVault"]]]:
        assert vm.get_account(address) is None
    print("last instruction short one atom, no funds moved")
    landed, size = lookup.submit(market, ready)
    assert size == 1046 and len(lookup.rows) == 20
    assert not vm.get_balance(escrow.pubkey())
    assert dist.amount(admin) == 0 and dist.amount(dist.dist) == AMOUNT
    assert all(dist.amount(owner) == amount for owner, amount in reserves)
    assert market.balance("creatorQuote") == 0 and market.balance(ops["tokenBVault"]) == 120 * SOL
    assert market.balance(ops["tokenAVault"]) == AMOUNT and dist.snapshot(alice) == (0, 0)
    assert AMOUNT * 2 + sum(amount for _, amount in reserves) == 10**18
    state = market.build("decode", pool=market.encoded(lab["pk"](ops["pool"])),
                         position=market.encoded(lab["pk"](ops["position"])))
    assert int(state["locked"]) == int(state["permanent"]) == int(ops["liquidity"]) - (100 << 64)
    assert state["unlocked"] == "0" and state["activationType"] == 1 and state["activation"] == START + delay
    assert state["periods"] == 10 and state["frequency"] == "9"
    assert state["cliff"] == "900000000" and state["reduction"] == "89000000"
    assert state["dynamic"] == 0 and state["compoundingBps"] == 5000
    print("all reserves v0 bytes", size, "CU", landed.compute_units_consumed())
    dist.attempt(alice, START, 1, "InstructionErrorCustom(6)")
    if delay:
        dist.attempt(alice, START + 30, 0)
        paid = dist.snapshot(alice)[0]
        assert paid == 10**16 * 30 // 2592000
        market.send("pending pool", ops["buy"], market.buyers[0], "PoolDisabled")
        print("timing counterexample, early atoms", paid)
    market.time(state["activation"])
    market.send("open market", ops["buy"], market.buyers[0])
    assert vm.get_clock().unix_timestamp == state["activation"]
    if not delay:
        assert plan["start"] == vm.get_clock().unix_timestamp
        dist.attempt(alice, START + 1, 0)
        assert dist.snapshot(alice)[0] == 10**16 // 2592000
    print("PASS local reserve allocation, schedule offset", delay)


with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        run(sdk, 0)
        run(sdk, 1)
        run(sdk, 60, native_counterexample=True)
    finally:
        sdk.stdin.close()
