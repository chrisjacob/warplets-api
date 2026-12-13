"""Local-only signed rehearsal on locked images. Disposable VM fixtures only."""
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from runpy import run_path

from solders.account import Account
from solders.keypair import Keypair
from solders.rent import Rent
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

HERE = Path(__file__).resolve().parent
adapter = run_path(str(HERE / "adapter.py"))
PRESALE, sdk, instructions = (adapter[name] for name in ("PRESALE", "sdk", "instructions"))
lab = run_path(str(HERE.parent / "replay/replay.py"))
Market, LiteSVM, pk, SOL = (lab[k] for k in ("Market", "LiteSVM", "pk", "SOL"))
TOKEN, NATIVE = pk(lab["TOKEN"]), pk(lab["NATIVE"])
START = 1_700_000_000
END = START + 240


class Trial(Market):
    def __init__(self, rate):
        self.vm = vm = LiteSVM()
        assert vm.get_sigverify()
        vm.set_rent(Rent(rate))
        assert vm.minimum_balance_for_rent_exemption(82) == rate * (82 + 128)
        self.rate = rate
        image = (lab["ROOT"] / ".local" / f"{PRESALE}.so").read_bytes()
        assert sha256(image).hexdigest() == lab["PINS"][str(PRESALE)]
        vm.add_program(PRESALE, image)
        mint = bytearray(82)
        mint[44:46] = bytes([9, 1])
        self.rent = vm.minimum_balance_for_rent_exemption(len(mint))
        vm.set_account(NATIVE, Account(self.rent, bytes(mint), TOKEN))
        self.signers = {key.pubkey(): key for key in (Keypair() for _ in range(4))}
        self.admin, self.mint, self.base, self.buyer = self.signers
        for key, amount in [(self.admin, 22_000_000), (self.buyer, 6_000_000)]:
            assert isinstance(vm.airdrop(key, amount), TransactionMetadata)
            assert vm.get_balance(key) == amount
        self.max_bytes = 0
        self.accounts = {}
        self.time(START - 90)


def must_reject(f):
    try:
        f()
    except ValueError:
        return
    raise AssertionError("Unexpected acceptance")


def exercise(m, build, partial):
    vm = m.vm
    setup = build("setup")
    keys = {name: pk(value) for name, value in setup["addresses"].items()}
    m.accounts = setup["addresses"]
    creator, buyer = m.admin, m.buyer
    assert all(vm.get_account(key) is None for key in keys.values())

    def run(action, packets, payer, fee):
        ixs = instructions(packets)
        assert ixs == m.instructions(packets)
        receipt = m.send(action, packets, payer)
        assert receipt.fee() == fee
        print(action, "fee", fee, "CU", receipt.compute_units_consumed(), "max bytes", m.max_bytes)

    def negative(packets, code):
        tx = Transaction.new_signed_with_payer(instructions(packets), buyer, [m.signers[buyer]], vm.latest_blockhash())
        tx.verify()
        result = vm.simulate_transaction(tx)
        assert isinstance(result, FailedTransactionMetadata) and result.err().err.code == code

    def request(action, now=None):
        state = vm.get_account(keys["address"])
        assert state.owner == PRESALE and len(state.data) == 1272
        escrow = vm.get_account(keys["escrow"])
        if action == "admit":
            assert escrow is None
        else:
            assert escrow.owner == PRESALE and len(escrow.data) == 200
        quote = build(action, state=state.data, now=vm.get_clock().unix_timestamp if now is None else now,
                      escrow=escrow.data if escrow else None)
        assert quote["addresses"] == m.accounts
        return quote["packets"]

    def vault(principal, payout):
        assert m.balance("baseVault") == 400_000_000 * SOL and m.balance("creatorBase") == 600_000_000 * SOL
        assert m.balance("quoteVault") == principal and m.balance("buyerQuote") == payout
        for name, quote in (("quoteVault", principal), ("buyerQuote", payout)):
            data = vm.get_account(keys[name])
            if name == "buyerQuote" and not payout:
                assert data is None
                continue
            assert data.owner == TOKEN and len(data.data) == 165 and data.data[:32] == bytes(NATIVE)
            assert data.lamports == vm.minimum_balance_for_rent_exemption(165) + quote
            if name == "buyerQuote":
                assert data.data[32:64] == bytes(buyer)
        assert vm.get_account(keys["creatorQuote"]) is None and vm.get_account(keys["buyerBase"]) is None

    # An altered amount, signing role, address or extra instruction must fail the independent check.
    verify = adapter["verify"]
    changed = deepcopy(setup)
    changed["mint"][0]["keys"][0]["isSigner"] = False
    must_reject(lambda: verify(changed, setup))
    changed = deepcopy(setup)
    changed["initialize"][0]["keys"][5]["pubkey"] = m.accounts["creatorBase"]
    must_reject(lambda: verify(changed, setup))
    changed = deepcopy(setup)
    changed["initialize"].append(setup["mint"][0])
    must_reject(lambda: verify(changed, setup))

    run("mint", setup["mint"], creator, 10_000)
    mint = vm.get_account(m.mint)
    assert mint.owner == TOKEN and len(mint.data) == 82
    assert mint.data[:4] == mint.data[46:50] == bytes(4) and mint.data[44:46] == bytes([9, 1])
    assert int.from_bytes(mint.data[36:44], "little") == m.balance("creatorBase") == 10**18
    run("initialize", setup["initialize"], creator, 10_000)
    vault(0, 0)
    must_reject(lambda: request("admit"))
    m.time(START)
    run("admit", request("admit"), creator, 10_000)
    assert vm.get_account(keys["operator"]) is None
    admin_balance = vm.get_balance(creator)
    # No remaining creator or operator key during funding or either payout.
    m.signers = {buyer: m.signers[buyer]}
    packets = request("deposit")
    bad = deepcopy(packets)
    bad[1]["data"] = b64encode(bytes([2, 0, 0, 0]) + (250_001).to_bytes(8, "little")).decode()
    must_reject(lambda: verify(bad, packets))
    run("deposit", packets, buyer, 5_000)
    vault(250_000, 0)
    must_reject(lambda: request("deposit"))
    m.time(END - 1)
    if partial:
        run("withdraw", request("withdraw"), buyer, 5_000)
        vault(200_000, 50_000)
    action = "refund" if partial else "refundFull"
    must_reject(lambda: request(action))
    # Rehearse a future packet one second early, with no actual state change.
    future = request(action, now=END)
    negative(future, 6014)
    m.time(END if partial else END + 365 * 86400)
    must_reject(lambda: request("withdraw"))
    must_reject(lambda: request("refundFull" if partial else "refund"))
    refund = request(action)
    assert refund == future
    run(action, refund, buyer, 5_000)
    vault(0, 250_000)
    must_reject(lambda: request(action))
    negative(refund, 6022)
    assert not request("inspect" if partial else "inspectFull")
    assert vm.get_balance(creator) == admin_balance and vm.get_account(keys["operator"]) is None
    rent = vm.minimum_balance_for_rent_exemption
    creator_debit = 22_000_000 - admin_balance
    buyer_debit = 6_000_000 - vm.get_balance(buyer)
    assert creator_debit == rent(82) + 3 * rent(165) + rent(1272) + rent(200) + 30_000
    assert buyer_debit == rent(165) + 250_000 + (15_000 if partial else 10_000)
    assert creator_debit + buyer_debit < 30_000_000
    print("PASS", "partial" if partial else "late full", "rent rate", m.rate,
          "creator debit", creator_debit, "buyer debit", buyer_debit,
          "wSOL returned", m.balance("buyerQuote"), "max bytes", m.max_bytes)


if __name__ == "__main__":
    for rate in (6960, 2575):
        for partial in (True, False):
            m = Trial(rate)
            with sdk(creator=m.admin, mint=m.mint, base=m.base, buyer=m.buyer, mint_rent=m.rent, start=START) as api:
                exercise(m, api, partial)
