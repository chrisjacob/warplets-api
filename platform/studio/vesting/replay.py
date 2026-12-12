"""Run the existing pinned Rewards ELF against a synthetic 41-wallet Sale."""
from hashlib import sha256
import json
import sys
from pathlib import Path
from struct import pack
from subprocess import check_output, run

import solders
from solders.compute_budget import set_compute_unit_limit
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import ID as SYSTEM, CreateAccountParams, create_account
from solders.token import ID as TOKEN
from solders.token.state import Mint, TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with assertions enabled")
folder = Path(__file__).resolve().parent
VM = LiteSVM()
assert VM.get_sigverify()
# Generated only in process. No network client, wallet import, or persisted signers.
pairs = [Keypair() for _ in range(44)]
admin, mint, seed, *wallets = [pair.pubkey() for pair in pairs]
node = ["node", "--no-addons", "fixture.mjs"]
public = list(map(str, wallets))
assert sys.argv[1:] in ([], ["--depth-14"])
depth = 14 if sys.argv[1:] else 6
fixture = dict(wallets=public, depth=depth)
example = json.loads(check_output(node, cwd=folder, input=json.dumps(fixture).encode()))
program = Pubkey.from_string(example["program"])
associated = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
prior = folder.parent / "claims"
binary = (prior / ".local" / f"{program}.so").read_bytes()
assert sha256(binary).hexdigest() == json.loads((prior / "pins.json").read_text())[str(program)]
VM.add_program(program, binary)
token_data = VM.get_account(Pubkey.from_bytes(VM.get_account(TOKEN).data[4:])).data
assert sha256(token_data[45:]).hexdigest() == "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc"
start, end, total = example["start"], example["end"], int(example["total"])
assert start == example["close"] + 259217 and end == start + 2592000
assert total == 400_000_000 * 10**9
root = bytes.fromhex(example["root"])
leaves = {Pubkey.from_string(row["wallet"]): row for row in example["leaves"]}
assert set(wallets) == set(leaves) and len(leaves) == 41
claims, sizes, costs = [], [], []


def pda(label, *addresses):
    return Pubkey.find_program_address([label, *map(bytes, addresses)], program)


def ata(wallet):
    return Pubkey.find_program_address([bytes(wallet), bytes(TOKEN), bytes(mint)], associated)[0]


def meta(address, writable=False, signer=False):
    return AccountMeta(address, signer, writable)


dist, bump = pda(b"merkle_distribution", mint, admin, seed)
event = pda(b"event_authority")[0]
vault = ata(dist)
tail = [meta(SYSTEM), meta(TOKEN)]
events = [meta(event), meta(program)]


def timestamp(at):
    clock = VM.get_clock()
    clock.unix_timestamp = at
    VM.set_clock(clock)


def send(ixs, payer=admin, failure=None):
    VM.expire_blockhash()
    required = {payer, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_signer)}
    tx = Transaction.new_signed_with_payer(ixs, payer, [p for p in pairs if p.pubkey() in required],
                                           VM.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232
    result = VM.send_transaction(tx)
    if isinstance(result, FailedTransactionMetadata):
        assert failure and failure in str(result.err()), (result.err(), result.meta().logs())
        print("rejected", failure)
    else:
        assert failure is None and result.signature() == tx.signatures[0]
        if payer != admin:
            sizes.append(len(bytes(tx)))
            costs.append(result.compute_units_consumed())
            duplicate = VM.send_transaction(tx)
            assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
    return str(tx.signatures[0])


def account(wallet):
    return Instruction(associated, bytes([1]), [meta(admin, True, True), meta(ata(wallet), True),
                                                meta(wallet), meta(mint), meta(SYSTEM), meta(TOKEN)])


def amount(owner):
    raw = VM.get_account(ata(owner))
    assert raw.owner == TOKEN
    token = TokenAccount.from_bytes(raw.data)
    assert token.mint == mint and token.owner == owner and token.delegate is None
    return token.amount


def fund(deposit):
    data = pack("<BBBQ", 5, bump, 0, deposit) + root + pack("<Qq", total, 2**63 - 1)
    return Instruction(program, data, [meta(admin, True, True), meta(admin, False, True), meta(seed, False, True),
        meta(dist, True), meta(mint), meta(vault, True), meta(ata(admin), True), *tail, meta(associated), *events])


def claim(wallet, requested, leaf_for=None, destination=None, when=start, signed=True):
    row = leaves[leaf_for or wallet]
    payload = bytes.fromhex(row["payload"])
    assert len(payload) == 57 and payload[:32] == bytes(leaf_for or wallet)
    assert payload[32:] == pack("<QBqq", int(row["amount"]), 1, start, end)
    claim_id, claim_bump = pda(b"merkle_claim", dist, wallet)
    marker = pda(b"revocation", dist, wallet)[0]
    proof = row["proof"]
    assert len(proof) == depth
    data = pack("<BBQQBqqI", 6, claim_bump, int(row["amount"]), requested, 1, when, when + 2592000, len(proof))
    return Instruction(program, data + bytes.fromhex("".join(proof)), [meta(wallet if signed else admin, True, True),
        meta(wallet, False, signed), meta(dist, True), meta(claim_id, True), meta(marker), meta(mint),
        meta(vault, True), meta(ata(destination or wallet), True), *tail, *events])


def snapshot(wallet):
    supply = Mint.from_bytes(VM.get_account(mint).data)
    assert supply.supply == total and supply.decimals == 9
    assert supply.mint_authority is None and supply.freeze_authority is None
    distribution = VM.get_account(dist)
    raw = distribution.data
    assert distribution.owner == program and len(raw) == 162
    assert raw[:10] == bytes([2, 1, bump, 0]) + bytes(6)
    assert raw[10:138] == bytes(admin) + bytes(mint) + bytes(seed) + root
    assert raw[138:146] == pack("<Q", total) and raw[154:] == pack("<q", 2**63 - 1)
    paid = int.from_bytes(raw[146:154], "little")
    assert paid == total - amount(dist)
    claim_id, claim_bump = pda(b"merkle_claim", dist, wallet)
    receipt = VM.get_account(claim_id)
    claimed = amount(wallet)
    if receipt is None:
        assert claimed == 0
    else:
        assert receipt.owner == program and claimed > 0
        assert receipt.data == bytes([3, 1, claim_bump]) + bytes(7) + pack("<Q", claimed)
    return claimed, paid


def attempt(wallet, at, requested, failure=None, rollback=False, **options):
    timestamp(at)
    before = snapshot(wallet)
    instructions = [set_compute_unit_limit(900_000), claim(wallet, requested, **options)]
    if rollback:
        # A second depth-14 claim exceeds the packet limit. Use a compact
        # checked transfer exceeding the new balance by one unit instead.
        instructions.append(Instruction(TOKEN, pack("<BQB", 12, requested + 1, 9),
            [meta(ata(wallet), True), meta(mint), meta(ata(admin), True), meta(wallet, False, True)]))
    signature = send(instructions, wallet if options.get("signed", True) else admin, failure)
    claimed, paid = snapshot(wallet)
    if failure:
        assert before == (claimed, paid)
        return
    allocation = int(leaves[wallet]["amount"])
    vested = allocation * min(max(at - start, 0), 2592000) // 2592000
    delta = requested or vested - before[0]  # Rewards uses zero for all available.
    assert 0 < delta == claimed - before[0] == paid - before[1] and claimed <= vested
    claims.append(dict(signature=signature, wallet=str(wallet), at=at, amount=str(delta),
                       claimed=str(claimed), distributionPaid=str(paid), balance=str(total - paid)))
    if wallet in wallets[:2]:
        print("elapsed", at - start, "paid", delta, "cumulative", claimed)


timestamp(start)
for payer in (admin, *wallets):
    VM.airdrop(payer, 2_000_000_000)
send([create_account(CreateAccountParams(from_pubkey=admin, to_pubkey=mint, owner=TOKEN, space=82,
      lamports=VM.minimum_balance_for_rent_exemption(82))),
      Instruction(TOKEN, bytes([20, 9]) + bytes(admin) + bytes([0]), [meta(mint, True)]), account(admin),
      Instruction(TOKEN, pack("<BQB", 14, total, 9), [meta(mint, True), meta(ata(admin), True), meta(admin, False, True)]),
      Instruction(TOKEN, bytes([6, 0, 0]), [meta(mint, True), meta(admin, False, True)])])
for wallet in wallets:
    send([account(wallet)])
send([fund(total - 1)], failure="InstructionErrorCustom(5)")
assert amount(admin) == total and VM.get_account(dist) is None and VM.get_account(vault) is None
send([fund(total)])
assert amount(admin) == 0 and amount(dist) == total
alice, bob = wallets[:2]
cap = int(leaves[alice]["amount"])
assert cap == 10**16
attempt(alice, start, 1, "InstructionErrorCustom(6)")
attempt(alice, start + 1, 1, "MissingRequiredSignature", signed=False)
attempt(alice, start + 1, 1, "InstructionErrorCustom(12)", when=example["close"])
attempt(alice, start + 1, 1, "InstructionErrorCustom(12)", leaf_for=bob)
attempt(alice, start + 1, 1, "InvalidAccountData", destination=bob)
second_one = cap // 2592000
attempt(alice, start + 1, second_one + 1, "InstructionErrorCustom(11)")
attempt(alice, start + 1, second_one, "InstructionError((2, Tagged(InstructionErrorCustom(1)))", rollback=True)
assert amount(admin) == 0
attempt(alice, start + 1, 10**9)
attempt(alice, start + 1, second_one - 10**9)
attempt(alice, start + 1296000, cap // 2 - second_one)
attempt(alice, end - 1, cap // 2, "InstructionErrorCustom(11)")
attempt(alice, end - 1, cap * 2591999 // 2592000 - cap // 2)
attempt(alice, end, cap - cap * 2591999 // 2592000)
attempt(alice, end + 1, 1, "InstructionErrorCustom(6)")
for wallet in wallets[1:]:
    attempt(wallet, start + 365 * 86400, 0 if wallet == bob else int(leaves[wallet]["amount"]))
assert amount(dist) == 0 and sum(map(amount, wallets)) == total
print("depth", depth, "signed claim bytes", max(sizes), "CU range", min(costs), max(costs))
run(node, cwd=folder, input=json.dumps({**fixture, "claims": claims}).encode(), check=True)
