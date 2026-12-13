"""One isolated mint, revoke, reject overburn, burn and reclaim test. No external addresses."""
from pathlib import Path
from runpy import run_path
from struct import pack
import sys

from solders.instruction import Instruction, AccountMeta
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import create_account, CreateAccountParams
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

p = run_path(str(Path(__file__).with_name("proof.py")))
TOKEN, ATA, SYSTEM = (p[k] for k in ["TOKEN", "ATA", "SYSTEM"])
ISSUE = 1_000_000_000 * 10**9


def profile(owner, mint, rent):
    account = Pubkey.find_program_address([bytes(owner), bytes(TOKEN), bytes(mint)], ATA)[0]
    def w(key):
        return AccountMeta(key, False, True)

    def r(key):
        return AccountMeta(key, False, False)

    operator = AccountMeta(owner, True, False)
    issue = Instruction(TOKEN, pack("<BQB", 14, ISSUE, 9), [w(mint), w(account), operator])
    initialize = [
        create_account(CreateAccountParams(from_pubkey=owner, to_pubkey=mint, lamports=rent,
                                           space=82, owner=TOKEN)),
        Instruction(TOKEN, bytes([20, 9]) + bytes(owner) + bytes(1), [w(mint)]),
        Instruction(ATA, bytes([1]), [AccountMeta(owner, True, True), w(account), r(owner),
                                     r(mint), r(SYSTEM), r(TOKEN)]),
        issue, Instruction(TOKEN, bytes([6, 0, 0]), [w(mint), operator]),
    ]
    def burn(n):
        return Instruction(TOKEN, pack("<BQB", 15, n, 9), [w(account), w(mint), operator])

    close = Instruction(TOKEN, bytes([9]), [w(account), w(owner), operator])
    return account, initialize, [issue], [burn(1), burn(ISSUE)], [burn(ISSUE), close]


def offline():
    vm = LiteSVM()
    owner, asset = Keypair(), Keypair()
    key, mint = owner.pubkey(), asset.pubkey()
    assert vm.get_sigverify() and isinstance(vm.airdrop(key, 10_000_000), TransactionMetadata)
    account, *packets = profile(key, mint, vm.minimum_balance_for_rent_exemption(82))
    for i, group in enumerate(packets):
        signers = [owner, asset] if not i else [owner]
        tx = Transaction.new_signed_with_payer(group, key, signers, vm.latest_blockhash())
        tx.verify()
        before = [vm.get_account(k) for k in [account, mint]]
        effect = vm.send_transaction(tx)
        if i in (1, 2):
            assert isinstance(effect, FailedTransactionMetadata)
            assert effect.err().index == i - 1 and effect.err().err.code == (5 if i == 1 else 1)
            assert [vm.get_account(k) for k in [account, mint]] == before
        else:
            assert isinstance(effect, TransactionMetadata), effect
        assert p["supply"](encoded(vm.get_account(mint))) == (0 if i == 3 else ISSUE)
        if i < 3:
            assert p["amount"](encoded(vm.get_account(account)), mint, key) == ISSUE
        else:
            assert vm.get_account(account) is None
        vm.expire_blockhash()
    print("PASS signed local fixed supply, revoked authority, rollback, exact burn and close")


def encoded(account):
    from base64 import b64encode
    return dict(data=[b64encode(account.data).decode(), "base64"], owner=str(account.owner),
                executable=account.executable, lamports=account.lamports)


def devnet():
    owner = p["identity"]()
    asset = p["role"]("burn/mint")
    key, mint = owner.pubkey(), asset.pubkey()
    mint_rent, token_rent = p["rent"](82), p["rent"](165)
    account, initialize, issue, excess, close = profile(key, mint, mint_rent)
    assert key != mint and key != account
    print("Mint", mint, "account", account, flush=True)

    def minted(a):
        assert p["supply"](a[mint]) == p["amount"](a[account], mint, key) == ISSUE
        assert a[mint]["lamports"] == mint_rent and a[account]["lamports"] == token_rent

    def opened(before, after):
        assert before[mint] is None and before[account] is None
        minted(after)
        assert before[key]["lamports"] - after[key]["lamports"] == mint_rent + token_rent + 10_000

    def closed(before, after):
        minted(before)
        assert p["supply"](after[mint]) == 0 and after[account] is None
        assert after[key]["lamports"] - before[key]["lamports"] == token_rent - 5_000

    if not (p["STATE"] / "burn_mint.final").exists():
        p["step"]("burn_mint", [owner, asset], initialize, 4_000_000, opened)
    if (p["STATE"] / "burn_close.final").exists():
        print("Already complete")
        return
    _, _, accounts = p["snapshot"]([mint, account])
    minted(accounts)
    for name, group, err in [("no_remint", issue, [0, {"Custom": 5}]),
                             ("atomic_overburn", excess, [1, {"Custom": 1}])]:
        test = p["step"](name, [owner], group, 0, None, negative={"InstructionError": err})
        output = p["STATE"] / (name + ".simulation")
        if not output.exists():
            p["save"](output, test)
    p["step"]("burn_close", [owner], close, 0, closed)
    p["env"]["status"](key)


if __name__ == "__main__":
    assert sys.argv[1:] in (["--offline"], ["--devnet-once"])
    offline()
    if sys.argv[1] == "--devnet-once":
        devnet()
