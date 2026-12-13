"""Unsigned one-time reserve funding for the isolated exact-floor fixture.

The outer driver binds all public roles to its saved test identities, verifies
the exact sale and permanent lock, and supplies fresh chain snapshots. These
three token accounts do not enforce release schedules or beneficiary payments.
"""
from base64 import b64decode, b64encode
from struct import pack
from types import MappingProxyType

from solders.instruction import AccountMeta, Instruction
from solders.pubkey import Pubkey

TOKEN = Pubkey.from_string("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
ASSOCIATED = Pubkey.from_string("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
SYSTEM = Pubkey.default()
WSOL = Pubkey.from_string("So11111111111111111111111111111111111111112")
SUPPLY = 1_000_000_000 * 10**9
AMOUNTS = MappingProxyType(dict(cards=100_000_000 * 10**9, stake=50_000_000 * 10**9, earn=50_000_000 * 10**9))
TOTAL = sum(AMOUNTS.values())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def associated(owner, mint):
    return Pubkey.find_program_address([bytes(owner), bytes(TOKEN), bytes(mint)], ASSOCIATED)[0]


def raw(account, program, size):
    require(isinstance(account, dict) and account.get("executable") is False and account.get("owner") == str(program),
            "Unexpected program or executable")
    require(type(account.get("lamports")) is int and account["lamports"] > 0, "Invalid lamport balance")
    encoded = account.get("data")
    require(isinstance(encoded, list) and len(encoded) == 2 and encoded[1] == "base64"
            and isinstance(encoded[0], str), "Expected base64 account data")
    data = b64decode(encoded[0], validate=True)
    require(len(data) == size and account.get("space", size) == size
            and b64encode(data).decode("ascii") == encoded[0], "Invalid account length or encoding")
    return data


class Allocation:
    """One creator signer and three fresh, distinct, test-only role addresses."""

    def __init__(self, *, creator, mint, owners, rent):
        require(isinstance(owners, dict) and set(owners) == set(AMOUNTS), "Expected Cards, Stake and Earn")
        keys = [creator, mint, *owners.values()]
        require(all(isinstance(k, Pubkey) and k.is_on_curve() and k not in (TOKEN, ASSOCIATED, SYSTEM, WSOL)
                    for k in keys) and len(set(keys)) == 5, "Invalid or overlapping test roles")
        require(type(rent) is int and 0 < rent <= 3_000_000, "Unexpected token account rent")
        self.creator, self.mint, self.rent = creator, mint, rent
        self.owners = MappingProxyType(dict(owners))
        self.source = associated(creator, mint)
        self.atas = MappingProxyType({name: associated(owners[name], mint) for name in AMOUNTS})
        self.keys = (creator, mint, self.source, *self.atas.values())
        require(len(set(self.keys)) == 6, "Aliased account")
        self.debit = 3 * rent + 5_000

    def instructions(self):
        """Three non-idempotent ATA creates and exact TransferChecked pairs. Never split."""
        result = []
        for name, units in AMOUNTS.items():
            owner, dest = self.owners[name], self.atas[name]
            result.append(Instruction(ASSOCIATED, b"", [
                AccountMeta(self.creator, True, True), AccountMeta(dest, False, True),
                AccountMeta(owner, False, False), AccountMeta(self.mint, False, False),
                AccountMeta(SYSTEM, False, False), AccountMeta(TOKEN, False, False)]))
            result.append(Instruction(TOKEN, pack("<BQB", 12, units, 9), [
                AccountMeta(self.source, False, True), AccountMeta(self.mint, False, False),
                AccountMeta(dest, False, True), AccountMeta(self.creator, True, False)]))
        return result

    def _mint(self, state):
        data = raw(state[self.mint], TOKEN, 82)
        # SPL revocation can retain old key bytes behind a zero option tag.
        require(data[:4] == data[46:50] == bytes(4) and data[36:46] == pack("<QBB", SUPPLY, 9, 1),
                "Mint supply, decimals, state or authorities changed")

    def _token(self, account, owner, amount):
        data = raw(account, TOKEN, 165)
        require(data[:72] == bytes(self.mint) + bytes(owner) + pack("<Q", amount),
                "Unexpected token mint, recipient or amount")
        # Initialized, unfrozen classic accounts only. No delegate, wrapped SOL,
        # delegated amount or close authority, including stale nonzero fields.
        require(data[72:] == bytes(36) + b"\x01" + bytes(56), "Unexpected token account controls")

    def _accounts(self, state, funded):
        raw(state[self.creator], SYSTEM, 0)
        source = state[self.source]
        self._token(source, self.creator, 0 if funded else TOTAL)
        require(source["lamports"] >= self.rent, "Source below rent exemption")
        for name, amount in AMOUNTS.items():
            record = state[self.atas[name]]
            if funded:
                self._token(record, self.owners[name], amount)
                require(record["lamports"] == self.rent, "Unexpected reserve rent")
            else:
                require(record is None, "Expected a fresh reserve address")

    def check_before(self, state):
        """Pass a full snapshot including the read-only mint before constructing the transaction."""
        self._mint(state)
        self._accounts(state, False)
        require(state[self.creator]["lamports"] > self.debit, "Insufficient test funding")

    def check_after(self, state):
        """Revalidate all postconditions, including the read-only mint, at finality."""
        self._mint(state)
        self._accounts(state, True)

    def verify(self, old, new):
        """proof.step supplies writable accounts only, both for simulation and finalized checks."""
        writable = set(self.keys) - {self.mint}
        require(set(old) == set(new) and set(old) in (writable, set(self.keys)), "Unexpected write set")
        if self.mint in old:
            self._mint(old)
            self._mint(new)
            require(old[self.mint] == new[self.mint], "Mint changed")
        self._accounts(old, False)
        self._accounts(new, True)
        require(new[self.source]["lamports"] == old[self.source]["lamports"], "Source rent changed")
        require(old[self.creator]["lamports"] - new[self.creator]["lamports"] == self.debit,
                "Unexpected payer debit")
