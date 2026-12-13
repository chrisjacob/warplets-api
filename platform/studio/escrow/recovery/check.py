"""Offline recovery-only exercise. No RPC, outside keys, program deploy or live dates."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
from struct import pack, unpack
from subprocess import check_output
import json
import sys

import solders
from solders.account import Account
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import ID as SYSTEM, transfer, TransferParams
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use the isolated pinned lab with assertions enabled")

HERE = Path(__file__).resolve().parent
IMAGE = sys.stdin.buffer.read(27_209)
DIGEST = sha256(IMAGE).hexdigest()
if DIGEST != "45bb28064f3f3524c5c592c07570ea57957f0ded248b823dc6566039f1c22ced":
    raise RuntimeError(f"Unexpected program digest {DIGEST}. Use verify.mjs")
PROGRAM = Pubkey.from_bytes(sha256(b"10X synthetic recovery exercise v1").digest())
OPEN, DEADLINE, GRACE, SOL = 1_704_067_200, 1_735_689_600, 3_600, 10**9
NOTICE = OPEN + 3 * 86_400
SALE, BID = b"LABSALE1", b"LABBID01"
TOTALS = Counter()


def addr(*seeds):
    return Pubkey.find_program_address(seeds, PROGRAM)[0]


def meta(key, write=False, sign=False):
    return AccountMeta(key, sign, write)


class Lab:
    def __init__(self):
        self.vm = vm = LiteSVM()
        assert vm.get_sigverify()
        vm.add_program(PROGRAM, IMAGE)
        assert vm.get_account(PROGRAM).executable
        self.time(OPEN - 1)
        self.admin, self.payer = self.wallet(4), self.wallet(4)
        self.key = self.admin.pubkey()
        self.sale = addr(SALE, bytes(PROGRAM), bytes(self.key))
        self.rent = vm.minimum_balance_for_rent_exemption(80)
        self.bid_rent = vm.minimum_balance_for_rent_exemption(24)
        self.send(self.admin, self.init())
        assert self.state() == (0, 0, 0, 0, 0)
        assert vm.get_balance(self.sale) == self.rent

    def wallet(self, sol=103):
        key = Keypair()
        assert isinstance(self.vm.airdrop(key.pubkey(), sol * SOL), TransactionMetadata)
        return key

    def time(self, now):
        clock = self.vm.get_clock()
        assert clock.unix_timestamp <= now
        clock.unix_timestamp = now
        clock.slot += 1
        self.vm.set_clock(clock)

    def state(self):
        account = self.vm.get_account(self.sale)
        assert account.owner == PROGRAM and account.data[:8] == SALE
        assert account.data[8:40] == bytes(self.key)
        return unpack("<5Q", account.data[40:])

    def bid(self, owner):
        return addr(BID, bytes(self.sale), bytes(owner))

    def position(self, owner):
        account = self.vm.get_account(self.bid(owner))
        assert account.owner == PROGRAM and account.data[:8] == BID
        return unpack("<2Q", account.data[8:])

    def init(self):
        return Instruction(PROGRAM, bytes([0]), [meta(self.key, True, True), meta(self.sale, True), meta(SYSTEM)])

    def admit(self, owner, admin=None):
        return Instruction(PROGRAM, bytes([1]), [meta(admin or self.key, True, True), meta(self.sale),
                           meta(owner), meta(self.bid(owner), True), meta(SYSTEM)])

    def change(self, owner, seq, amount, deposit=True):
        accounts = [meta(owner, True, True), meta(self.sale, True), meta(self.bid(owner), True)]
        if deposit:
            accounts.append(meta(SYSTEM))
        return Instruction(PROGRAM, pack("<BQQ", 2 if deposit else 3, seq, amount), accounts)

    def close(self, admin=None):
        return Instruction(PROGRAM, bytes([4]), [meta(admin or self.key, False, True), meta(self.sale, True)])

    def refund(self, owner, destination=None):
        return Instruction(PROGRAM, bytes([5]), [meta(destination or owner, True),
                           meta(self.sale, True), meta(self.bid(owner), True)])

    def send(self, signer, *ixs, reject=None):
        payer = signer.pubkey()
        vm = self.vm
        vm.expire_blockhash()
        tx = Transaction.new_signed_with_payer(ixs, payer, [signer], vm.latest_blockhash())
        tx.verify()
        assert len(bytes(tx)) <= 1232
        assert tx.message.account_keys[:tx.message.header.num_required_signatures] == [payer]
        keys = {payer} | {m.pubkey for ix in ixs for m in ix.accounts if m.is_writable}
        before = {key: vm.get_account(key) for key in keys}
        result = vm.send_transaction(tx)
        failed = isinstance(result, FailedTransactionMetadata)
        receipt = result.meta() if failed else result
        assert receipt.signature() == tx.signatures[0]
        fee = receipt.fee()
        assert fee > 0
        if reject is None:
            assert not failed, (result.err(), receipt.logs())
            TOTALS["landed"] += 1
        else:
            assert failed, "Expected rejection"
            if isinstance(reject, int):
                assert result.err().err.code == reject, result.err()
            else:
                assert reject in str(result.err()), result.err()
            for key, original in before.items():
                if key == payer:
                    original = Account(original.lamports - fee, original.data, original.owner,
                                       original.executable, original.rent_epoch)
                assert vm.get_account(key) == original
            TOTALS["rejected"] += 1
        TOTALS["maxCu"] = max(TOTALS["maxCu"], receipt.compute_units_consumed())
        TOTALS["fees"] += fee
        return fee

    def register(self, owner):
        before = self.vm.get_balance(owner)
        self.send(self.admin, self.admit(owner))
        assert self.position(owner) == (0, 0)
        assert self.vm.get_balance(owner) == before
        assert self.vm.get_balance(self.bid(owner)) == self.bid_rent

    def fund(self, signer, seq, amount, deposit=True):
        key = signer.pubkey()
        bid, original = self.position(key)
        assert original == seq
        before = self.vm.get_balance(key)
        vault = self.vm.get_balance(self.sale)
        delta = amount if deposit else -amount
        fee = self.send(signer, self.change(key, seq, amount, deposit))
        assert self.position(key) == (bid + delta, seq + 1)
        assert self.vm.get_balance(self.sale) == vault + delta
        assert self.vm.get_balance(key) == before - delta - fee

    def recover(self, signer, owner, amount):
        before = self.vm.get_balance(owner)
        vault = self.vm.get_balance(self.sale)
        original, seq = self.position(owner)
        assert original == amount > 0
        fee = self.send(signer, self.refund(owner))
        personal = signer.pubkey() == owner
        assert self.vm.get_balance(owner) == before + amount - (fee if personal else 0)
        assert self.vm.get_balance(self.sale) == vault - amount
        assert self.position(owner) == (0, seq)
        TOTALS["self" if personal else "sponsored"] += 1
        return amount


def basic():
    lab = Lab()
    user = lab.wallet()
    key = user.pubkey()
    lab.register(key)
    lab.time(OPEN)
    lab.fund(user, 0, SOL)
    lab.fund(user, 1, SOL // 10, False)
    lab.time(DEADLINE)
    lab.recover(user, key, 9 * SOL // 10)
    assert lab.state() == (0, 9 * SOL // 10, 1, 0, 9 * SOL // 10)
    lab.send(lab.payer, lab.refund(key), reject=5)
    print("PASS direct recovery and duplicate protection")


def boundaries():
    lab = Lab()
    wallet, other = lab.wallet(), lab.wallet()
    key, second = wallet.pubkey(), other.pubkey()
    vm = lab.vm
    lab.send(other, lab.admit(key, second), reject="InvalidAccountData")
    lab.register(key)
    lab.send(lab.admin, lab.admit(key), reject="AccountAlreadyInitialized")
    lab.send(wallet, lab.change(key, 0, SOL), reject=1)
    lab.time(OPEN)
    lab.send(wallet, lab.change(key, 0, 0), reject=2)
    lab.send(wallet, lab.change(key, 0, SOL // 10 - 1), reject=2)
    for deposit in (True, False):
        ix = lab.change(key, 0, SOL, deposit)
        # A sponsor cannot create or alter a commitment without the buyer.
        unsigned = Instruction(PROGRAM, ix.data, [meta(key, True), *ix.accounts[1:]])
        lab.send(other, unsigned, reject="MissingRequiredSignature")
        lab.send(wallet, Instruction(PROGRAM, ix.data + bytes(1), ix.accounts),
                 reject="InvalidInstructionData")
        lab.send(wallet, Instruction(PROGRAM, ix.data, [*ix.accounts, meta(second)]),
                 reject="InvalidInstructionData")
    lab.send(wallet, lab.change(key, 0, 100 * SOL + 1), reject=2)
    lab.send(wallet, lab.change(key, 0, SOL), lab.change(key, 0, SOL), reject=3)
    assert lab.position(key) == (0, 0)
    lab.fund(wallet, 0, 100 * SOL)
    lab.send(wallet, lab.change(key, 1, 1), reject=2)
    lab.send(wallet, lab.change(key, 1, 100 * SOL - 1, False), reject=2)
    lab.fund(wallet, 1, 100 * SOL, False)
    lab.send(wallet, lab.change(key, 0, SOL), reject=3)
    assert lab.state() == (0, 0, 0, 0, 0)
    # The sale is still open after 365 elapsed days in this leap-year fixture.
    lab.time(OPEN + 365 * 86_400)
    lab.fund(wallet, 2, SOL)
    # Admission expansion after funding. Extra SOL given directly to either
    # address stays distinct from the buyer's entitlement and cannot block it.
    gift = 2 * lab.bid_rent
    for destination in [lab.sale, lab.bid(second)]:
        lab.send(lab.payer, transfer(TransferParams(from_pubkey=lab.payer.pubkey(),
                                                   to_pubkey=destination, lamports=gift)))
    lab.send(lab.admin, lab.admit(second))
    assert lab.position(second) == (0, 0) and vm.get_balance(lab.bid(second)) == gift
    lab.fund(other, 0, SOL)
    assert lab.state() == (0, 2 * SOL, 2, 2 * SOL, 0)
    lab.send(lab.admin, lab.close(), reject=2)
    lab.time(DEADLINE)
    lab.send(lab.admin, lab.init(), reject=1)
    lab.send(lab.admin, lab.admit(lab.payer.pubkey()), reject=1)
    lab.send(wallet, lab.change(key, 3, SOL, False), reject=1)
    lab.send(other, lab.refund(key, second), reject="InvalidAccountData")
    lab.send(other, lab.refund(second), lab.refund(second), reject=5)
    assert lab.state() == (0, 2 * SOL, 2, 2 * SOL, 0)
    lab.recover(wallet, key, SOL)
    lab.recover(lab.payer, second, SOL)
    assert vm.get_balance(lab.sale) == lab.rent + gift
    assert lab.state() == (0, 2 * SOL, 2, 0, 2 * SOL)
    print("PASS bounds, sequencing, rollback, expansion, prefunding, wrong destination and 366-day cutoff")


def examples():
    # Independent of the simulated state machine. Only consume the original
    # synthetic integer inputs and verify the reference hash for comparisons.
    out = check_output(["node", "--no-addons", "--input-type=module", "-e",
                        "import {examples} from './cases.mjs';console.log(JSON.stringify(await examples()))"],
                       cwd=HERE.parents[1] / "settlement")
    records = json.loads(out)
    assert sha256(records["inputs"].encode()).hexdigest() == (
        "e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b")
    assert sha256(records["expected"].encode()).hexdigest() == (
        "630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e")
    groups = {}
    sources = records["inputs"].splitlines()[1:]
    targets = records["expected"].splitlines()[1:]
    assert len(sources) == 379
    for source, target in zip(sources, targets, strict=True):
        name, wallet, gross, withdrawn, eligible = source.split("\t")
        expected_name, subject, accepted, refund, _ = target.split("\t")
        assert (name, wallet) == (expected_name, subject)
        assert int(gross) - int(withdrawn) == int(accepted) + int(refund)
        groups.setdefault(name, []).append((int(gross), int(withdrawn), eligible == "1", int(accepted)))
    return groups


def book(name, rows, manual):
    lab = Lab()
    buyers = [lab.wallet() for _ in rows]
    for key in buyers:
        lab.register(key.pubkey())
    lab.time(OPEN)
    gross, exits, eligible, approved = zip(*rows)
    for owner, amount in zip(buyers, gross, strict=True):
        lab.fund(owner, 0, amount)
    net = [g - w for g, w in zip(gross, exits, strict=True)]
    total, count, cover = sum(net), sum(x > 0 for x in net), sum(min(SOL, x) for x in net)
    viable = cover >= 40 * SOL and count >= 40
    # The regular lostAccess book deliberately violates the founding-only
    # assumption. Assert and expose the decision mismatch. Never permit release.
    assert all(eligible) == (name != "lostAccess")
    assert (viable != bool(sum(approved))) == (name == "lostAccess")
    lab.time(NOTICE - 1 if manual else DEADLINE - 1)
    for owner, amount in zip(buyers, exits, strict=True):
        if amount:
            lab.fund(owner, 1, amount, False)
    assert lab.state() == (0, cover, count, total, 0)
    assert lab.vm.get_balance(lab.sale) == lab.rent + total
    if manual:
        lab.send(lab.admin, lab.close(), reject=2)
        lab.time(NOTICE)
        lab.send(lab.payer, lab.close(lab.payer.pubkey()), reject="InvalidAccountData")
        lab.send(lab.admin, lab.close(), reject=None if viable else 2)
    # No creator signing capability is retained after this point.
    lab.admin = None
    close = NOTICE if manual and viable else DEADLINE
    if not manual or not viable:
        lab.time(DEADLINE - 1)
        lab.send(lab.payer, lab.refund(buyers[0].pubkey()), reject=4)
        lab.time(DEADLINE)
    frozen = (close if manual and viable else 0, cover, count)
    assert lab.state() == (*frozen, total, 0)
    lab.send(buyers[0], lab.change(buyers[0].pubkey(), 1, SOL), reject=1)
    lab.send(buyers[0], lab.change(buyers[0].pubkey(), 1, SOL, False), reject=1)
    if viable:
        lab.send(lab.payer, lab.refund(buyers[0].pubkey()), reject=4)
        lab.time(close + GRACE - 1)
        lab.send(buyers[0], lab.refund(buyers[0].pubkey()), reject=4)
        lab.time(close + GRACE)
    # No website, position list, certificate or server-provided amounts enter
    # the refund instruction. Test every buyer directly in the deadline pass.
    returned = 0
    for i, (buyer, amount) in enumerate(zip(buyers, net, strict=True)):
        if i + 1 == count:
            lab.time(close + 365 * 86_400)
        destination = buyer.pubkey()
        returned += lab.recover(lab.payer if manual else buyer, destination, amount)
        assert lab.state() == (*frozen, total - returned, returned)
        assert lab.vm.get_balance(lab.sale) == lab.rent + total - returned
        assert lab.vm.get_balance(lab.bid(destination)) == lab.bid_rent
    lab.send(lab.payer, lab.refund(buyers[-1].pubkey()), reject=5)
    assert returned == total
    print(name, "notice" if manual else "deadline", "viable", viable,
          "reference", bool(sum(approved)), "recovered", returned, "rent", lab.rent + count * lab.bid_rent)
    return returned


if __name__ == "__main__":
    print("Offline fixture", PROGRAM, "SHA-256", DIGEST)
    basic()
    boundaries()
    TOTALS.clear()
    inputs = examples()
    assert len(inputs) == 8
    for manual in [False, True]:
        returned = sum(book(name, rows, manual) for name, rows in inputs.items())
        assert returned == sum(g - x for rows in inputs.values() for g, x, *_ in rows)
        print("Recovered lamports across separate books", returned)
    assert TOTALS["self"] == TOTALS["sponsored"] == 379
    print("PASS recovery only, including one deliberate eligibility mismatch", dict(TOTALS))
