"""Eight synthetic escrow plans with real local transfers. No escrow or vesting program."""
from base64 import b64decode
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import PIPE, Popen, check_output

from solders.compute_budget import set_compute_unit_limit, set_compute_unit_price
from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.message import Message
from solders.system_program import transfer, TransferParams
from solders.token import ID as TOKEN
from solders.token.state import TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, SimulatedTransactionInfo

if not __debug__:
    raise RuntimeError("Run this audit with assertions enabled")

HERE = Path(__file__).resolve().parent
STUDIO = HERE.parents[1]
opening = run_path(str(STUDIO / "meteora/atomic-open/replay.py"))
Market, FrozenLookup, DAMM, BASE, NET, SOL, START, pk = (
    opening[k] for k in ("Market", "FrozenLookup", "DAMM", "BASE", "NET", "SOL", "START", "pk"))
lab = opening["lab"]
native = run_path(str(STUDIO / "meteora/eight/compare.py"))
Payments = run_path(str(STUDIO / "activation/payments.py"))["Payments"]
token = run_path(str(STUDIO / "vesting/distribution.py"))
ata, meta, account, send = (token[k] for k in ("ata", "meta", "account", "send"))
BRIDGE = ["node", "--no-addons", "bridge.mjs"]
# Presale, Cards, Stake and Earn in that order. Liquidity takes the other 400M.
SPLITS = (BASE, BASE // 4, BASE // 8, BASE // 8)


def plans():
    # Bind the gross funding and ordered withdrawals too. The same end balance
    # could conceal a changed deposit offset by an equally changed withdrawal.
    reference = native["cases"]()
    assert sha256(reference["inputs"].encode()).hexdigest() == native["INPUT"]
    books = json.loads(check_output(BRIDGE, cwd=HERE))["books"]
    assert len(books) == 8 and sum(len(b["buyers"]) for b in books) == 379
    funding = [[b["name"], r["wallet"], r["deposit"], r["withdraw"], str(int(r["eligible"]))]
               for b in books for r in b["buyers"]]
    assert funding == [line.split("\t") for line in reference["inputs"].splitlines()[1:]]
    return books


def units(market, owner):
    raw = market.vm.get_account(ata(market.mint, owner))
    assert raw.owner == TOKEN
    state = TokenAccount.from_bytes(raw.data)
    assert state.mint == market.mint and state.owner == owner and state.delegate is None
    return state.amount


def checked(mint, source, destination, amount):
    return Instruction(TOKEN, pack("<BQB", 12, amount, 9), [
        meta(ata(mint, source), True), meta(mint), meta(ata(mint, destination), True),
        meta(source, signer=True)])


def activate(market, ops, escrow, owners, quote, templates):
    """Extend the immediate atomic-open control with four same-mint transfers."""
    vm, admin, mint, trader = market.vm, market.admin, market.mint, market.buyers[0]
    send(vm, [account(admin, mint, owner) for owner in owners], admin, market.signers)
    assert all(units(market, owner) == 0 for owner in owners)
    initial, lock = ops["create"][-2:]
    swap = ops["buy"][-2]
    inputs = dict(init=initial["data"], lock=lock["data"], swap=swap["data"], start=START)
    if not templates:
        templates["source"] = inputs
        templates.update(json.loads(check_output(["node", "--no-addons", "packets.mjs"],
                         cwd=opening["HERE"], input=json.dumps(inputs).encode())))
    assert inputs == templates["source"] and quote in (40 * SOL, 120 * SOL, 400 * SOL)
    patches = templates[str(quote // SOL)]
    initial["data"], lock["data"] = patches["immediate"], patches["locked"]
    create = market.instructions(ops["create"])

    def wrap(amount):
        return transfer(TransferParams(from_pubkey=admin, to_pubkey=pk(market.accounts["creatorQuote"]),
                                       lamports=amount))

    assert create[2] == wrap(120 * SOL)
    create[2] = wrap(quote)
    prefix = [set_compute_unit_limit(600000), set_compute_unit_price(1),
              transfer(TransferParams(from_pubkey=escrow, to_pubkey=admin, lamports=quote)),
              *create, *(checked(mint, admin, owner, n) for owner, n in zip(owners, SPLITS, strict=True))]

    def order(limit):
        swap["data"] = patches[limit]
        return prefix + market.instructions(ops["buy"])

    exact, strict = order("exact"), order("strict")
    assert len(exact) == 19
    for i, name in [(7, "initialize_customizable_pool"), (8, "permanent_lock_position"), (17, "swap2")]:
        assert exact[i].program_id == DAMM and exact[i].data[:8] == sha256(("global:" + name).encode()).digest()[:8]
    assert {m.pubkey for ix in exact for m in ix.accounts if m.is_signer} == {
        admin, escrow, trader, pk(market.input["keys"][4])}
    lookup = FrozenLookup(market, exact)
    # Stricter by one token atom. The pool, lock, four distributions, SOL and
    # trader setup must all revert, leaving only the failed transaction fee.
    writable = {a.pubkey for ix in strict for a in ix.accounts if a.is_writable} - {admin}
    before = {key: vm.get_account(key) for key in writable}
    cash, held = vm.get_balance(admin), vm.get_balance(escrow)
    failure, size = lookup.submit(market, strict, "ExceededSlippage")
    assert "InstructionError((17," in str(failure.err())
    assert cash - vm.get_balance(admin) == failure.meta().fee()
    assert all(vm.get_account(k) == prior for k, prior in before.items())

    cash = vm.get_balance(trader)
    landed, packet = lookup.submit(market, exact)
    assert size == packet == 1040 and len(lookup.rows) == 20
    assert held - (vm.get_balance(escrow) or 0) == quote
    assert units(market, admin) == market.balance("creatorQuote") == 0
    assert tuple(units(market, k) for k in owners) == SPLITS
    output = BASE * NET // (quote + NET)
    assert units(market, trader) == output and vm.get_account(pk(ops["traderQuote"])) is None
    assert cash - vm.get_balance(trader) == SOL + vm.get_balance(ata(mint, trader))
    assert market.balance(ops["tokenAVault"]) == BASE - output
    assert market.balance(ops["tokenBVault"]) == quote + SOL
    pool, position = pk(ops["pool"]), pk(ops["position"])
    assert vm.get_account(pool).owner == vm.get_account(position).owner == DAMM
    state = market.build("decode", pool=market.encoded(pool), position=market.encoded(position))
    assert state["activation"] == vm.get_clock().unix_timestamp and state["activationType"] == 1
    assert state["periods"] == 10 and state["frequency"] == "9" and state["cliff"] == "900000000"
    assert state["mode"] == 2 and state["dynamic"] == 0 and state["compoundingBps"] == 5000
    assert state["reduction"] == "89000000" and state["protocolPercent"] == 20 and state["feeVersion"] == 1
    assert int(state["amountA"]) == BASE - output and int(state["amountB"]) == quote + NET + 360_000_000
    assert int(state["protocolB"]) == 180_000_000
    assert state["unlocked"] == "0" and int(state["liquidity"]) == int(patches["liquidity"])
    assert int(state["locked"]) == int(state["permanent"]) == int(state["liquidity"]) - (100 << 64)
    print("rollback + opening", quote // SOL, "SOL", packet, "bytes", landed.compute_units_consumed(),
          "CU", len(lookup.rows), "lookup entries", output, "trader units")
    return state["activation"]


class WalletAudit:
    """Verify landed wallet transfers only. Signatures are not wallet UI prompt counts."""
    def __init__(self, market, escrow, sale):
        self.admin, self.mint, self.escrow, self.sale = market.admin, market.mint, escrow, sale
        self.signatures, self.users = set(), Counter()
        self.counts = Counter(deposit=0, withdrawal=0, refund=0, delivery=0, buyerSignatures=0,
                              recipientSignatures=0, buyerFees=0, operatorFees=0, operatorAtaRent=0)

    def check(self, tx, kind, buyer, amount, create=False):
        tx.sanitize()
        tx.verify()
        msg = tx.message
        signers = msg.account_keys[:msg.header.num_required_signatures]
        sponsored = kind in ("refund", "delivery")
        if sponsored and buyer in signers:
            raise AssertionError("Operator-paid recipient requested as signer")
        payer = self.admin if sponsored else buyer
        if kind == "delivery":
            source = self.sale
            expected = [account(payer, self.mint, buyer)] if create else []
            expected.append(checked(self.mint, source, buyer, amount))
        else:
            assert kind in ("deposit", "withdrawal", "refund") and not create
            source, target = (buyer, self.escrow) if kind == "deposit" else (self.escrow, buyer)
            expected = [transfer(TransferParams(from_pubkey=source, to_pubkey=target, lamports=amount))]
        assert signers[0] == payer and set(signers) == {payer, source}
        # Reject additional instructions, changed amounts, permissions or recipients.
        assert msg == Message.new_with_blockhash(expected, payer, msg.recent_blockhash)
        return buyer in signers

    def observe(self, tx, signature, fee, kind, buyer, amount, rent=0):
        signed = self.check(tx, kind, buyer, amount, rent > 0)
        signature = str(signature)
        assert str(tx.signatures[0]) == signature and signature not in self.signatures and fee > 0
        self.signatures.add(signature)
        self.users[buyer] += signed
        self.counts[kind] += 1
        self.counts["buyerSignatures"] += signed
        self.counts["recipientSignatures"] += signed and kind in ("refund", "delivery")
        self.counts["buyerFees" if signed else "operatorFees"] += fee
        self.counts["operatorAtaRent"] += rent

    def reject_cosign(self, market, buyer, setup, payment, amount):
        # The ATA setup already names the recipient. Add a needless but valid
        # recipient signature without changing payer, amount or destination.
        keys = [meta(k.pubkey, k.is_writable, k.is_signer or k.pubkey == buyer) for k in setup.accounts]
        extra = Instruction(setup.program_id, setup.data, keys)
        tx = Transaction.new_signed_with_payer([extra, payment], self.admin,
            [market.signers[k] for k in (self.admin, self.sale, buyer)], market.vm.latest_blockhash())
        assert isinstance(market.vm.simulate_transaction(tx), SimulatedTransactionInfo)
        try:
            self.check(tx, "delivery", buyer, amount, True)
        except AssertionError as error:
            assert str(error) == "Operator-paid recipient requested as signer"
        else:
            raise AssertionError("Accepted unnecessary recipient signature")


def deliver(market, advance, start, sale, buyers, rows, audit):
    # The disposable owner authorizes both payments. Timing is checked by this
    # driver only. SPL Token cannot enforce the approved vesting schedule.
    vm, admin, mint = market.vm, market.admin, market.mint
    for day in (15, 30):
        advance(start + day * lab["DAY"])
        for buyer, row in zip(buyers, rows, strict=True):
            total = int(row["tokens"])
            assert 0 < total <= BASE // 40 and int(row["half"]) == total // 2
            prior, target = (0, total // 2) if day == 15 else (total // 2, total)
            setup = []
            if day == 15:
                assert vm.get_account(ata(mint, buyer)) is None
                setup.append(account(admin, mint, buyer))
            else:
                assert units(market, buyer) == prior
            previous = units(market, sale)
            payment = checked(mint, sale, buyer, target - prior)
            if not audit.counts["delivery"]:
                audit.reject_cosign(market, buyer, setup[0], payment, target - prior)
            cash, recipient = vm.get_balance(admin), vm.get_balance(buyer)
            tx, landed = send(vm, [*setup, payment], admin, market.signers)
            rent = vm.get_balance(ata(mint, buyer)) if setup else 0
            assert cash - vm.get_balance(admin) == landed.fee() + rent and vm.get_balance(buyer) == recipient
            audit.observe(tx, landed.signature(), landed.fee(), "delivery", buyer, target - prior, rent)
            repeat = vm.send_transaction(tx)
            assert isinstance(repeat, FailedTransactionMetadata) and "AlreadyProcessed" in str(repeat.err())
            assert units(market, buyer) == target and previous - units(market, sale) == target - prior
        assert units(market, sale) + sum(units(market, buyer) for buyer in buyers) == BASE
    assert units(market, sale) == 0


def exercise(codec, book, templates, totals):
    name, rows, accepted = book["name"], book["buyers"], int(book["accepted"])
    assert (book["open"], book["close"], book["at"]) == (START, lab["END"], lab["END"] + 1)
    assert 1 <= len(rows) <= 100
    market = Market(codec, [0])
    vm, admin, mint = market.vm, market.admin, market.mint
    issued = vm.get_account(mint)
    keys = [Keypair() for _ in range(5 + len(rows))]
    escrow, *others = [k.pubkey() for k in keys]
    owners, buyers = others[:4], others[4:]
    assert len(set(others + [escrow]).difference(market.signers)) == len(keys)
    market.signers.update({k.pubkey(): k for k in keys})
    payments = Payments(vm, market.signers)
    audit = WalletAudit(market, escrow, owners[0])

    def move(kind, source, destination, amount, payer):
        if amount == 0:
            return 0
        # Never count network fees as principal. Payments also checks both
        # account deltas and rejects a second submission of the signed packet.
        before = vm.get_balance(destination) or 0
        fee = payments.fees.get(destination, 0)
        prior_fees = payments.fees.get(payer, 0)
        payments.pay(source, destination, amount, payer)
        packet = b64decode(payments.observations[-1]["packet"], validate=True)
        tx = Transaction.from_bytes(packet)
        assert bytes(tx) == packet
        audit.observe(tx, payments.capture[-1][-1], payments.fees[payer] - prior_fees,
                      kind, source if kind == "deposit" else destination, amount)
        measured = vm.get_balance(destination) - before + payments.fees.get(destination, 0) - fee
        assert measured == amount
        return measured

    def advance(second):
        payments.at(vm.get_clock().slot + 1, second)

    advance(book["open"])
    balances = []
    for buyer, row in zip(buyers, rows, strict=True):
        vm.airdrop(buyer, 105 * SOL)
        balances.append(vm.get_balance(buyer))
        assert balances[-1] == 105 * SOL
        move("deposit", buyer, escrow, int(row["deposit"]), buyer)
    advance(book["close"] - 1)
    for buyer, row in zip(buyers, rows, strict=True):
        move("withdrawal", escrow, buyer, int(row["withdraw"]), buyer)
    advance(book["close"])
    ops = market.build("pool", activation=START)
    assert vm.get_account(pk(ops["pool"])) is None
    if accepted:
        advance(book["at"])
        start = activate(market, ops, escrow, owners, accepted, templates)
        assert start == book["at"]
    refunds = [move("refund", escrow, buyer, int(row["refund"]), admin)
               for buyer, row in zip(buyers, rows, strict=True)]
    assert not vm.get_balance(escrow)
    retained = [initial - vm.get_balance(buyer) - payments.fees[buyer]
                for initial, buyer in zip(balances, buyers, strict=True)]
    assert sum(retained) == accepted
    if accepted:
        deliver(market, advance, start, owners[0], buyers, rows, audit)
        assert tuple(units(market, k) for k in owners[1:]) == SPLITS[1:]
        paid = [units(market, buyer) for buyer in buyers]
    else:
        assert vm.get_account(pk(ops["pool"])) is None and units(market, admin) == 10**18
        assert all(vm.get_account(ata(mint, buyer)) is None for buyer in buyers)
        paid = [market.balance(str(ata(mint, buyer))) for buyer in buyers]
    assert vm.get_account(mint) == issued
    assert len({item[-1] for item in payments.capture}) == len(payments.capture)
    assert audit.users == {buyer: 1 + (int(row["withdraw"]) > 0)
                           for buyer, row in zip(buyers, rows, strict=True)}
    assert audit.counts["buyerFees"] == sum(payments.fees[k] for k in buyers)
    frequency = Counter(audit.users.values())
    audit.counts.update(signedOnce=frequency[1], signedTwice=frequency[2])
    totals.update(audit.counts)
    print("wallet audit", name, json.dumps(audit.counts))
    print(name, len(rows), "wallets", len(payments.capture), "SOL transfers",
          sum(refunds), "lamports refunded", sum(paid), "token units delivered")
    return ["\t".join([name, row["wallet"], str(net), str(refund), str(amount)])
            for row, net, refund, amount in zip(rows, retained, refunds, paid, strict=True)]


def main():
    books = plans()
    totals = Counter()
    data = ["case\twallet\taccepted_lamports\trefund_lamports\tconditional_token_units"]
    templates = {}
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            for book in books:
                data.extend(exercise(sdk, book, templates, totals))
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
    tsv = ("\n".join(data) + "\n").encode("ascii")
    report = json.loads(check_output([*BRIDGE, "check"], cwd=HERE, input=tsv))
    assert report["differences"] == 0 and report["walletRows"] == 379 and report["cases"] == 8
    assert report["executable"] is False and sha256(tsv).hexdigest() == native["EXPECTED"]
    assert [totals[k] for k in ("deposit", "withdrawal", "refund", "delivery",
                                "buyerSignatures", "recipientSignatures")] == [379, 2, 248, 442, 381, 0]
    assert [totals[k] for k in ("buyerFees", "operatorFees", "operatorAtaRent")] == [
        1_915_000, 6_900_000, 450_680_880]
    assert (totals["signedOnce"], totals["signedTwice"]) == (377, 2)
    print("wallet audit totals (fees and rent in lamports)", json.dumps(totals))
    print("PASS unnecessary recipient signatures rejected. Wallet transfer counts exclude VM preparation",
          "and opening. No wallet UI was tested. Disposable operators control payouts and co-sign exits.")
    print("PASS local transfers only", report, sha256(tsv).hexdigest())


if __name__ == "__main__":
    main()
