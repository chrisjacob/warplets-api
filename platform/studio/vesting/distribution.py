"""Offline-only Rewards runner on an existing synthetic LiteSVM mint."""
from copy import deepcopy
from hashlib import sha256
import json
from pathlib import Path
from struct import pack
from subprocess import run

import solders
from solders.compute_budget import set_compute_unit_limit
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.pubkey import Pubkey
from solders.system_program import ID as SYSTEM
from solders.token import ID as TOKEN
from solders.token.state import Mint, TokenAccount
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with assertions enabled")

HERE = Path(__file__).resolve().parent
PROGRAM = Pubkey.from_string("REWArDioXgQJ2fZKkfu9LCLjQfRwYWVVfsvcsR5hoXi")
ASSOCIATED = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
PERIOD = 30 * 86400
PRESALE = 400_000_000 * 10**9
CLAWBACK = 2**63 - 1


def pda(label, *addresses):
    return Pubkey.find_program_address([label, *map(bytes, addresses)], PROGRAM)


def ata(mint, wallet):
    return Pubkey.find_program_address([bytes(wallet), bytes(TOKEN), bytes(mint)], ASSOCIATED)[0]


def meta(address, writable=False, signer=False):
    return AccountMeta(address, signer, writable)


def account(admin, mint, wallet):
    return Instruction(ASSOCIATED, bytes([1]), [meta(admin, True, True), meta(ata(mint, wallet), True),
                                               meta(wallet), meta(mint), meta(SYSTEM), meta(TOKEN)])


def pin_programs(vm):
    assert vm.get_sigverify()
    token_data = vm.get_account(Pubkey.from_bytes(vm.get_account(TOKEN).data[4:36])).data
    assert sha256(token_data[45:]).hexdigest() == "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc"
    prior = HERE.parent / "claims"
    binary = (prior / ".local" / f"{PROGRAM}.so").read_bytes()
    assert sha256(binary).hexdigest() == json.loads((prior / "pins.json").read_text())[str(PROGRAM)]
    assert vm.get_account(PROGRAM) is None, "Use a fresh VM without an existing Rewards deployment"
    vm.add_program(PROGRAM, binary)


def send(vm, ixs, payer, signers, failure=None):
    vm.expire_blockhash()
    required = {payer, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_signer)}
    tx = Transaction.new_signed_with_payer(ixs, payer, [signers[key] for key in required], vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232
    result = vm.send_transaction(tx)
    if isinstance(result, FailedTransactionMetadata):
        assert failure and failure in str(result.err()), (result.err(), result.meta().logs())
    else:
        assert failure is None and result.signature() == tx.signatures[0]
    return tx, result


class Distribution:
    def __init__(self, vm, admin_keypair, mint_pubkey, beneficiary_keypairs, plan, expected_supply, *, seed_key=None):
        self.vm, self.admin, self.mint = vm, admin_keypair.pubkey(), mint_pubkey
        self.expected_supply = expected_supply
        self.start, self.end, self.total = plan["start"], plan["end"], int(plan["total"])
        assert plan["program"] == str(PROGRAM) and self.total == PRESALE
        assert self.start >= plan["close"] and self.end == self.start + PERIOD
        self.root = bytes.fromhex(plan["root"])
        assert len(self.root) == 32
        pairs = list(beneficiary_keypairs)
        self.wallets = [key.pubkey() for key in pairs]
        self.leaves = {Pubkey.from_string(row["wallet"]): deepcopy(row) for row in plan["leaves"]}
        assert len(self.wallets) == len(self.leaves) == len(plan["leaves"])
        assert set(self.wallets) == set(self.leaves) and self.admin not in self.leaves
        assert 6 <= plan["depth"] <= 14 and 40 <= len(self.wallets) <= 2**plan["depth"]
        for wallet, row in self.leaves.items():
            amount = int(row["amount"])
            assert 0 < amount <= PRESALE // 40
            assert bytes.fromhex(row["payload"]) == bytes(wallet) + pack("<QBqq", amount, 1, self.start, self.end)
            assert len(row["proof"]) == plan["depth"]
        assert sum(int(row["amount"]) for row in self.leaves.values()) == self.total
        # Only public plan fields cross the process boundary. Recompute the
        # Keccak paths before the first movement, even for unclaimed leaves.
        run(["node", "--no-addons", "tree.mjs"], cwd=HERE, input=json.dumps(plan).encode(), check=True)
        self._supply()
        self.initial = self.amount(self.admin)
        assert self.initial >= self.total
        pin_programs(vm)
        seed = Keypair() if seed_key is None else seed_key
        self.seed = seed.pubkey()
        assert self.seed not in (self.admin, self.mint) and self.seed not in self.leaves
        self._signers = {key.pubkey(): key for key in [admin_keypair, seed, *pairs]}
        self.dist, self.bump = pda(b"merkle_distribution", self.mint, self.admin, self.seed)
        self.vault = ata(self.mint, self.dist)
        self.events = [meta(pda(b"event_authority")[0]), meta(PROGRAM)]
        self.claims, self.sizes, self.costs = [], [], []

    def _supply(self):
        raw = self.vm.get_account(self.mint)
        assert raw.owner == TOKEN
        mint = Mint.from_bytes(raw.data)
        assert mint.supply == self.expected_supply and mint.decimals == 9 and mint.is_initialized
        assert mint.mint_authority is None and mint.freeze_authority is None

    def create_accounts(self):
        for wallet in self.wallets:
            send(self.vm, [account(self.admin, self.mint, wallet)], self.admin, self._signers)
            assert self.amount(wallet) == 0

    def amount(self, wallet_pubkey):
        raw = self.vm.get_account(ata(self.mint, wallet_pubkey))
        assert raw.owner == TOKEN
        token = TokenAccount.from_bytes(raw.data)
        assert token.mint == self.mint and token.owner == wallet_pubkey and token.delegate is None
        return token.amount

    def funding_instruction(self, deposit):
        assert self.amount(self.admin) == self.initial
        assert self.vm.get_account(self.dist) is None and self.vm.get_account(self.vault) is None
        data = pack("<BBBQ", 5, self.bump, 0, deposit) + self.root + pack("<Qq", self.total, CLAWBACK)
        return Instruction(PROGRAM, data, [
            meta(self.admin, True, True), meta(self.admin, False, True), meta(self.seed, False, True),
            meta(self.dist, True), meta(self.mint), meta(self.vault, True), meta(ata(self.mint, self.admin), True),
            meta(SYSTEM), meta(TOKEN), meta(ASSOCIATED), *self.events])

    def fund(self, deposit, failure=None):
        ix = self.funding_instruction(deposit)
        send(self.vm, [ix], self.admin, self._signers, failure)
        self._supply()
        if failure:
            assert self.amount(self.admin) == self.initial
            assert self.vm.get_account(self.dist) is None and self.vm.get_account(self.vault) is None
        else:
            assert deposit == self.total and self.amount(self.dist) == self.total
            assert self.amount(self.admin) == self.initial - self.total

    def _claim(self, wallet, requested, leaf_for=None, destination=None, when=None, signed=True):
        row = self.leaves[leaf_for or wallet]
        when = self.start if when is None else when
        claim_id, claim_bump = pda(b"merkle_claim", self.dist, wallet)
        marker = pda(b"revocation", self.dist, wallet)[0]
        proof = row["proof"]
        data = pack("<BBQQBqqI", 6, claim_bump, int(row["amount"]), requested, 1, when, when + PERIOD, len(proof))
        return Instruction(PROGRAM, data + bytes.fromhex("".join(proof)), [
            meta(wallet if signed else self.admin, True, True), meta(wallet, False, signed),
            meta(self.dist, True), meta(claim_id, True), meta(marker), meta(self.mint), meta(self.vault, True),
            meta(ata(self.mint, destination or wallet), True), meta(SYSTEM), meta(TOKEN), *self.events])

    def snapshot(self, wallet_pubkey):
        assert wallet_pubkey in self.leaves
        self._supply()
        distribution = self.vm.get_account(self.dist)
        raw = distribution.data
        assert distribution.owner == PROGRAM and len(raw) == 162
        assert raw[:10] == bytes([2, 1, self.bump, 0]) + bytes(6)
        assert raw[10:138] == bytes(self.admin) + bytes(self.mint) + bytes(self.seed) + self.root
        assert raw[138:146] == pack("<Q", self.total) and raw[154:] == pack("<q", CLAWBACK)
        paid = int.from_bytes(raw[146:154], "little")
        assert paid == self.total - self.amount(self.dist)
        claim_id, claim_bump = pda(b"merkle_claim", self.dist, wallet_pubkey)
        receipt = self.vm.get_account(claim_id)
        claimed = self.amount(wallet_pubkey)
        if receipt is None:
            assert claimed == 0
        else:
            assert receipt.owner == PROGRAM and claimed > 0
            assert receipt.data == bytes([3, 1, claim_bump]) + bytes(7) + pack("<Q", claimed)
        return claimed, paid

    def attempt(self, wallet_pubkey, at, requested, failure=None, rollback=False, **options):
        wallet = wallet_pubkey
        clock = self.vm.get_clock()
        assert at >= clock.unix_timestamp, "Cannot rewind the shared VM clock"
        clock.unix_timestamp = at
        self.vm.set_clock(clock)
        before = self.snapshot(wallet)
        allocation = int(self.leaves[wallet]["amount"])
        vested = allocation * min(max(at - self.start, 0), PERIOD) // PERIOD
        delta = requested or vested - before[0]  # Zero requests all currently available units.
        instructions = [set_compute_unit_limit(900_000), self._claim(wallet, requested, **options)]
        if rollback:
            # A second depth-14 claim would exceed the wire limit. Instead,
            # exceed the post-claim balance by one unit in a checked transfer.
            instructions.append(Instruction(TOKEN, pack("<BQB", 12, before[0] + delta + 1, 9), [
                meta(ata(self.mint, wallet), True), meta(self.mint), meta(ata(self.mint, self.admin), True),
                meta(wallet, False, True)]))
        payer = wallet if options.get("signed", True) else self.admin
        tx, result = send(self.vm, instructions, payer, self._signers, failure)
        if failure:
            assert self.snapshot(wallet) == before
            return
        self.sizes.append(len(bytes(tx)))
        self.costs.append(result.compute_units_consumed())
        duplicate = self.vm.send_transaction(tx)
        assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
        claimed, paid = self.snapshot(wallet)
        assert 0 < delta == claimed - before[0] == paid - before[1] and claimed <= vested
        self.claims.append(dict(signature=str(tx.signatures[0]), wallet=str(wallet), at=at, amount=str(delta),
                                claimed=str(claimed), distributionPaid=str(paid), balance=str(self.total - paid)))
