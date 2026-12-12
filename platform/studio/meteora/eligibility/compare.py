"""Pinned Core, Candy Machine and native Presale in one disposable VM per run."""
import json
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output

from solders.keypair import Keypair
from solders.transaction import Transaction
from solders.transaction_metadata import SimulatedTransactionInfo

HERE = Path(__file__).resolve().parent
CARDS = HERE.parents[1] / "cards" / "probes"
lab = run_path(str(HERE.parent / "replay" / "replay.py"))
Market, ROOT, SOL, DAY, ALLOCATION, pk = (
    lab[k] for k in ("Market", "ROOT", "SOL", "DAY", "ALLOCATION", "pk"))
OPEN = 1835535600
END = OPEN + 2 * DAY
MINTED = OPEN - 20 * DAY
GROSS = [SOL] * 40 + [SOL + 1]


def node(directory, script, inputs):
    return json.loads(check_output(["node", "--no-addons", script], cwd=directory,
                                   input=json.dumps(inputs).encode()))


def mint_card(market):
    vm = market.vm
    for address, digest in json.loads((CARDS / "pins.json").read_text()).items():
        binary = (CARDS / ".local" / f"{address}.so").read_bytes()
        assert sha256(binary).hexdigest() == digest and vm.get_account(pk(address)) is None
        vm.add_program(pk(address), binary)
    # Use the same public buyer and local signer for both programs.
    extras = [Keypair() for _ in range(15)]
    market.signers.update({k.pubkey(): k for k in extras})
    addresses = [key.pubkey() for key in extras]
    buyer = market.buyers[40]
    keys = [market.admin, *addresses[:3], buyer, *addresses[3:]]
    _, _, collection, destination, _, successor, asset = keys[:7]
    vm.airdrop(destination, SOL)
    vm.airdrop(successor, SOL)
    ops = node(CARDS, "packets.mjs", dict(keys=list(map(str, keys)), opensAt=MINTED,
               rent=vm.minimum_balance_for_rent_exemption(17790), minters=[]))
    for packet in [ops["setup"], ops["create"], *ops["load"]]:
        market.send("Core machine setup", packet)
    market.time(MINTED)
    market.send("Card mint", ops["mints"][0], buyer)
    assert vm.get_balance(destination) == SOL + 10000000
    return asset, collection, successor, ops["transfer"]


def exercise(codec, move):
    market = Market(codec, GROSS, setup_at=MINTED-1)
    vm = market.vm
    asset, collection, successor, transfer = mint_card(market)
    market.input.update(start=OPEN, end=END)
    sale = pk(market.accounts["address"])
    market.time(OPEN-10)
    market.send("native pro rata", market.build("initialize")["regular"])
    cuts = []

    def at(slot, time):
        market.time(time)
        clock = vm.get_clock()
        assert clock.slot < slot
        clock.slot = slot
        vm.set_clock(clock)

    def capture():
        account = vm.get_account(asset)
        assert not account.executable
        owner = market.buyers[40] if not move or not cuts else successor
        assert account.data[1:33] == bytes(owner)
        clock = vm.get_clock()
        cuts.append(dict(slot=clock.slot, at=clock.unix_timestamp,
                         data=market.encoded(asset), program=str(account.owner)))

    at(500000010, OPEN)
    capture()
    ops = market.build("buyers", state=market.encoded(sale))
    market.send("native permission", ops["operator"])
    participants = list(zip(market.buyers, ops["rows"], strict=True))
    for wallet, row in participants:
        market.send("admit", row["approve"], wallet)
        market.send("deposit", row["fund"], wallet)
    assert market.balance("quoteVault") == sum(GROSS)
    net = GROSS.copy()

    def withdraw(i, amount):
        buyer, row = participants[i]
        packet = market.build("withdraw", buyer=i, withdrawal=amount, before=sum(net), state=market.encoded(sale))
        market.send("pre-close withdrawal", packet, buyer)
        net[i] -= amount
        assert market.balance(row["quote"]) == amount and market.balance("quoteVault") == sum(net)

    at(500000011, OPEN+1)
    withdraw(39, SOL)
    at(500000012, OPEN+2)
    if move:
        market.send("Core transfer", transfer, market.buyers[40])
    capture()
    # Exercise the same 1 SOL top-up that Studio denies after the transfer.
    # Inspect the simulated vault delta, keeping the actual book unchanged.
    buyer = market.buyers[40]
    more = market.build("buyers", funds=[SOL] * 41, state=market.encoded(sale))["rows"][40]["fund"]
    tx = Transaction.new_signed_with_payer(market.instructions(more), buyer, [market.signers[buyer]],
                                          vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232
    vault = pk(market.accounts["quoteVault"])
    prior = vm.get_account(vault), vm.get_account(sale), vm.get_balance(buyer)
    preview = vm.simulate_transaction(tx)
    assert isinstance(preview, SimulatedTransactionInfo)
    quoted = dict(preview.post_accounts())[vault]
    assert int.from_bytes(quoted.data[64:72], "little") == sum(net) + SOL
    assert prior == (vm.get_account(vault), vm.get_account(sale), vm.get_balance(buyer))
    withdraw(40, 1)
    at(500000013, END)
    capture()
    assert sum(net) == market.balance("quoteVault") == 40 * SOL
    review = node(HERE, "studio.mjs", dict(wallets=list(map(str, market.buyers)), asset=str(asset),
                  collection=str(collection), successor=str(successor), mint=str(market.mint), cuts=cuts, net=net))
    assert review["transferred"] == move and review["qualified"] == (39 if move else 40)
    assert int(review["accepted"]) == (0 if move else 40 * SOL)
    assert int(review["refund"]) == (40 * SOL if move else 0)
    creator = market.build("creator", state=market.encoded(sale), funds=net)
    assert creator["close"] == END and int(creator["total"]) == sum(net)
    market.send("native collection", creator["withdraw"])
    assert market.balance("quoteVault") == 0 and market.balance("creatorQuote") == 40 * SOL
    market.time(END + 30 * DAY)
    for i, (wallet, row) in enumerate(participants):
        if net[i]:
            market.send("native claim", row["claim"], wallet)
        assert market.balance(row["base"]) == (ALLOCATION // 40 if net[i] else 0)
        assert market.balance(row["quote"]) == GROSS[i] - net[i]
    assert market.balance("baseVault") == 0
    assert market.balance(participants[40][1]["base"]) == 10_000_000 * 10**9
    print("PASS Core ownership comparison", review, "native top-up simulated, creator 40 SOL, buyer 10M, max bytes",
          market.max_bytes)


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            for moved in (False, True):
                exercise(sdk, moved)
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
