"""Synthetic signed Presale VM observations vs the eight pinned Studio cases."""
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
from itertools import groupby
import json
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output

HERE = Path(__file__).resolve().parent
# Reuse the registry-zero escrow decoder and its exact pinned Market harness.
control = run_path(str(HERE.parent / "boundary" / "compare.py"))
escrow = control["escrow"]
Market, ROOT, END, DAY, SOL, ALLOCATION, pk, NATIVE = (
    control["lab"][k] for k in ("Market", "ROOT", "END", "DAY", "SOL", "ALLOCATION", "pk", "NATIVE"))
PRESALE = pk("presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj")
# Pinned input and reference hashes from settlement/cases.test.mjs.
INPUT = "e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b"
EXPECTED = "630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e"
OBSERVED = "91223794ea1e1f3160727d6e308a67c3d305e76250869721b72bcef9a6be8413"


class Replay(Market):
    def __init__(self, codec, funds):
        self.counts = Counter()
        self.signatures = set()
        super().__init__(codec, funds)

    def send(self, label, *args, **kwargs):
        result = super().send(label, *args, **kwargs)
        signature = result.signature()
        assert signature not in self.signatures
        self.signatures.add(signature)
        self.counts[label] += 1
        return result


def cases(data=None):
    # In-memory equivalents of cases.mjs inputs, expected and check. No files
    # or addresses from the VM are required by the comparison.
    code = "import {examples,compare} from '../../settlement/cases.mjs';"
    request = "examples()" if data is None else "compare(process.stdin)"
    return json.loads(check_output(["node", "--no-addons", "--input-type=module", "-e",
                                    code + "console.log(JSON.stringify(await " + request + "));"],
                                   cwd=HERE, input=data or b""))


def buyer_balance(market, address, owner, mint):
    # A missing account contributes zero. Check both mint and owner whenever present.
    account = market.vm.get_account(pk(address))
    if account is not None:
        assert account.data[:64] == bytes(mint) + bytes(owner)
    return market.balance(address)


def exercise(codec, name, rows):
    labels = [row[1] for row in rows]
    assert labels == [f"w{i+1:03d}" for i in range(len(rows))]
    gross = [int(row[2]) for row in rows]
    withdrawals = [int(row[3]) for row in rows]
    # All buyers are initially admitted. Native escrow has no close-time Card input.
    assert [row[1] for row in rows if row[4] != "1"] == (["w040"] if name == "lostAccess" else [])
    market = Replay(codec, gross)
    actions = market.setup_sale()
    sale = pk(market.accounts["address"])
    assert market.vm.get_account(sale).owner == PRESALE
    people = list(zip(market.buyers, actions["rows"], strict=True))
    assert len(people) == len(rows) == len(set(market.buyers))

    def quote(i):
        buyer, action = people[i]
        return buyer_balance(market, action["quote"], buyer, pk(NATIVE))

    funded = []
    for i, (buyer, action) in enumerate(people):
        market.send("admit", action["approve"], buyer)
        before = market.balance("quoteVault")
        market.send("deposit", action["fund"], buyer)
        funded.append(market.balance("quoteVault") - before)
        assert funded[i] == gross[i] and quote(i) == 0
    market.time(END - 1)
    for i, amount in enumerate(withdrawals):
        if amount:
            before = market.balance("quoteVault")
            ix = market.build("withdraw", buyer=i, withdrawal=amount, before=before, state=market.encoded(sale))
            market.send("withdraw", ix, people[i][0])
            assert before - market.balance("quoteVault") == quote(i) == amount
            funded[i] -= quote(i)
    assert sum(funded) == market.balance("quoteVault") == sum(gross) - sum(withdrawals)
    for (buyer, _), net in zip(people, funded, strict=True):
        escrow(market, sale, buyer, net)

    market.time(END)
    # Ignore the codec's separate model fields. Only the VM decides which
    # asset goes to the creator and how much remains refundable.
    creator = market.build("creator", funds=funded, state=market.encoded(sale))
    assert creator["close"] == END and int(creator["total"]) == sum(funded)
    assert market.balance("creatorQuote") == 0
    before = market.balance("creatorBase")
    market.send("creator withdrawal", creator["withdraw"])
    proceeds = market.balance("creatorQuote")
    recovered = market.balance("creatorBase") - before
    due = market.balance("quoteVault")
    total = sum(funded)
    assert proceeds + due == total
    # Pin observed creator routing separately. The per-wallet export alone
    # cannot distinguish one retained lamport from one forwarded lamport.
    assert proceeds == (min(total, 400 * SOL) if total >= 40 * SOL else 0)
    assert recovered in (0, ALLOCATION) and market.balance("baseVault") == ALLOCATION - recovered
    assert bool(proceeds) == (recovered == 0)

    refunds = []
    for i, (buyer, action) in enumerate(people):
        prior = quote(i)
        assert prior == withdrawals[i]
        if due:
            market.send("refund", action["refund"], buyer)
        refunds.append(quote(i) - prior)
        assert 0 <= refunds[i] <= funded[i]

    market.time(END + 30 * DAY)
    observed = []
    for i, (buyer, action) in enumerate(people):
        assert market.balance(action["base"]) == 0
        if not recovered:
            market.send("vested claim", action["claim"], buyer)
        units = buyer_balance(market, action["base"], buyer, market.mint)
        assert quote(i) == refunds[i] + withdrawals[i]
        # The unrefunded amount includes quote still in the vault. It is not
        # necessarily the creator's realized share of this buyer's commitment.
        observed.append((funded[i] - refunds[i], refunds[i], units))

    quote_dust = market.balance("quoteVault")
    token_dust = market.balance("baseVault")
    assert sum(refunds) + quote_dust == due
    assert sum(a for a, _, _ in observed) == proceeds + quote_dust
    assert proceeds == market.balance("creatorQuote")
    paid = sum(t for _, _, t in observed)
    assert paid + token_dust + recovered == ALLOCATION
    assert market.balance("creatorBase") + paid + token_dust == 10**18
    summary = dict(creator=proceeds, refunds=sum(refunds), quoteDust=quote_dust, tokens=paid,
                   tokenDust=token_dust, recoveredTokens=recovered,
                   overCap=sum(t > ALLOCATION // 40 for _, _, t in observed),
                   transactions=len(market.signatures), maxBytes=market.max_bytes)
    return observed, summary, market.counts


def run():
    fixture = cases()
    assert sha256(fixture["inputs"].encode()).hexdigest() == INPUT
    assert sha256(fixture["expected"].encode()).hexdigest() == EXPECTED
    assert (fixture["cases"], fixture["walletRows"]) == (8, 379)
    header, *expected = fixture["expected"].splitlines()
    inputs = [line.split("\t") for line in fixture["inputs"].splitlines()[1:]]
    output, differences = [], 0
    counts = Counter()
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as codec:
        try:
            for name, group in groupby(inputs, key=lambda row: row[0]):
                rows = list(group)
                observed, summary, activity = exercise(codec, name, rows)
                counts.update(activity)
                changed = 0
                for row, amounts in zip(rows, observed, strict=True):
                    line = "\t".join([*row[:2], *map(str, amounts)])
                    changed += line != expected[len(output)]
                    output.append(line)
                differences += changed
                print(name, json.dumps(dict(rows=len(rows), differences=changed, **summary)), flush=True)
        finally:
            codec.stdin.close()
            exit_code = codec.wait(timeout=15)
            assert exit_code == 0
    data = ("\n".join([header, *output]) + "\n").encode("ascii")
    report = cases(data)
    assert (report["cases"], report["walletRows"], report["differences"]) == (8, 379, 300)
    assert differences == report["differences"]
    assert report["first"] == dict(scenario="mixed", wallet="w001", column="accepted_lamports")
    assert report["executable"] is False
    assert sha256(data).hexdigest() == OBSERVED
    assert counts == {"issue synthetic supply": 8, "48h prorata": 8, "allow operator": 8, "admit": 379,
                      "deposit": 379, "withdraw": 2, "creator withdrawal": 8, "refund": 260, "vested claim": 340}
    print("Signed VM transactions", sum(counts.values()), json.dumps(counts))
    print("PASS expected mismatch", json.dumps(report), "sha256", OBSERVED)
    return data


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Exclusively create a new synthetic results TSV")
    options = parser.parse_args()
    if options.output and options.output.exists():
        raise FileExistsError("Existing output preserved")
    result = run()
    if options.output:
        with options.output.open("xb") as destination:
            destination.write(result)
