"""Synthetic stake custody rehearsal. Keys stay in this offline Python process."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
from struct import pack
from subprocess import check_output

import solders
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import CreateAccountParams, create_account
from solders.token import ID as TOKEN
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, SimulatedTransactionInfo

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with Python assertions enabled")
vm = LiteSVM()
program = vm.get_account(TOKEN)
assert vm.get_sigverify() and program.executable
assert str(TOKEN) == "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
image = vm.get_account(Pubkey.from_bytes(program.data[4:36])).data[45:]
assert sha256(image).hexdigest() == "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc"
issuer, custodian, distributor, founder, member, mint_key = (Keypair() for _ in range(6))
roles = {"principal": custodian, "rewards": distributor, "founder": founder, "member": member,
         "presale": issuer, "other": issuer}
accounts = {"mint": mint_key.pubkey()}
mint = accounts["mint"]
unit = 10**9
for owner in [issuer, custodian, distributor, founder, member]:
    vm.airdrop(owner.pubkey(), 1_000_000_000)


def node(script, payload):
    return check_output(["node", "--no-addons", script], cwd=Path(__file__).resolve().parent,
                        input=json.dumps(payload).encode()).decode()


def signed(owner, instructions, extra=()):
    vm.expire_blockhash()
    return Transaction.new_signed_with_payer(instructions, owner.pubkey(), [owner, *extra], vm.latest_blockhash())


def execute(tx, error=None):
    result = vm.send_transaction(tx)
    if isinstance(result, FailedTransactionMetadata):
        assert error and error in str(result.err()), result.err()
    else:
        assert error is None, error


def meta(address, writable=True, signer=False):
    return AccountMeta(address, signer, writable)


def authorization(owner):
    return meta(owner.pubkey(), False, True)


def allocate(address, size):
    return create_account(CreateAccountParams(from_pubkey=issuer.pubkey(), to_pubkey=address, owner=TOKEN,
                          space=size, lamports=vm.minimum_balance_for_rent_exemption(size)))


def move(source, destination, amount, precision=9, owner=None):
    keys = [meta(accounts[source]), meta(mint, destination is None)]
    if destination is not None:
        keys.append(meta(accounts[destination]))
    keys.append(authorization(owner or roles[source]))
    return Instruction(TOKEN, pack("<BQB", 15 if destination is None else 12, amount, precision), keys)


def snapshot():
    result = {}
    for name, key in accounts.items():
        account = vm.get_account(key)
        result[name] = dict(address=str(key), program=str(account.owner), data=b64encode(account.data).decode())
    return result


# InitializeMint2 (no freeze authority), InitializeAccount3, MintToChecked,
# then revoke issuance. Group reserves outside this experiment in "other".
initialize = Instruction(TOKEN, bytes([20, 9]) + bytes(issuer.pubkey()) + b"\x00", [meta(mint)])
execute(signed(issuer, [allocate(mint, 82), initialize], [mint_key]))
for role, owner in roles.items():
    key = Keypair()
    address = accounts[role] = key.pubkey()
    setup = [allocate(address, 165), Instruction(TOKEN, bytes([18]) + bytes(owner.pubkey()),
                                              [meta(address), meta(mint, False)])]
    millions = {"presale": 400, "rewards": 50, "other": 550}.get(role, 0)
    if millions:
        setup.append(Instruction(TOKEN, pack("<BQB", 14, millions * 1_000_000 * unit, 9),
                                 [meta(mint), meta(address), authorization(issuer)]))
    execute(signed(issuer, setup, [key]))
execute(signed(issuer, [Instruction(TOKEN, bytes([6, 0, 0]), [meta(mint), authorization(issuer)])]))

prior = snapshot()
first = move("rewards", "member", 1)
too_much = move("rewards", "member", 50_000_000 * unit + 1)
for payer, instructions, error in [
    (custodian, [move("rewards", "member", 1, owner=custodian)], "Custom(4)"),
    (distributor, [move("rewards", "member", 1, precision=8)], "Custom(18)"),
    (distributor, [too_much], "Custom(1)"),
    (distributor, [first, too_much], "Custom(1)"),
]:
    execute(signed(payer, instructions), error)
    assert snapshot() == prior

keys = dict(mint=str(mint), founder=str(founder.pubkey()), member=str(member.pubkey()),
            issuer=str(issuer.pubkey()), custodian=str(custodian.pubkey()), distributor=str(distributor.pubkey()))
records = []
counterexamples = 0
consent_sizes = []
for event in json.loads(node("scenario.mjs", keys)):
    clock = vm.get_clock()
    clock.slot, clock.unix_timestamp = event["slot"], event["at"]
    vm.set_clock(clock)
    kind = event["kind"]
    wallet = {keys["member"]: "member", keys["founder"]: "founder"}.get(event.get("wallet"))
    source, destination = {"credit": ("presale", wallet), "stake": (wallet, "principal"),
                           "unstake": ("principal", wallet), "claimStake": ("rewards", wallet),
                           "burn": ("rewards", None)}[kind]
    before = snapshot()
    # A legitimate vault owner could release one atom above a wallet's position.
    if kind == "unstake" and int(event["amount"]) == 150 * unit and counterexamples == 0:
        extra = move("principal", "founder", 100 * unit + 1)
        assert isinstance(vm.simulate_transaction(signed(custodian, [extra])), SimulatedTransactionInfo)
        counterexamples += 1
    ix = move(source, destination, int(event["amount"]))
    if kind in ("unstake", "claimStake"):
        tx = signed(roles[wallet], [ix], [roles[source]])
        assert len(tx.signatures) == 2 and tx.message.account_keys[0] == roles[wallet].pubkey()
        consent_sizes.append(len(bytes(tx)))
    else:
        tx = signed(roles[source], [ix])
    execute(tx)
    after = snapshot()
    execute(tx, "AlreadyProcessed")
    # Re-signing the same payout is a different transaction, despite identical business meaning.
    if kind == "claimStake" and wallet == "founder":
        # A vault owner can omit the member entirely. Even the two-signer
        # policy cannot stop a beneficiary and distributor repeating a payout.
        unilateral = signed(distributor, [ix])
        assert isinstance(vm.simulate_transaction(unilateral), SimulatedTransactionInfo)
        again = signed(roles[wallet], [ix], [distributor])
        assert again.signatures != tx.signatures
        assert isinstance(vm.simulate_transaction(again), SimulatedTransactionInfo)
        counterexamples += 2
    assert snapshot() == after
    records.append(dict(slot=clock.slot, at=clock.unix_timestamp, transaction=b64encode(bytes(tx)).decode(),
                        before=before, after=after))

assert counterexamples == 3
print("Recipient-signed exits and claims", len(consent_sizes), "max bytes", max(consent_sizes))
print(node("verify.mjs", dict(keys=keys, records=records)).strip())
print("4 rejected transactions including atomic rollback. Exact duplicates rejected.")
print("3 simulation-only custody gaps. Over-release, unilateral and cosigned duplicate payout.")
