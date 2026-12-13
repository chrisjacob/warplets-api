"""Offline only. Reconstruct each Presale buyer exit after the operator disappears."""
from collections import Counter
from hashlib import sha256
from itertools import groupby
import json
from pathlib import Path
from runpy import run_path
from struct import unpack_from
from subprocess import PIPE, Popen

from solders.instruction import AccountMeta, Instruction
from solders.pubkey import Pubkey
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

HERE = Path(__file__).resolve().parent
native = run_path(str(HERE.parent / "eight/compare.py"))
Market, ROOT, END, DAY, SOL, ALLOCATION, pk, PRESALE, escrow, cases = (
    native[k] for k in ("Market", "ROOT", "END", "DAY", "SOL", "ALLOCATION", "pk", "PRESALE", "escrow", "cases"))
TOKEN = pk(native["control"]["lab"]["TOKEN"])
NATIVE = pk(native["NATIVE"])
ATA = pk("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
AUTHORITY = pk("4Xgt6XKZiowAGNdPWngVAwpYbSwAmbBnRBPtCFXhrypc")
MEMO = pk("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")
REFUND = "withdraw_remaining_quote"


def preview(vm, sale, terms, owner):
    """Read one position with public keys only. No instructions, proposed outcome or other bids."""
    assert vm.get_account(sale).owner == PRESALE and terms["address"] == str(sale)
    end, minimum, maximum, total = (int(terms[k]) for k in ("end", "minimum", "maximum", "total"))
    assert (end, minimum, maximum) == (END, 40 * SOL, 400 * SOL)
    if vm.get_clock().unix_timestamp < end:
        return "open", 0, 0, 0

    account = Pubkey.find_program_address([b"escrow", bytes(sale), bytes(owner), b"\0"], PRESALE)[0]
    entry = vm.get_account(account)
    if entry is None:
        return "absent", 0, 0, 0
    data = entry.data
    assert entry.owner == PRESALE and not entry.executable and len(data) == 200
    assert data[:8] == sha256(b"account:Escrow").digest()[:8]
    assert data[8:72] == bytes(sale) + bytes(owner)
    amount, _, settled, registry = unpack_from("<QQBB", data, 72)
    assert settled in (0, 1) and registry == 0 and unpack_from("<Q", data, 120)[0] == 0
    assert 0 <= amount <= total
    if settled:
        return "settled", 0, 0, 0
    if total < minimum:
        due = amount
    else:
        due = max(0, total - maximum) * amount // total

    destination = Pubkey.find_program_address([bytes(owner), bytes(TOKEN), bytes(NATIVE)], ATA)[0]
    existing = vm.get_account(destination)
    rent = vm.minimum_balance_for_rent_exemption(165)
    if existing is not None:
        assert existing.owner == TOKEN and not existing.executable and len(existing.data) == 165
        assert existing.data[:64] == bytes(NATIVE) + bytes(owner)
        assert existing.data[108:113] == bytes([1, 1, 0, 0, 0])
        assert existing.lamports == rent + unpack_from("<Q", existing.data, 64)[0]
        rent = 0
    # Hypothetical debit for this lab's one-signature transaction only.
    return ("positive" if due else "zero"), due, 5_000, rent


def buyer_instructions(sale, owner, mint, action, amount):
    # Presale 0.1.1 IDL. No operator address, approved roster, private server
    # or stored transaction required. Only the registry-zero legacy SPL case.
    assert action in ("withdraw", REFUND, "claim")
    assert amount > 0 if action == "withdraw" else amount == 0
    assert (mint == NATIVE) == (action != "claim")

    def pda(*seeds):
        return Pubkey.find_program_address(seeds, PRESALE)[0]

    destination = Pubkey.find_program_address([bytes(owner), bytes(TOKEN), bytes(mint)], ATA)[0]
    registry = pda(b"escrow", bytes(sale), bytes(owner), bytes(1))
    vault = pda(b"base_vault" if action == "claim" else b"quote_vault", bytes(sale))
    accounts = [sale, vault, mint, AUTHORITY, registry, destination, owner, TOKEN, MEMO,
                pda(b"__event_authority"), PRESALE]
    setup = [owner, destination, owner, mint, Pubkey.default(), TOKEN]
    create = Instruction(ATA, b"\x01", [AccountMeta(k, i == 0, i < 2) for i, k in enumerate(setup)])
    data = sha256(("global:" + action).encode()).digest()[:8]
    if action == "withdraw":
        data += amount.to_bytes(8, "little")
    data += bytes(4)  # Empty remaining-account slices, no transfer hooks.
    pay = Instruction(PRESALE, data, [AccountMeta(k, i == 6, i in (0, 1, 4, 5))
                                      for i, k in enumerate(accounts)])
    return [create, pay], vault, destination


def send(market, sale, signer, action, reference, counts, amount=0, error=None):
    # The only available signing capability is the buyer's disposable key.
    vm, owner = market.vm, signer.pubkey()
    mint = market.mint if action == "claim" else NATIVE
    ixs, vault, destination = buyer_instructions(sale, owner, mint, action, amount)
    assert ixs == market.instructions(reference), "Independent instructions differ from SDK"
    tx = Transaction.new_signed_with_payer(ixs, owner, [signer], vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232 and tx.message.account_keys[0] == owner
    assert tx.message.header.num_required_signatures == len(tx.signatures) == 1

    def snapshot():
        writable = {k.pubkey for ix in ixs for k in ix.accounts if k.is_writable}
        return {k: vm.get_account(k) for k in writable if k != owner}

    before = snapshot()
    cash = vm.get_balance(owner)
    prior, reserve = market.balance(str(destination)), market.balance(str(vault))
    result = vm.send_transaction(tx)
    vm.expire_blockhash()
    failed = isinstance(result, FailedTransactionMetadata)
    receipt = result.meta() if failed else result
    fee = receipt.fee()
    assert fee > 0 and tx.signatures[0] == receipt.signature()
    counts["fees"] += fee
    counts["attempts"] += 1
    if error is not None:
        assert failed and result.err().index == 1 and result.err().err.code == error, result
        assert snapshot() == before and cash - vm.get_balance(owner) == fee
        counts["error" + str(error)] += 1
        return None
    assert not failed, result
    account = vm.get_account(destination)
    assert account.owner == TOKEN and account.data[:64] == bytes(mint) + bytes(owner)
    assert not account.executable
    rent = 0 if before[destination] else vm.minimum_balance_for_rent_exemption(len(account.data))
    assert cash - vm.get_balance(owner) == fee + rent
    counts["ataRent"] += rent
    counts[action] += 1
    paid = market.balance(str(destination)) - prior
    assert paid >= 0 and reserve - market.balance(str(vault)) == paid
    if mint == NATIVE:
        assert account.lamports == vm.minimum_balance_for_rent_exemption(len(account.data)) + prior + paid
    if action == REFUND and not paid:
        counts["zeroRefund"] += 1
        counts["zeroRefundFees"] += fee
        counts["zeroRefundRent"] += rent
    return paid


def exercise(codec, rows, counts):
    gross = [int(row[2]) for row in rows]
    exits = [int(row[3]) for row in rows]
    market = Market(codec, gross)
    actions = market.setup_sale()
    sale = pk(market.accounts["address"])
    pool = pk(market.build("pool")["pool"])
    assert market.vm.get_account(sale).owner == PRESALE
    people = list(zip(market.buyers, actions["rows"], strict=True))
    for wallet, row in people:
        market.send("admit", row["approve"], wallet)
        market.send("deposit", row["fund"], wallet)
    assert market.balance("quoteVault") == sum(gross)
    assert all(market.vm.get_account(pk(row["quote"])) is None for _, row in people)
    # No further use of Market.send or any key outside the buyer set.
    buyers = [market.signers[wallet] for wallet, _ in people]
    market.signers.clear()
    assert market.admin not in market.buyers and not market.signers
    creator = market.vm.get_account(market.admin)
    inventory = market.balance("creatorBase")
    assert inventory == 10**18 - ALLOCATION

    def submit(i, action, reference, **options):
        return send(market, sale, buyers[i], action, reference, counts, **options)

    market.time(END - 1)
    submit(0, REFUND, actions["rows"][0]["refund"], error=6014)
    for i, amount in enumerate(exits):
        if amount:
            sdk = market.build("withdraw", buyer=i, withdrawal=amount, before=market.balance("quoteVault"),
                               state=market.encoded(sale))
            assert submit(i, "withdraw", sdk, amount=amount) == amount
    net = [g - w for g, w in zip(gross, exits, strict=True)]
    total = sum(net)
    assert market.balance("quoteVault") == total
    for i, (buyer, _) in enumerate(people):
        escrow(market, sale, buyer, net[i])

    terms = market.build("readRefundTerms", state=market.encoded(sale))
    assert int(terms["total"]) == total
    assert preview(market.vm, sale, terms, people[0][0]) == ("open", 0, 0, 0)
    market.time(END)
    assert preview(market.vm, sale, terms, market.admin) == ("absent", 0, 0, 0)
    submit(0, "withdraw", actions["withdraw"], amount=SOL // 100, error=6013)
    failed = total < 40 * SOL
    refunds, tokens = [], []
    # Most buyers act at the exact deadline. One waits 365 days, well
    # past any proposed grace period, with no pool and no creator withdrawal.
    for i, (buyer, row) in enumerate(people):
        if i == len(people) - 1:
            market.time(END + 365 * DAY)
            if exits[i]:
                assert market.balance(row["quote"]) == exits[i]
            terms = market.build("readRefundTerms", state=market.encoded(sale))
        # Observe the quote before building or signing the diagnostic transaction.
        status, estimate, fee, rent = preview(market.vm, sale, terms, buyer)
        previous_fees, previous_rent = counts["fees"], counts["ataRent"]
        paid = submit(i, REFUND, row["refund"])
        assert status == ("positive" if paid else "zero") and estimate == paid
        assert counts["fees"] - previous_fees == fee
        assert counts["ataRent"] - previous_rent == rent
        assert preview(market.vm, sale, terms, buyer) == ("settled", 0, 0, 0)
        expected = net[i] if failed else max(0, total - 400 * SOL) * net[i] // total
        assert paid == expected and market.balance(row["quote"]) == paid + exits[i]
        refunds.append(paid)
        escrow(market, sale, buyer, net[i], 0)
    submit(0, REFUND, actions["rows"][0]["refund"], error=6022)
    submit(0, "withdraw", actions["withdraw"], amount=SOL // 100, error=6013)
    for i, (buyer, row) in enumerate(people):
        units = 0 if failed else submit(i, "claim", row["claim"])
        assert market.balance(row["base"]) == units
        escrow(market, sale, buyer, net[i], units)
        tokens.append(units)
    held = market.balance("quoteVault")
    assert held + sum(refunds) == total and market.balance("baseVault") + sum(tokens) == ALLOCATION
    assert market.vm.get_account(market.admin) == creator and market.balance("creatorBase") == inventory
    assert market.vm.get_account(pool) is None and market.balance("creatorQuote") == 0
    print(rows[0][0], "net", total, "wSOL refunds", sum(refunds), "quote retained", held,
          "token units claimed without pool", sum(tokens), flush=True)
    return ["\t".join([*row[:2], str(n - refund), str(refund), str(units)])
            for row, n, refund, units in zip(rows, net, refunds, tokens, strict=True)]


def main():
    fixture = cases()
    assert sha256(fixture["inputs"].encode()).hexdigest() == native["INPUT"]
    assert sha256(fixture["expected"].encode()).hexdigest() == native["EXPECTED"]
    rows = [line.split("\t") for line in fixture["inputs"].splitlines()[1:]]
    output = [fixture["expected"].splitlines()[0]]
    counts = Counter()
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as codec:
        try:
            for _, group in groupby(rows, key=lambda r: r[0]):
                output.extend(exercise(codec, list(group), counts))
        finally:
            codec.stdin.close()
            assert codec.wait(timeout=15) == 0
    data = ("\n".join(output) + "\n").encode("ascii")
    # Pin the same amounts seen in the earlier creator-first experiment.
    assert sha256(data).hexdigest() == native["OBSERVED"]
    report = cases(data)
    assert (report["cases"], report["walletRows"], report["differences"]) == (8, 379, 300)
    assert counts == {
        "attempts": 753, "withdraw": 2, REFUND: 379, "zeroRefund": 119, "claim": 340,
        "error6014": 8, "error6013": 16, "error6022": 8,
        "fees": 3_765_000, "ataRent": 1_466_242_320, "zeroRefundFees": 595_000,
        "zeroRefundRent": 242_674_320,
    }
    zero = Counter()
    for expected_row, actual_row in zip(fixture["expected"].splitlines()[1:], output[1:], strict=True):
        name, label, _, target, _ = expected_row.split("\t")
        book, subject, _, paid, _ = actual_row.split("\t")
        assert (name, label) == (book, subject)
        if int(paid) == 0:
            zero["unpaid" if int(target) else "noRefundNeeded"] += 1
            zero["missingLamports"] += int(target)
    assert zero == {"unpaid": 79, "missingLamports": 118 * SOL, "noRefundNeeded": 40}
    print("Read-only native preview matched 379 amounts and costs. Zero quotes", dict(zero))
    print("Buyer-only attempts, costs in lamports", json.dumps(counts))
    print("PASS matching native outcomes with no creator withdrawal or pool.", report)


if __name__ == "__main__":
    main()
