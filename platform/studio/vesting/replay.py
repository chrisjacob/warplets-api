"""Run the existing pinned Rewards ELF against a synthetic 41-wallet Sale."""
import json
import sys
from pathlib import Path
from runpy import run_path
from struct import pack
from subprocess import check_output, run

from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.system_program import CreateAccountParams, create_account
from solders.token import ID as TOKEN

folder = Path(__file__).resolve().parent
lab = run_path(str(folder / "distribution.py"))
Distribution, send, account, ata, meta = (lab[k] for k in ("Distribution", "send", "account", "ata", "meta"))
VM = LiteSVM()
assert VM.get_sigverify()
# Only this standalone fixture issues supply and funds synthetic fee payers.
issuer, mint_key = Keypair(), Keypair()
admin, mint = issuer.pubkey(), mint_key.pubkey()
beneficiaries = [Keypair() for _ in range(41)]
wallets = [key.pubkey() for key in beneficiaries]
node = ["node", "--no-addons", "fixture.mjs"]
assert sys.argv[1:] in ([], ["--depth-14"])
depth = 14 if sys.argv[1:] else 6
fixture = dict(wallets=list(map(str, wallets)), depth=depth)
example = json.loads(check_output(node, cwd=folder, input=json.dumps(fixture).encode()))
start, end, total = example["start"], example["end"], int(example["total"])
assert start == example["close"] + 259217 and end == start + 2592000 and example["depth"] == depth
assert total == 400_000_000 * 10**9
clock = VM.get_clock()
assert start >= clock.unix_timestamp
clock.unix_timestamp = start
VM.set_clock(clock)
for payer in (admin, *wallets):
    VM.airdrop(payer, 2_000_000_000)
send(VM, [create_account(CreateAccountParams(from_pubkey=admin, to_pubkey=mint, owner=TOKEN, space=82,
          lamports=VM.minimum_balance_for_rent_exemption(82))),
          Instruction(TOKEN, bytes([20, 9]) + bytes(admin) + bytes([0]), [meta(mint, True)]),
          account(admin, mint, admin),
          Instruction(TOKEN, pack("<BQB", 14, total, 9),
                      [meta(mint, True), meta(ata(mint, admin), True), meta(admin, False, True)]),
          Instruction(TOKEN, bytes([6, 0, 0]), [meta(mint, True), meta(admin, False, True)])],
     admin, {admin: issuer, mint: mint_key})
distribution = Distribution(VM, issuer, mint, beneficiaries, example, total)
distribution.create_accounts()
distribution.fund(total - 1, failure="InstructionErrorCustom(5)")
print("rejected InstructionErrorCustom(5)")
distribution.fund(total)
assert distribution.amount(admin) == 0 and distribution.amount(distribution.dist) == total


def attempt(wallet, at, requested, failure=None, **options):
    distribution.attempt(wallet, at, requested, failure, **options)
    if failure:
        print("rejected", failure)
    elif wallet in wallets[:2]:
        row = distribution.claims[-1]
        print("elapsed", at - start, "paid", row["amount"], "cumulative", row["claimed"])


alice, bob = wallets[:2]
cap = int(distribution.leaves[alice]["amount"])
assert cap == 10**16
attempt(alice, start, 1, "InstructionErrorCustom(6)")
attempt(alice, start + 1, 1, "MissingRequiredSignature", signed=False)
attempt(alice, start + 1, 1, "InstructionErrorCustom(12)", when=example["close"])
attempt(alice, start + 1, 1, "InstructionErrorCustom(12)", leaf_for=bob)
attempt(alice, start + 1, 1, "InvalidAccountData", destination=bob)
second_one = cap // 2592000
attempt(alice, start + 1, second_one + 1, "InstructionErrorCustom(11)")
attempt(alice, start + 1, second_one, "InstructionError((2, Tagged(InstructionErrorCustom(1)))", rollback=True)
assert distribution.amount(admin) == 0
attempt(alice, start + 1, 10**9)
attempt(alice, start + 1, second_one - 10**9)
attempt(alice, start + 1296000, cap // 2 - second_one)
attempt(alice, end - 1, cap // 2, "InstructionErrorCustom(11)")
attempt(alice, end - 1, cap * 2591999 // 2592000 - cap // 2)
attempt(alice, end, cap - cap * 2591999 // 2592000)
attempt(alice, end + 1, 1, "InstructionErrorCustom(6)")
for wallet in wallets[1:]:
    attempt(wallet, start + 365 * 86400, 0 if wallet == bob else int(distribution.leaves[wallet]["amount"]))
assert distribution.amount(distribution.dist) == 0 and sum(map(distribution.amount, wallets)) == total
print("depth", depth, "signed claim bytes", max(distribution.sizes),
      "CU range", min(distribution.costs), max(distribution.costs))
run(node, cwd=folder, input=json.dumps({**fixture, "claims": distribution.claims}).encode(), check=True)
