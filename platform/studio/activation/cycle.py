"""One local mint, one VM clock. No RPC client, real assets or durable signers."""
from base64 import b64encode
import json
import sys
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import Popen, PIPE

from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.pubkey import Pubkey
from solders.system_program import transfer, TransferParams
from solders.token import ID as TOKEN

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "meteora" / "replay" / "replay.py"))
vesting = run_path(str(HERE.parent / "vesting" / "distribution.py"))
Payments = run_path(str(HERE / "payments.py"))["Payments"]
activate = run_path(str(HERE / "pool.py"))["activate"]
Market, SOL, START, ALLOCATION = (lab[k] for k in ("Market", "SOL", "START", "ALLOCATION"))
send, account, ata, meta = (vesting[k] for k in ("send", "account", "ata", "meta"))


def request(pipe, row):
    pipe.stdin.write(json.dumps(row) + "\n")
    pipe.stdin.flush()
    line = pipe.stdout.readline()
    assert line, "Private review did not complete"
    return json.loads(line)


def instruction(source, destination, amount):
    return transfer(TransferParams(from_pubkey=source, to_pubkey=destination, lamports=amount))


def funding(source, destination, amount):
    ix = instruction(source, destination, amount)
    return (source, dict(program=str(ix.program_id), data=b64encode(ix.data).decode("ascii"),
                         keys=[dict(pubkey=str(k.pubkey), isSigner=k.is_signer,
                                    isWritable=k.is_writable) for k in ix.accounts]))


def separate_reserves(market, distribution, owners):
    # Three disposable test owners illustrate segregation, not safe custody.
    mint, admin = market.mint, market.admin
    reserves = {}
    for role, allocation in {"cards": 100_000_000, "stake": 50_000_000, "earn": 50_000_000}.items():
        owner = owners[role]
        amount = allocation * 10**9
        split = Instruction(TOKEN, pack("<BQB", 12, amount, 9), [
            meta(ata(mint, admin), True), meta(mint), meta(ata(mint, owner), True), meta(admin, False, True)])
        send(market.vm, [account(admin, mint, owner), split], admin, market.signers)
        assert distribution.amount(owner) == amount
        reserves[role] = owner, amount
    assert distribution.amount(admin) == 0
    return reserves


def exercise(codec, pipe, sale, failure=False, community=False):
    assert not community or (sale == "founding" and not failure)
    opens = START - 60 - (3 if sale == "founding" else 2) * 86400
    market = Market(codec, [0], setup_at=opens)
    admin, mint = market.admin, market.mint
    # Unconstrained synthetic signer. This is the explicit custody gap.
    treasury = Keypair()
    escrow = treasury.pubkey()
    keys = [Keypair() for _ in range(100)]
    reserve_keys = {name: Keypair() for name in ("cards", "stake", "earn")}
    owners = {name: key.pubkey() for name, key in reserve_keys.items()}
    market.signers.update({key.pubkey(): key for key in [treasury, *keys, *reserve_keys.values()]})
    roster = [str(key.pubkey()) for key in keys]
    deposits = Payments(market.vm, market.signers)
    deposits.at(500000010, opens)
    for i, key in enumerate(keys):
        owner = key.pubkey()
        market.vm.airdrop(owner, 105 * SOL)
        cost = (100 if i < 10 else 1) * SOL
        deposits.pay(owner, escrow, cost, owner)
    assert market.vm.get_balance(escrow) == 1090 * SOL
    deposits.at(500000011, START - 60)
    close = request(pipe, dict(mint=str(mint), creator=str(admin), escrow=str(escrow),
                               saleId=sale, roster=roster, deposits=deposits.observations, depositPin=deposits.pin(),
                               reserveOwners={k: str(v) for k, v in owners.items()}))
    assert close["closedAt"] == START - 60 and int(close["accepted"]) == 120 * SOL
    print("reviewed", sale, "100 deposits, 1090 SOL in custody")
    result = activate(lab, market, sale, funding(escrow, admin, int(close["accepted"])), failure)
    market.time(START)
    held = market.vm.get_balance(escrow)
    assert held == (1090 if failure else 970) * SOL
    if failure:
        assert result is None
        observation = dict(outcome="rolled-back", noPool=True, held=str(held))
    else:
        assert result["receipt"]["mint"] == str(mint)
        observation = dict(outcome="activated", **result)
    release = request(pipe, dict(closePin=close["closePin"], **observation))
    payouts = Payments(market.vm, market.signers)
    payouts.at(500000012, START)
    refunds = release["refunds"]
    # Check the private book against the original roster before VM payment.
    expected = [(100 if i < 10 else 1) * SOL for i in range(100)] if failure else [97 * SOL] * 10
    assert refunds == [dict(wallet=roster[i], amount=str(n)) for i, n in enumerate(expected)]
    for row in refunds:
        wallet = Pubkey.from_string(row["wallet"])
        payouts.pay(escrow, wallet, int(row["amount"]), admin)
    assert not market.vm.get_balance(escrow)
    claims = []
    if failure:
        assert release["plan"] is None and len(refunds) == 100
        assert market.balance("creatorBase") == 10**18
    else:
        assert len(refunds) == 10 and market.balance("creatorBase") == 600_000_000 * 10**9
        plan = release["plan"]
        assert plan["start"] == START and plan["end"] == START + 2592000
        d = vesting["Distribution"](market.vm, market.signers[admin], mint, keys, plan, 10**18)
        d.create_accounts()
        d.fund(ALLOCATION - 1, failure="InstructionErrorCustom(5)")
        d.fund(ALLOCATION)
        reserves = separate_reserves(market, d, owners)
        alice, bob = keys[0].pubkey(), keys[10].pubkey()
        d.attempt(alice, START, 1, "InstructionErrorCustom(6)")
        d.attempt(alice, START + 1, 1, "InstructionErrorCustom(12)", when=close["closedAt"])
        d.attempt(alice, START + 1, 1, "InvalidAccountData", destination=bob)
        d.attempt(alice, START + 1, 1)
        d.attempt(alice, START + 1296000, 0)
        assert d.snapshot(alice)[0] == 5_000_000 * 10**9
        for key in keys[:-1]:
            d.attempt(key.pubkey(), plan["end"], 0)
        d.attempt(alice, plan["end"], 1, "InstructionErrorCustom(6)")
        # Ordinary mode checks a year-late claim. The separate campaign needs
        # the complete checked vesting history before the first stake on day 31.
        late = keys[-1].pubkey()
        assert d.snapshot(late)[0] == 0
        final = plan["end"] + 1 if community else START + 365 * 86400
        d.attempt(late, final, 0)
        d.attempt(late, final, 1, "InstructionErrorCustom(6)")
        claims = d.claims
        assert d.amount(d.dist) == 0 and sum(map(d.amount, d.wallets)) == ALLOCATION
        assert all(d.amount(owner) == value for owner, value in reserves.values())
        remaining_pool = market.balance(result["receipt"]["tokenAVault"])
        purchased = d.amount(market.buyers[0])
        assert purchased == int(result["receipt"]["buyTokens"])
        assert remaining_pool + purchased + ALLOCATION + sum(v for _, v in reserves.values()) == 10**18
        print("100 claimants, packet", max(d.sizes), "CU", min(d.costs), max(d.costs),
              "reserve accounts 100M/50M/50M, issuer 0")
    verified = request(pipe, dict(releasePin=release["releasePin"], refunds=payouts.observations,
                                  refundPin=payouts.pin(), claims=claims))
    if failure:
        assert verified["refundReview"]["complete"] and verified["refundReview"]["outstanding"] == "0"
        assert int(verified["refundReview"]["paid"]) == held
        assert "distributionReview" not in verified
    else:
        report = verified["distributionReview"]
        assert report["complete"] and report["outcome"] == "launched"
        assert report["claimed"] == str(ALLOCATION) and int(report["returned"]) == held
        assert report["claims"] == verified["claims"] and report["refundPayments"] == verified["refunds"]
        assert not report["chainVerified"] and not report["custodyVerified"] and not report["executable"]
        assert "refundReview" not in verified
    assert int(verified["returned"]) == held and not verified["executable"] and not verified["custodyVerified"]
    assert int(verified["distributed"]) == (0 if failure else ALLOCATION)
    audit = verified["allocationCheck"]
    assert audit["wallets"] == 100 and audit["observations"] == verified["claims"] + verified["refunds"]
    assert audit["outcome"] == ("recovered" if failure else "launched") and not audit["executable"]
    reference = verified.pop("market", None)
    print("PASS local cycle", json.dumps(verified))
    if community:
        run = run_path(str(HERE / "community" / "replay.py"))["campaign"]
        run(market, vesting, d, reserves, verified["vestedPin"], release["releasePin"],
            reference, result["observation"]["activation"]["accounts"])


if sys.argv[1:] not in ([], ["--community"]):
    raise SystemExit("Expected no options or --community")
community = bool(sys.argv[1:])
cases = [("founding", False)] if community else [("regular", True), ("regular", False), ("founding", False)]
with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        for kind, abort in cases:
            with Popen(["node", "--no-addons", "bridge.mjs"], cwd=HERE, stdin=PIPE, stdout=PIPE,
                       text=True, encoding="utf-8") as review:
                try:
                    exercise(sdk, review, kind, abort, community)
                finally:
                    review.stdin.close()
                    assert review.wait(timeout=15) == 0
    finally:
        sdk.stdin.close()
