"""Synthetic Core + Rewards execution only. No accounts or keys supplied externally."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from subprocess import check_output, run

import solders
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.token import ID as TOKEN
from solders.token.state import Mint, TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with Python assertions enabled")
root = Path(__file__).resolve().parent
vm = LiteSVM()
assert vm.get_sigverify()
key = Pubkey.from_string
CORE = key("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
REWARDS = key("REWArDioXgQJ2fZKkfu9LCLjQfRwYWVVfsvcsR5hoXi")
ASSOCIATED = key("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
for program, folder in [(CORE, root.parent / "cards" / "probes"), (REWARDS, root)]:
    image = (folder / ".local" / f"{program}.so").read_bytes()
    assert sha256(image).hexdigest() == json.loads((folder / "pins.json").read_text())[str(program)]
    vm.add_program(program, image)

# Only public fixture addresses and the rent values go to the offline SDK.
keys = [Keypair() for _ in range(11)]
by_address = {pair.pubkey(): pair for pair in keys}
admin, collection, asset, mint, alice, bob, seed_a, seed_b, tmp1, tmp2, tmp3 = by_address
for owner in (admin, alice, bob):
    vm.airdrop(owner, 10_000_000_000)
payload = dict(keys=list(map(str, by_address)), mintRent=vm.minimum_balance_for_rent_exemption(82),
               accountRent=vm.minimum_balance_for_rent_exemption(165))
node = ["node", "--no-addons", "fixture.mjs"]
ops = json.loads(check_output(node, cwd=root, input=json.dumps(payload).encode()))
first, second = ops["first"], ops["second"]
one, two = ops["one"], ops["two"]
a, b, partial = int(one["amount"]), int(two["amount"]), int(ops["partial"])
claimant = Pubkey.find_program_address([b"mpl-core-execute", bytes(asset)], CORE)[0]
receipts = []


def send(label, packets, payer=admin, failure=None):
    vm.expire_blockhash()
    if label not in ("transfer", "remainder"):
        vm.warp_to_slot(vm.get_clock().slot + 1)
    required = {payer}
    instructions = []
    for packet in packets:
        metas = [AccountMeta(key(k["pubkey"]), k["isSigner"], k["isWritable"]) for k in packet["keys"]]
        required.update(meta.pubkey for meta in metas if meta.is_signer)
        instructions.append(Instruction(key(packet["program"]), b64decode(packet["data"]), metas))
    tx = Transaction.new_signed_with_payer(instructions, payer, [by_address[p] for p in required],
                                           vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232, (label, len(bytes(tx)))
    starting_balance = vm.get_balance(payer)
    result = vm.send_transaction(tx)
    if isinstance(result, FailedTransactionMetadata):
        logs = "\n".join(result.meta().logs())
        if not failure or failure not in logs or f"InstructionError(({3 if label == 'wrongSweep' else 2}," not in str(result.err()):
            raise RuntimeError(f"{label}: {result.err()}\n{logs}")
        print(label, "rejected", failure)
    else:
        assert failure is None, f"{label} should have failed"
        assert result.signature() == tx.signatures[0]
        print(label, len(bytes(tx)), "bytes", result.compute_units_consumed(), "CU",
              starting_balance - vm.get_balance(payer), "payer lamports")
    return tx


def timestamp(at):
    clock = vm.get_clock()
    clock.unix_timestamp = at
    vm.set_clock(clock)


def data(address, program):
    account = vm.get_account(address)
    assert account.owner == program and not account.executable
    return account.data


def owner_of_card():
    card = data(asset, CORE)
    assert data(collection, CORE)[0] == 5 and card[0] == 1
    assert card[33] == 2 and card[34:66] == bytes(collection) and b"Level" in card
    return Pubkey.from_bytes(card[1:33])


def balance(owner):
    address = Pubkey.find_program_address([bytes(owner), bytes(TOKEN), bytes(mint)], ASSOCIATED)[0]
    token = TokenAccount.from_bytes(data(address, TOKEN))
    assert token.owner == owner and token.mint == mint
    assert token.delegate is None and token.delegated_amount == 0 and token.close_authority is None
    return token.amount


def snapshot(item, owner):
    state = Mint.from_bytes(data(mint, TOKEN))
    assert state.mint_authority is None and state.freeze_authority is None
    assert state.decimals == 9 and state.supply == a + b
    seed = seed_a if item is one else seed_b
    dist, bump = Pubkey.find_program_address(
        [b"merkle_distribution", bytes(mint), bytes(admin), bytes(seed)], REWARDS)
    assert str(dist) == item["dist"]
    raw = data(dist, REWARDS)
    assert len(raw) == 162 and raw[:10] == bytes([2, 1, bump, 0]) + bytes(6)
    assert raw[10:106] == bytes(admin) + bytes(mint) + bytes(seed)
    assert raw[106:138].hex() == item["root"]
    total = int.from_bytes(raw[138:146], "little")
    paid = int.from_bytes(raw[146:154], "little")
    assert total == int(item["amount"]) and int.from_bytes(raw[154:], "little") == 2**63 - 1
    claim, bump = Pubkey.find_program_address([b"merkle_claim", bytes(dist), bytes(claimant)], REWARDS)
    if vm.get_account(claim) is None:
        assert paid == 0
    else:
        claim_raw = data(claim, REWARDS)
        assert len(claim_raw) == 18 and claim_raw[:10] == bytes([3, 1, bump]) + bytes(7)
        assert int.from_bytes(claim_raw[10:], "little") == paid > 0
    vault = balance(dist)
    assert vault + paid == total
    return {"claim": str(paid), "vault": str(vault), "wallet": str(balance(owner))}


def payout(label, item, payer, temp, amount, failure=None):
    before = snapshot(item, payer)
    current = owner_of_card()
    assert vm.get_account(temp) is None
    card_data, collection_data = data(asset, CORE), data(collection, CORE)
    prior = vm.get_balance(asset)
    tx = send(label, ops[label], payer, failure)
    assert owner_of_card() == current and vm.get_account(temp) is None
    assert card_data == data(asset, CORE) and collection_data == data(collection, CORE)
    after = snapshot(item, payer)
    if failure:
        assert before == after and vm.get_balance(asset) == prior
        return
    assert tx.message.account_keys[0] == current == payer
    assert int(after["wallet"]) - int(before["wallet"]) == int(after["claim"]) - int(before["claim"]) == amount
    print("  3x Execute asset lamport change", vm.get_balance(asset) - prior)
    receipts.append(dict(signature=str(tx.signatures[0]), slot=vm.get_clock().slot,
                         order=int(label == "remainder"), at=vm.get_clock().unix_timestamp,
                         distribution=item["dist"], assetId=str(asset),
                         mint=str(mint), owner=str(current), signer=str(payer), recipient=str(payer),
                         version=1 if current == alice else 2, amount=str(amount), before=before, after=after))
    replay = vm.send_transaction(tx)
    assert isinstance(replay, FailedTransactionMetadata) and "AlreadyProcessed" in str(replay.err()), replay
    assert snapshot(item, payer) == after and vm.get_account(temp) is None


print("Simulated rent in lamports by account size",
      {n: vm.minimum_balance_for_rent_exemption(n) for n in (18, 162, 165)})
timestamp(first - 60)
for label in ("createCollection", "createAsset", "addAttributes"):
    send(label, [ops[label]])
assert owner_of_card() == alice
send("token setup", ops["mint"])
assert balance(admin) == a + b
timestamp(first)
send("fund first", [one["create"]])
assert balance(admin) == b
payout("badLeaf", one, alice, tmp1, partial, f"{REWARDS} failed: custom program error: 0xc")
payout("wrongSweep", one, alice, tmp1, partial, f"{TOKEN} failed: custom program error: 0x1")
payout("partialPayout", one, alice, tmp1, partial)
transfer_tx = send("transfer", [ops["transfer"]], alice)
assert owner_of_card() == bob and transfer_tx.message.account_keys[0] == alice
receipts.append(dict(kind="transfer", eventId=str(transfer_tx.signatures[0]), at=vm.get_clock().unix_timestamp,
                     slot=vm.get_clock().slot, order=1, assetId=str(asset), to=str(bob), version=1, **{"from": str(alice)}))
payout("previousOwner", one, alice, tmp2, a - partial, f"{CORE} failed: custom program error: 0x1a")
payout("overClaim", one, bob, tmp2, a - partial + 1, f"{REWARDS} failed: custom program error: 0xb")
timestamp(second)
send("fund increment", [two["create"]])
assert balance(admin) == 0
payout("secondPayout", two, bob, tmp2, b)
payout("remainder", one, bob, tmp3, a - partial)
payout("exhausted", one, bob, tmp1, 1, f"{REWARDS} failed: custom program error: 0x6")
for earlier, later in (receipts[:2], receipts[2:]):
    assert earlier["slot"] == later["slot"] and earlier["at"] == later["at"]
    assert (earlier["order"], later["order"]) == (0, 1)
assert balance(alice) == partial and balance(bob) == a + b - partial
run(node, cwd=root, input=json.dumps({**payload, "receipts": receipts}).encode(), check=True)
