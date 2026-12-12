"""Synthetic signed Core and Rewards batch drill. No RPC or external keys."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import check_output, run
import sys

from solders.compute_budget import set_compute_unit_limit, set_compute_unit_price
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import CreateAccountParams, create_account
from solders.token.state import Mint, TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

here = Path(__file__).resolve().parent
studio = here.parents[2]
lab = run_path(str(studio / "vesting" / "distribution.py"))
send, account, ata, pda, meta = (lab[k] for k in ("send", "account", "ata", "pda", "meta"))
REWARDS, TOKEN, SYSTEM, ASSOCIATED = (lab[k] for k in ("PROGRAM", "TOKEN", "SYSTEM", "ASSOCIATED"))
key = Pubkey.from_string
CORE = key("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
vm = LiteSVM()
lab["pin_programs"](vm)
probe = studio / "cards" / "probes"
image = (probe / ".local" / f"{CORE}.so").read_bytes()
assert sha256(image).hexdigest() == json.loads((probe / "pins.json").read_text())[str(CORE)]
vm.add_program(CORE, image)
flags = set(sys.argv[1:])
assert flags <= {"--full", "--versioned"} and len(flags) == len(sys.argv) - 1
n = 1000 if "--full" in flags else 3
versioned = "--versioned" in flags
table = None
signers = {}


def fresh():
    pair = Keypair()
    signers[pair.pubkey()] = pair
    return pair.pubkey()


admin, collection, mint, buyer = [fresh() for _ in range(4)]
assets = [fresh() for _ in range(n)]
owners = [fresh() for _ in range((n + 9) // 10)]
seller = owners[0]
node = ["node", "--no-addons", "fixture.mjs"]
payload = dict(assets=list(map(str, assets)), owners=list(map(str, owners)), buyer=str(buyer),
               startSlot=vm.get_clock().slot + 1,
               authority=str(admin), mint=str(mint), collection=str(collection), seeds=[str(fresh()), str(fresh())])
ops = json.loads(check_output(node, cwd=here, input=json.dumps(payload).encode()))
cards = dict(zip(assets, ops["cards"], strict=True))
one, two = ops["cuts"]
supply = sum(int(c["total"]) for c in [one, two])
if n == 1000:
    assert supply == 689_114_278_089
rent = vm.minimum_balance_for_rent_exemption
vm.airdrop(admin, 100_000_000_000)
for wallet in [*owners, buyer]:
    vm.airdrop(wallet, 1_000_000_000)
events = [meta(pda(b"event_authority")[0]), meta(REWARDS)]
observations = []
stats = {}
claim_accounts = set()
recipient_accounts = set()
order = 0


def phase(slot, at):
    global order
    vm.warp_to_slot(slot)
    clock = vm.get_clock()
    assert clock.slot == slot
    clock.unix_timestamp = at
    vm.set_clock(clock)
    # Local metadata occupies position zero before the first signed operation.
    order = 1


def signed(label, instructions, payer=admin, failure=None):
    global order
    prior = vm.get_balance(payer)
    if label == "payout" and versioned:
        tx, result = table.send(instructions, payer, signers, failure)
    else:
        tx, result = send(vm, instructions, payer, signers, failure)
    assert tx.message.account_keys[0] == payer
    if not failure:
        stats.setdefault(label, []).append((len(bytes(tx)), result.compute_units_consumed(),
                                            prior - vm.get_balance(payer)))
    clock = vm.get_clock()
    position = dict(at=clock.unix_timestamp, slot=clock.slot, order=order)
    order += 1
    return tx, result, position


def sdk(ix):
    assert key(ix["programId"]) == CORE
    return Instruction(CORE, b64decode(ix["data"]), [
        AccountMeta(key(m["pubkey"]), m["isSigner"], m["isWritable"]) for m in ix["keys"]])


def data(address, program):
    raw = vm.get_account(address)
    assert raw.owner == program and not raw.executable
    return raw.data


def holder(asset):
    raw = data(asset, CORE)
    level = str(cards[asset]["level"]).encode()
    assert raw[0] == 1 and raw[33:66] == bytes([2]) + bytes(collection)
    assert b"Level" + pack("<I", len(level)) + level in raw
    return Pubkey.from_bytes(raw[1:33])


def amount(wallet):
    state = TokenAccount.from_bytes(data(ata(mint, wallet), TOKEN))
    assert state.owner == wallet and state.mint == mint and state.delegate is None
    assert state.delegated_amount == 0 and state.close_authority is None
    return state.amount


def new_token_account(payer, address, space):
    return create_account(CreateAccountParams(from_pubkey=payer, to_pubkey=address, owner=TOKEN,
                                              space=space, lamports=rent(space)))


def distribution(cut):
    state = Mint.from_bytes(data(mint, TOKEN))
    assert state.is_initialized and state.supply == supply and state.decimals == 9
    assert state.mint_authority is None and state.freeze_authority is None
    dist, bump = pda(b"merkle_distribution", mint, admin, key(cut["seed"]))
    raw = data(dist, REWARDS)
    assert len(raw) == 162 and raw[:10] == bytes([2, 1, bump, 0]) + bytes(6)
    assert raw[10:106] == bytes(admin) + bytes(mint) + bytes(key(cut["seed"]))
    assert raw[106:138].hex() == cut["root"] and raw[154:] == pack("<q", lab["CLAWBACK"])
    total, paid = (int.from_bytes(raw[i:i + 8], "little") for i in (138, 146))
    balance = amount(dist)
    assert total == int(cut["total"]) == balance + paid
    return dict(distribution=str(dist), vault=str(ata(mint, dist)), seed=cut["seed"],
                mint=str(mint), authority=str(admin), root=raw[106:138].hex(),
                total=str(total), claimed=str(paid), balance=str(balance))


def fund(cut):
    phase(cut["slot"], cut["at"])
    seed, total = key(cut["seed"]), int(cut["total"])
    dist, bump = pda(b"merkle_distribution", mint, admin, seed)
    vault, prior = ata(mint, dist), amount(admin)
    assert vm.get_account(dist) is None and vm.get_account(vault) is None
    assert str(dist) == cut["distribution"] and str(vault) == cut["vault"]
    payload = pack("<BBBQ", 5, bump, 0, total) + bytes.fromhex(cut["root"]) + pack("<Qq", total, lab["CLAWBACK"])
    _, _, position = signed("fund", [Instruction(REWARDS, payload, [
        meta(admin, True, True), meta(admin, False, True), meta(seed, False, True), meta(dist, True),
        meta(mint), meta(vault, True), meta(ata(mint, admin), True), meta(SYSTEM), meta(TOKEN),
        meta(ASSOCIATED), *events])])
    assert amount(admin) == prior - total and amount(dist) == total
    assert vm.get_balance(dist) == rent(162) and vm.get_balance(vault) == rent(165)
    observations.append(dict(kind="fund", **position, **distribution(cut)))
    leaves = {key(leaf["assetId"]): leaf for leaf in cut["leaves"]}
    assert len(leaves) == len(cut["leaves"]) == n
    assert all(len(leaf["siblings"]) == (n - 1).bit_length() for leaf in leaves.values())
    assert sum(int(leaf["amount"]) for leaf in leaves.values()) == total
    cut["leaves"] = leaves
    print("Funded", n, "leaves, depth", (n - 1).bit_length(), "units", total)


def snapshot(cut, claim, bump, payer):
    state = distribution(cut)
    claimed = 0
    if vm.get_account(claim) is not None:
        raw = data(claim, REWARDS)
        assert len(raw) == 18 and raw[:10] == bytes([3, 1, bump]) + bytes(7)
        claimed = int.from_bytes(raw[10:], "little")
        assert claimed > 0
    if vm.get_account(ata(mint, payer)) is None:
        assert versioned and payer not in recipient_accounts
        liquid = 0
    else:
        liquid = amount(payer)
    return dict(claim=str(claimed), distributionPaid=state["claimed"], vault=state["balance"], wallet=str(liquid))


def payout(cut, asset, payer, requested, reject=None, path=None):
    temp = fresh()
    dist, vault = key(cut["distribution"]), key(cut["vault"])
    leaf = cut["leaves"][asset]
    claimant = Pubkey.find_program_address([b"mpl-core-execute", bytes(asset)], CORE)[0]
    assert str(claimant) == leaf["claimant"]
    claim, bump = pda(b"merkle_claim", dist, claimant)
    marker = pda(b"revocation", dist, claimant)[0]
    rewards, token = map(sdk, ops["buyerWrappers"] if payer == buyer else cards[asset]["wrappers"])

    def execute(wrapper, program, payload, accounts):
        # The SDK encodes executeV1 as a discriminator and a u32-sized CPI.
        assert wrapper.data == pack("<BI", 31, 0)
        assert [a.pubkey for a in wrapper.accounts] == [asset, collection, claimant, payer, CORE, SYSTEM, program]
        assert not any(a.is_signer for a in accounts if a.pubkey == claimant)
        return Instruction(CORE, wrapper.data[:1] + pack("<I", len(payload)) + payload, wrapper.accounts + accounts)

    siblings = leaf["siblings"] if path is None else path
    payload = pack("<BBQQBI", 6, bump, int(leaf["amount"]), requested, 0, len(siblings))
    ixs = [new_token_account(payer, temp, 165),
           Instruction(TOKEN, bytes([18]) + bytes(claimant), [meta(temp, True), meta(mint)]),
           execute(rewards, REWARDS, payload + bytes.fromhex("".join(siblings)), [
               meta(payer, True, True), meta(claimant), meta(dist, True), meta(claim, True), meta(marker),
               meta(mint), meta(vault, True), meta(temp, True), meta(SYSTEM), meta(TOKEN), *events]),
           execute(token, TOKEN, pack("<BQB", 12, requested, 9), [
               meta(temp, True), meta(mint), meta(ata(mint, payer), True), meta(claimant)]),
           execute(token, TOKEN, bytes([9]), [meta(temp, True), meta(payer, True), meta(claimant)])]
    owner = holder(asset)
    missing = vm.get_account(ata(mint, payer)) is None
    if versioned:
        assert missing == (payer not in recipient_accounts)
        ixs = [set_compute_unit_limit(600_000), set_compute_unit_price(1), account(payer, mint, payer), *ixs]
    before = snapshot(cut, claim, bump, payer)
    prior = vm.get_balance(asset)
    card, group = data(asset, CORE), data(collection, CORE)
    assert vm.get_account(temp) is None
    if reject:
        touched = [dist, claim, vault, ata(mint, payer), asset, collection, temp]
        original = [vm.get_account(p) for p in touched]
    if not claim_accounts and versioned:
        legacy = Transaction.new_signed_with_payer(ixs, payer, [signers[payer], signers[temp]], vm.latest_blockhash())
        legacy.verify()
        print("Size only with identical legacy instructions", len(bytes(legacy)), "bytes")
    elif not claim_accounts:
        # Local serialization only. None of these alternatives are submitted.
        for label, extra in [("create ATA", [account(payer, mint, payer)]),
                             ("CU limit", [set_compute_unit_limit(600_000)]),
                             ("CU limit and price", [set_compute_unit_limit(600_000), set_compute_unit_price(1)])]:
            packet = Transaction.new_signed_with_payer(extra + ixs, payer, [signers[payer], signers[temp]],
                                                       vm.latest_blockhash())
            packet.verify()
            print("Size only with", label, len(bytes(packet)), "bytes")
    failure = None if reject is None else f"InstructionErrorCustom({reject[1]})"
    tx, result, position = signed("payout", ixs, payer, failure)
    del signers[temp]
    after = snapshot(cut, claim, bump, payer)
    assert data(asset, CORE) == card and data(collection, CORE) == group and vm.get_account(temp) is None
    if reject:
        program, code = reject
        assert f"InstructionError(({5 if versioned else 2}," in str(result.err())
        assert f"Program {program} failed: custom program error: {hex(code)}" in result.meta().logs()
        assert before == after and original == [vm.get_account(p) for p in touched]
        if versioned:
            assert f"Program {ASSOCIATED} success" in result.meta().logs()
            if code == 12:
                assert missing and vm.get_account(ata(mint, payer)) is None
                print("Wrong proof rolled back recipient ATA creation")
        print("Rejected", failure)
        return
    assert payer == owner
    if versioned:
        assert result.compute_units_consumed() <= 600_000
        assert vm.get_balance(ata(mint, payer)) == rent(165)
        recipient_accounts.add(payer)
    assert vm.get_balance(claim) == rent(18) and vm.get_balance(asset) - prior == 146_160
    assert (claim in claim_accounts) == (int(before["claim"]) > 0)
    claim_accounts.add(claim)
    assert all(int(after[k]) - int(before[k]) == requested for k in ("claim", "distributionPaid", "wallet"))
    assert int(before["vault"]) - int(after["vault"]) == requested
    observations.append(dict(kind="claim", **position, assetId=str(asset), signature=str(tx.signatures[0]),
                             mint=str(mint), owner=str(owner), signer=str(tx.message.account_keys[0]),
                             recipient=str(payer), distribution=str(dist), vault=str(vault), claimAccount=str(claim),
                             version=2 if owner == buyer else 1, amount=str(requested), before=before, after=after))
    duplicate = vm.send_transaction(tx)
    assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
    assert snapshot(cut, claim, bump, payer) == after


phase(payload["startSlot"], ops["start"])
signed("collection", [sdk(ops["createCollection"])])
for i, asset in enumerate(assets):
    signed("Card", [sdk(cards[asset]["create"])])
    assert str(holder(asset)) == cards[asset]["owner"] == str(owners[i // 10])
assert data(collection, CORE)[0] == 5
signed("mint", [
    new_token_account(admin, mint, 82),
    Instruction(TOKEN, bytes([20, 9]) + bytes(admin) + bytes([0]), [meta(mint, True)]),
    account(admin, mint, admin),
    Instruction(TOKEN, pack("<BQB", 14, supply, 9),
                [meta(mint, True), meta(ata(mint, admin), True), meta(admin, False, True)]),
    Instruction(TOKEN, bytes([6, 0, 0]), [meta(mint, True), meta(admin, False, True)])])
if versioned:
    ClaimLookup = run_path(str(here / "versioned.py"))["ClaimLookup"]
    table = ClaimLookup(vm, admin, signers, collection, mint, events[0].pubkey, REWARDS)
    assert all(vm.get_account(ata(mint, wallet)) is None for wallet in [*owners, buyer])
else:
    for wallet in [*owners, buyer]:
        signed("ATA", [account(admin, mint, wallet)])
        assert amount(wallet) == 0
assert amount(admin) == supply

fund(one)
sold = assets[0]
allocation = int(one["leaves"][sold]["amount"])
partial = allocation // 3
payout(one, sold, seller, partial)
tx, _, position = signed("transfer", [sdk(ops["transfer"])], seller)
assert holder(sold) == buyer
observations.append(dict(kind="transfer", eventId=str(tx.signatures[0]), **position, version=1,
                         assetId=str(sold), to=str(buyer), **{"from": str(seller)}))
payout(one, sold, seller, allocation - partial, reject=(CORE, 26))
payout(one, sold, buyer, allocation - partial + 1, reject=(REWARDS, 11))
fund(two)
assert amount(admin) == 0
payout(two, sold, buyer, 1, reject=(REWARDS, 12), path=one["leaves"][sold]["siblings"])
for cut in (two, one):
    for asset in assets:
        paid = partial if cut is one and asset == sold else 0
        payout(cut, asset, holder(asset), int(cut["leaves"][asset]["amount"]) - paid)
    assert distribution(cut)["balance"] == "0"
payout(one, sold, buyer, 1, reject=(REWARDS, 6))
assert len(claim_accounts) == 2 * n
if versioned:
    assert recipient_accounts == {*owners, buyer}
    assert tuple(table.read().addresses) == (collection, mint, events[0].pubkey, REWARDS)
    print("Idempotent ATAs created", len(recipient_accounts), "reused", len(stats["payout"]) - len(recipient_accounts))
assert sum(vm.get_balance(k) for k in claim_accounts) == 2 * n * rent(18)
balances = {str(wallet): str(amount(wallet)) for wallet in [*owners, buyer]}
assert sum(map(int, balances.values())) == supply
assert amount(buyer) == allocation - partial + int(two["leaves"][sold]["amount"])
print("Rent by byte size (lamports)", {size: rent(size) for size in [18, 162, 165]})
for label, rows in stats.items():
    sizes, costs, debits = zip(*rows)
    print(label, len(rows), "max bytes", max(sizes), "CU", min(costs), max(costs),
          "payer lamports", min(debits), max(debits))
run(node, cwd=here, input=json.dumps(dict(**payload, observations=observations, balances=balances)).encode(),
    check=True)
