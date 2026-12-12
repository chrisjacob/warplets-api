"""Issue and burn synthetic reserves inside the bundled LiteSVM only."""
from base64 import b64encode
from hashlib import sha256
import json
from struct import pack
from subprocess import run
import sys
from pathlib import Path

import solders
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import CreateAccountParams, create_account
from solders.token import ID as TOKEN
from solders.token.state import Mint, TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with Python assertions enabled")
vm = LiteSVM()
assert vm.get_sigverify()
program = vm.get_account(TOKEN)
assert str(TOKEN) == "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" and program.executable
data = vm.get_account(Pubkey.from_bytes(program.data[4:36])).data
assert sha256(data[45:]).hexdigest() == "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc"

# These disposable signers never leave memory. No network client is involved.
owner, other, mint_key = Keypair(), Keypair(), Keypair()
mint = mint_key.pubkey()
vm.airdrop(owner.pubkey(), 10_000_000_000)
decimals = 9
unit = 10**decimals


def meta(key, writable=True, signer=False):
    return AccountMeta(key, signer, writable)


def allocate(address, size):
    return create_account(CreateAccountParams(
        from_pubkey=owner.pubkey(), to_pubkey=address, owner=TOKEN, space=size,
        lamports=vm.minimum_balance_for_rent_exemption(size)))


def execute(instructions, additional=(), expected_error=None):
    vm.expire_blockhash()
    tx = Transaction.new_signed_with_payer(instructions, owner.pubkey(), [owner, *additional], vm.latest_blockhash())
    result = vm.send_transaction(tx)
    if isinstance(result, FailedTransactionMetadata):
        assert expected_error and expected_error in str(result.err()), (result.err(), result.meta().logs())
    else:
        assert expected_error is None, f"Expected failure {expected_error}"
    return tx


def supply():
    return Mint.from_bytes(vm.get_account(mint).data)


def mint_to(source, amount):
    return Instruction(TOKEN, pack("<BQB", 14, amount, decimals),
                       [meta(mint), meta(source), meta(owner.pubkey(), False, True)])


def burn(source, amount, precision=decimals, signer=owner):
    return Instruction(TOKEN, pack("<BQB", 15, amount, precision),
                       [meta(source), meta(mint), meta(signer.pubkey(), False, True)])


def snapshot(source):
    def read(key):
        account = vm.get_account(key)
        assert account.owner == TOKEN
        return {"address": str(key), "program": str(account.owner), "data": b64encode(account.data).decode()}
    return {"source": read(source), "mint": read(mint)}


# InitializeMint2 with both authorities, InitializeAccount3, MintToChecked.
authority = bytes(owner.pubkey())
execute([allocate(mint, 82), Instruction(TOKEN, bytes([20, decimals]) + authority + b"\x01" + authority,
                                         [meta(mint)])], [mint_key])
assert supply().mint_authority == supply().freeze_authority == owner.pubkey()
balances = {"presale": 400, "lp": 400, "cards": 100, "stake": 50, "earn": 50}
sources = {}
for category, millions in balances.items():
    account = Keypair()
    address = account.pubkey()
    sources[category] = address
    execute([allocate(address, 165), Instruction(TOKEN, bytes([18]) + authority, [meta(address), meta(mint, False)]),
             mint_to(address, millions * 1_000_000 * unit)], [account])
assert supply().supply == 1_000_000_000 * unit

# Revoke mint and freeze authority. A failed action may still consume native fees.
execute([Instruction(TOKEN, bytes([6, role, 0]), [meta(mint), meta(owner.pubkey(), False, True)])
         for role in (0, 1)])
assert supply().mint_authority is None and supply().freeze_authority is None
test_source = sources["earn"]
prior = snapshot(test_source)
execute([mint_to(test_source, 1)], expected_error="Custom(5)")
execute([Instruction(TOKEN, bytes([10]), [meta(test_source), meta(mint, False),
                                          meta(owner.pubkey(), False, True)])], expected_error="Custom(16)")
execute([burn(test_source, 1, decimals - 1)], expected_error="Custom(18)")
execute([burn(test_source, 1, signer=other)], [other], "Custom(4)")
execute([burn(test_source, 50_000_000 * unit + 1)], expected_error="Custom(1)")
assert snapshot(test_source) == prior

# UTC launch 2027-01-04, ten calendar months through November 4 (304 days).
# Empty weekly Earn, empty Stake for a day, no active Cards for twelve hours.
records = []
for i, (category, hours) in enumerate([("cards", 12), ("stake", 24), ("earn", 168)]):
    source = sources[category]
    amount = balances[category] * 1_000_000 * unit * hours // (304 * 24)
    vm.warp_to_slot(vm.get_clock().slot + 1)
    before = snapshot(source)
    old_supply = supply().supply
    balance = TokenAccount.from_bytes(vm.get_account(source).data).amount
    tx = execute([burn(source, amount)])
    after = snapshot(source)
    assert old_supply - supply().supply == amount
    assert balance - TokenAccount.from_bytes(vm.get_account(source).data).amount == amount
    assert supply().mint_authority is None and supply().freeze_authority is None
    duplicate = vm.send_transaction(tx)
    assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
    assert after == snapshot(source)
    slot = vm.get_clock().slot
    records.append({
        "plan": {"category": category, "id": f"{category}-sample-{i}", "amount": str(amount),
                 "mint": str(mint), "source": str(source), "authority": str(owner.pubkey()),
                 "decimals": decimals, "minSlot": slot},
        "record": {"network": "local-litesvm", "simulatedFinality": "finalized", "slot": slot, "err": None,
                   "transaction": b64encode(bytes(tx)).decode(), "before": before, "after": after},
    })
    print(category, "burned", amount, "supply", old_supply, "->", supply().supply, "duplicate rejected")

root = Path(__file__).resolve().parent
payload = json.dumps(records, indent=2) + "\n"
if "--fixture" in sys.argv:
    # Never overwrite a checked-in evidence snapshot.
    with (root / "synthetic.json").open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(payload)
else:
    run(["node", "check-replay.mjs"], cwd=root, input=payload.encode(), check=True)
