"""Offline test, one 40-position native presale + atomic locked DAMM opening."""
from hashlib import sha256
from pathlib import Path
from runpy import run_path

from solders.account import Account
from solders.keypair import Keypair
from solders.rent import Rent
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

HERE = Path(__file__).resolve().parent
api = run_path(str(HERE / "adapter.py"))
PRESALE, DAMM, sdk, instructions = (api[name] for name in ("PRESALE", "DAMM", "sdk", "instructions"))
lab = run_path(str(HERE.parent / "replay/replay.py"))
Market, LiteSVM, pk, SOL = (lab[k] for k in ("Market", "LiteSVM", "pk", "SOL"))
TOKEN, NATIVE = pk(lab["TOKEN"]), pk(lab["NATIVE"])
START = 1_700_000_000
DURATION = 780
END = START + DURATION


class Trial(Market):
    def __init__(self, rate):
        self.vm = vm = LiteSVM()
        assert vm.get_sigverify()
        vm.set_rent(Rent(rate))
        self.rate = rate
        for program in (PRESALE, DAMM):
            image = (lab["ROOT"] / ".local" / f"{program}.so").read_bytes()
            assert sha256(image).hexdigest() == lab["PINS"][str(program)]
            vm.add_program(program, image)
        mint = bytearray(82)
        mint[44:46] = bytes([9, 1])
        self.rent = vm.minimum_balance_for_rent_exemption(len(mint))
        vm.set_account(NATIVE, Account(self.rent, bytes(mint), TOKEN))
        self.signers = {key.pubkey(): key for key in (Keypair() for _ in range(44))}
        self.admin, self.mint, self.base, self.nft, *self.buyers = self.signers
        self.funds = 68_000_000 if rate == 2575 else 170_000_000
        assert isinstance(vm.airdrop(self.admin, self.funds), TransactionMetadata)
        self.max_bytes = 0
        self.accounts = {}
        self.time(START - 90)


def exercise(m, build):
    vm = m.vm
    setup = build("setup")
    keys = {name: pk(value) for name, value in setup["addresses"].items()}
    m.accounts = setup["addresses"]
    rows = [{k:pk(v) for k,v in row.items()} for row in setup["rows"]]
    creator = m.admin

    def run(action, packets):
        tx = instructions(packets)
        required = {creator, *(meta.pubkey for ix in tx for meta in ix.accounts if meta.is_signer)}
        signed = Transaction.new_signed_with_payer(tx, creator, [m.signers[k] for k in required], vm.latest_blockhash())
        signed.verify()
        receipt = m.send(action, packets)
        assert receipt.fee() == len(required) * 5000
        print(action, "bytes", len(bytes(signed)), "fee", receipt.fee(), "CU", receipt.compute_units_consumed(),
              "debit", m.funds - vm.get_balance(creator))

    def request(action, indices=()):
        state = vm.get_account(keys["address"])
        assert state.owner == PRESALE and len(state.data) == 1272
        positions = []
        if action != "admit":
            for i in indices or range(40):
                escrow = vm.get_account(rows[i]["escrow"])
                assert escrow.owner == PRESALE and len(escrow.data) == 200
                positions.append(escrow.data)
        return build(action, state=state.data, now=vm.get_clock().unix_timestamp, indices=indices, escrows=positions)

    run("mint", setup["mint"])
    run("initialize", setup["initialize"])
    m.time(START)
    for i in range(0, 40, 5):
        run("admit", request("admit", range(i, i + 5))["packets"])
        assert vm.get_account(keys["operator"]) is None
        m.time(vm.get_clock().unix_timestamp + 18)
    for i in range(0, 40, 3):
        group = range(i, min(i + 3, 40))
        run("sponsored", request("sponsored", group)["packets"])
        assert m.balance("quoteVault") == 250_000 * group.stop
        m.time(vm.get_clock().unix_timestamp + 18)
    assert m.balance("quoteVault") == 10_000_000
    m.time(END)
    run("open", request("open")["packets"])
    assert m.balance("quoteVault") == m.balance("creatorQuote") == 0
    assert m.balance("tokenBVault") == 10_000_000
    assert m.balance("tokenAVault") == m.balance("baseVault") == 400_000_000 * SOL
    assert m.balance("creatorBase") == 200_000_000 * SOL
    print("rent", {name: [len(acct.data), acct.lamports] for name, key in {**keys, "nft":m.nft}.items()
                   if (acct := vm.get_account(key))})
    m.time(END + 90)
    run("claimSponsored", request("claimSponsored", [0])["packets"])
    check = request("inspect")
    print("claimed", check["claimed"], m.balance(str(rows[0]["base"])))
    print("PASS 40 deposits, atomic opening and claim", m.funds - vm.get_balance(creator))


if __name__ == "__main__":
    m = Trial(2575)
    with sdk(creator=m.admin, mint=m.mint, base=m.base, nft=m.nft, buyers=m.buyers,
             mint_rent=m.rent, start=START, duration=DURATION) as builder:
        exercise(m, builder)
        expected = (400_000_000 * SOL // 40) * 90 // (30 * 86400)
        address = pk(m.accounts["address"])
        post = builder("inspect", state=m.vm.get_account(address).data, now=END + 90,
                       escrows=[m.vm.get_account(pk(row["escrow"])).data for row in builder("setup")["rows"]])
        assert expected == int(post["claimed"]) == m.balance(str(post["rows"][0]["base"]))
        assert expected + m.balance("baseVault") == 400_000_000 * SOL
        assert m.funds - m.vm.get_balance(m.admin) == 60_455_725
        print("PASS exact 90-second partial amount and net debit")
