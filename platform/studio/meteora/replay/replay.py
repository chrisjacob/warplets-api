"""Offline business acceptance tests on pinned public program images in LiteSVM."""
from base64 import b64decode, b64encode
from hashlib import sha256
import json
from pathlib import Path
from subprocess import Popen, PIPE

import solders
from solders.account import Account
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__ or solders.__version__ != "0.29.0":
    raise RuntimeError("Use solders 0.29.0 with Python assertions enabled")

ROOT = Path(__file__).resolve().parent
PINS = json.loads((ROOT / "pins.json").read_text())
TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
NATIVE = "So11111111111111111111111111111111111111112"
SOL = 10**9
DAY = 86400
START = 1_700_000_000
END = START + 2 * DAY
ALLOCATION = 400_000_000 * SOL
pk = Pubkey.from_string


class Market:
    def __init__(self, codec, funds, setup_at=START - 10):
        self.codec = codec
        self.vm = LiteSVM()
        assert self.vm.get_sigverify()
        self.max_bytes = 0
        for address, digest in PINS.items():
            binary = (ROOT / ".local" / f"{address}.so").read_bytes()
            assert sha256(binary).hexdigest() == digest, "Unpinned local image"
            self.vm.add_program(pk(address), binary)
        # LiteSVM includes the token program but omits the classic wSOL mint.
        # Standard initialized mint layout, 9 decimals and no authorities.
        mint_data = bytearray(82)
        mint_data[44:46] = bytes([9, 1])
        rent = self.vm.minimum_balance_for_rent_exemption(82)
        self.vm.set_account(pk(NATIVE), Account(rent, bytes(mint_data), pk(TOKEN)))
        # No keypair leaves this process. All balances exist only in the VM.
        signers = [Keypair() for _ in range(5 + len(funds))]
        self.signers = {k.pubkey(): k for k in signers}
        self.admin, self.mint, _, _, _, *self.buyers = self.signers
        for wallet in [self.admin, *self.buyers]:
            self.vm.airdrop(wallet, 200 * SOL)
            assert self.vm.get_balance(wallet) == 200 * SOL
        self.time(setup_at)
        self.input = dict(start=START, end=END, keys=list(map(str, self.signers)), rent=rent, funds=funds)
        self.accounts = self.build("mint")
        self.send("issue synthetic supply", self.accounts["setup"])
        mint = self.vm.get_account(self.mint).data
        assert int.from_bytes(mint[36:44], "little") == 10**18
        assert mint[:4] == mint[46:50] == bytes(4)
        assert self.balance("creatorBase") == 10**18
        self.input["mints"] = [self.encoded(self.mint), self.encoded(pk(NATIVE))]

    def encoded(self, key):
        return b64encode(self.vm.get_account(key).data).decode()

    def build(self, action, **extra):
        data = dict(self.input, action=action, now=self.vm.get_clock().unix_timestamp, **extra)
        self.codec.stdin.write(json.dumps(data) + "\n")
        self.codec.stdin.flush()
        line = self.codec.stdout.readline()
        if not line:
            raise RuntimeError(f"Local SDK builder stopped at {action}")
        return json.loads(line)

    def time(self, second):
        clock = self.vm.get_clock()
        assert second >= clock.unix_timestamp
        clock.unix_timestamp = second
        self.vm.set_clock(clock)

    def balance(self, name):
        account = self.vm.get_account(pk(self.accounts.get(name, name)))
        if account is None:
            return 0
        assert account.owner == pk(TOKEN)
        return int.from_bytes(account.data[64:72], "little")

    @staticmethod
    def instructions(packets):
        instructions = []
        for packet in packets:
            metas = [AccountMeta(pk(k["pubkey"]), k["isSigner"], k["isWritable"]) for k in packet["keys"]]
            instructions.append(Instruction(pk(packet["program"]), b64decode(packet["data"]), metas))
        return instructions

    def send(self, label, packets, payer=None, error=None):
        payer = payer or self.admin
        instructions = self.instructions(packets)
        required = {payer, *(m.pubkey for ix in instructions for m in ix.accounts if m.is_signer)}
        tx = Transaction.new_signed_with_payer(instructions, payer, [self.signers[p] for p in required],
                                                self.vm.latest_blockhash())
        size = len(bytes(tx))
        assert size <= 1232, (label, size)
        self.max_bytes = max(size, self.max_bytes)
        result = self.vm.send_transaction(tx)
        if isinstance(result, FailedTransactionMetadata):
            logs = "\n".join(result.meta().logs())
            if not error or error not in logs:
                raise RuntimeError(f"{label} failed: {result.err()}\n{logs}")
            print(label, "rejected", error)
        else:
            assert not error, f"{label} unexpectedly accepted"
        self.vm.expire_blockhash()
        return result

    def setup_sale(self, check_terms=False):
        packets = self.build("initialize")
        if check_terms:
            for field, error in [("year", "InvalidPresaleInfo"), ("minTen", "InvalidBuyerCapRange")]:
                self.send(field, packets[field], error=error)
                assert self.vm.get_account(pk(self.accounts["address"])) is None
                assert self.balance("creatorBase") == 10**18
        self.send("48h prorata", packets["regular"])
        assert self.balance("creatorBase") == 10**18 - ALLOCATION
        assert self.balance("baseVault") == ALLOCATION
        self.time(START)
        actions = self.build("buyers", state=self.encoded(pk(self.accounts["address"])))
        self.send("allow operator", actions["operator"])
        return actions


def failed_sale(codec):
    market = Market(codec, [SOL])
    actions = market.setup_sale(check_terms=True)
    buyer = market.buyers[0]
    row = actions["rows"][0]
    market.send("admit", row["approve"], buyer)
    market.send("small", actions["small"], buyer)
    assert market.balance("quoteVault") == SOL // 100
    market.send("withdraw", actions["withdraw"], buyer)
    assert market.balance("quoteVault") == 0
    assert market.balance(row["quote"]) == SOL // 100
    market.send("deposit", row["fund"], buyer)
    assert market.balance("quoteVault") == SOL
    assert market.vm.get_account(pk(row["quote"])) is None
    market.time(END)
    market.send("failed refund", row["refund"], buyer)
    assert market.balance(row["quote"]) == SOL
    assert market.balance("quoteVault") == 0
    market.send("repeat refund", row["refund"], buyer, "RemainingQuoteAlreadyWithdrawn")
    recover = market.build("creator", state=market.encoded(pk(market.accounts["address"])))
    assert int(recover["expectedAccepted"]) == int(recover["expectedFirstTokens"]) == 0
    market.send("recover inventory", recover["withdraw"])
    assert market.balance("creatorBase") == 10**18
    print("PASS failed sale, max bytes", market.max_bytes)


def completed_sale(codec, mixed):
    funds = ([100] * 10 + [1] * 90) if mixed else [40]
    market = Market(codec, [n * SOL for n in funds])
    actions = market.setup_sale()
    first = actions["rows"][0]
    buyer = market.buyers[0]
    for index, (wallet, row) in enumerate(zip(market.buyers, actions["rows"], strict=True)):
        if index == 4:
            # Continue curated expansion after the nominal upper cap is reached.
            assert market.balance("quoteVault") == 400 * SOL
            market.time(START + 3600)
        market.send("new escrow", row["approve"], wallet)
        if not mixed:
            market.send("remove operator", actions["revoke"])
        market.send("commit", row["fund"], wallet)
        if mixed and index == 0:
            market.send("personal cap", actions["small"], buyer, "ZeroTokenAmount")
            assert market.balance("quoteVault") == 100 * SOL
    total = sum(funds)
    assert market.balance("quoteVault") == total * SOL
    market.time(END)
    creator = market.build("creator", state=market.encoded(pk(market.accounts["address"])))
    assert int(creator["total"]) == total * SOL and creator["close"] == END
    market.send("creator withdrawal", creator["withdraw"])
    accepted = min(total, 400)
    assert market.balance("creatorQuote") == accepted * SOL
    expected = int(creator["expectedAccepted"])
    assert expected == (120 * SOL if mixed else 0) and expected < accepted * SOL
    if mixed:
        for wallet, row, amount in zip(market.buyers, actions["rows"], funds, strict=True):
            market.send("overflow refund", row["refund"], wallet)
            assert market.balance(row["quote"]) == (total - accepted) * SOL * amount // total
        refund_dust = market.balance("quoteVault")
        assert refund_dust == 90
        print("Refund residual", refund_dust, "lamports")
    assert market.balance(first["base"]) == 0
    market.time(END + DAY * 15)
    market.send("halfway, no public pool", first["claim"], buyer)
    assert market.balance(first["base"]) == ALLOCATION * funds[0] // (2 * total)
    market.time(END + DAY * 30)
    for wallet, row, amount in zip(market.buyers, actions["rows"], funds, strict=True):
        market.send("vested", row["claim"], wallet)
        assert market.balance(row["base"]) == ALLOCATION * amount // total
    token_dust = market.balance("baseVault")
    assert token_dust == ALLOCATION - sum(ALLOCATION * n // total for n in funds)
    first_tokens = market.balance(first["base"])
    assert first_tokens > 10_000_000 * SOL
    expected_tokens = int(creator["expectedFirstTokens"])
    assert expected_tokens == (10_000_000 * SOL if mixed else 0)
    print("Studio expected accepted SOL", expected // SOL, "first buyer units", expected_tokens)
    print("PASS", len(funds), "participants, accepted SOL", accepted, "first buyer units", first_tokens,
          "token dust", token_dust, "max bytes", market.max_bytes)


def pool_replay(codec):
    market = Market(codec, [0])
    trader = market.buyers[0]
    ops = market.build("pool")
    market.send("insufficient token inventory", ops["underfunded"], trader, "insufficient funds")
    assert all(market.vm.get_account(pk(ops[name])) is None for name in
               ["pool", "position", "tokenAVault", "tokenBVault", "traderQuote"])
    market.send("initialize and lock", ops["create"])
    assert market.balance("creatorBase") == 10**18 - ALLOCATION
    assert market.balance(ops["tokenAVault"]) == ALLOCATION
    assert market.balance(ops["tokenBVault"]) == 120 * SOL

    def state():
        return market.build("decode", pool=market.encoded(pk(ops["pool"])),
                            position=market.encoded(pk(ops["position"])))

    initial = state()
    locked = int(ops["liquidity"]) - (100 << 64)
    assert int(initial["liquidity"]) == int(ops["liquidity"])
    assert int(initial["locked"]) == int(initial["permanent"]) == locked
    assert initial["unlocked"] == "0"
    assert int(initial["amountA"]) == ALLOCATION and int(initial["amountB"]) == 120 * SOL
    assert initial["compoundingBps"] == 5000 and initial["protocolPercent"] == 20
    assert initial["mode"] == 2 and initial["dynamic"] == 0 and initial["feeVersion"] == 1
    assert initial["activationType"] == 1 and initial["activation"] == START
    assert initial["periods"] == 90 and initial["frequency"] == "1"
    assert initial["cliff"] == "900000000" and initial["reduction"] == "9888888"
    market.send("before activation", ops["buy"], trader, "PoolDisabled")
    market.time(START)
    market.send("locked position removal", ops["remove"], error="InsufficientLiquidity")
    market.send("min output", ops["slippage"], trader, "ExceededSlippage")
    assert state() == initial
    assert market.balance(ops["traderBase"]) == 0
    assert market.balance(ops["tokenBVault"]) == 120 * SOL

    def swap(second, buy):
        market.time(START + second)
        before = state()
        a, b = int(before["amountA"]), int(before["amountB"])
        amount = SOL if buy else 100_000 * SOL
        gross = amount if buy else b * amount // (a + amount)
        fee = (gross * (900_000_000 - min(second, 90) * 9_888_888) + SOL - 1) // SOL
        protocol, compound = fee // 5, (fee - fee // 5) // 2
        net = gross - fee
        output = a * net // (b + net) if buy else net
        if buy:
            assert int(before["feeLamports"]) == fee and int(before["buyUnits"]) == output
        trader_base = market.balance(ops["traderBase"])
        trader_sol = market.vm.get_balance(trader)
        vault_sol = market.balance(ops["tokenBVault"])
        result = market.send("swap", ops["buy" if buy else "sell"], trader)
        after = state()
        assert int(after["locked"]) == locked and after["unlocked"] == "0"
        assert int(after["amountA"]) == market.balance(ops["tokenAVault"]) == a + (-output if buy else amount)
        assert int(after["amountB"]) == b + (net if buy else -gross) + compound
        assert int(after["protocolB"]) == int(before["protocolB"]) + protocol
        assert market.balance(ops["traderBase"]) - trader_base == (output if buy else -amount)
        assert market.balance(ops["tokenBVault"]) - vault_sol == (amount if buy else -output)
        if not buy:
            assert market.vm.get_balance(trader) - trader_sol + result.fee() == output
        if second in (0, 45, 89, 90, 91):
            print("buy" if buy else "sell", second, "fee", fee, "compound", compound, "output", output)
        return fee - protocol - compound

    def claim(ix, owner, quote_account):
        vault_before = market.balance(ops["tokenBVault"])
        before = market.vm.get_balance(owner)
        existing = market.vm.get_balance(pk(quote_account)) or 0
        result = market.send("position claim", ix, owner)
        paid = vault_before - market.balance(ops["tokenBVault"])
        assert market.vm.get_balance(owner) - before + result.fee() - existing == paid
        return paid

    total = sum(swap(i, True) for i in range(91))
    total += swap(91, False)
    received = claim(ops["claim"], market.admin, market.accounts["creatorQuote"])
    print("initial position received", received, "claimable pool share", total)
    assert total - 2 <= received < total
    assert claim(ops["claim"], market.admin, market.accounts["creatorQuote"]) == 0
    market.send("locked after claims", ops["remove"], error="InsufficientLiquidity")
    before = state()
    third = market.build("additionalLp", reserves=before)
    market.send("new LP", third["create"], trader)
    market.send("add liquidity", third["add"], trader)
    extended = state()
    assert int(extended["liquidity"]) == int(before["liquidity"]) + int(third["delta"])
    assert int(extended["amountA"]) == int(before["amountA"]) + int(third["amountA"])
    assert int(extended["amountB"]) == int(before["amountB"]) + int(third["amountB"])
    revenue = swap(92, True)
    ours = claim(ops["claim"], market.admin, market.accounts["creatorQuote"])
    theirs = claim(third["claim"], trader, ops["traderQuote"])
    print("two LPs", revenue, ours, theirs)
    assert 0 < theirs < ours < revenue and revenue - 3 <= ours + theirs <= revenue
    market.send("second LP withdrawal", third["remove"], trader)
    final = state()
    assert final["liquidity"] == initial["liquidity"] and int(final["permanent"]) == locked
    market.send("original still locked", ops["remove"], error="InsufficientLiquidity")
    print("PASS DAMM, max bytes", market.max_bytes)


def atomic_replay(codec, market_type=Market):
    market = market_type(codec, [3 * SOL] * 40)
    actions = market.setup_sale()
    for buyer, row in zip(market.buyers, actions["rows"], strict=True):
        market.send("admit", row["approve"], buyer)
        market.send("commit", row["fund"], buyer)
    market.time(END)
    creator = market.build("creator", state=market.encoded(pk(market.accounts["address"])))
    assert market.balance("quoteVault") == int(creator["expectedAccepted"]) == 120 * SOL
    assert int(creator["expectedFirstTokens"]) == 10_000_000 * SOL
    short = market.build("pool", activation=END + 60, shortfall=True)
    market.send("one lamport short", creator["withdraw"] + short["fromExisting"],
                error="insufficient funds")
    assert market.balance("quoteVault") == 120 * SOL
    assert market.balance("creatorBase") == 10**18 - ALLOCATION
    assert market.vm.get_account(pk(market.accounts["creatorQuote"])) is None
    assert market.vm.get_account(pk(short["pool"])) is None
    ops = market.build("pool", activation=END + 60)
    receipt = market.send("combined settlement and lock", creator["withdraw"] + ops["fromExisting"])
    assert market.balance("quoteVault") == 0 and market.balance("creatorQuote") == 0
    assert market.balance("creatorBase") == 200_000_000 * SOL
    assert market.balance(ops["tokenBVault"]) == 120 * SOL
    assert market.balance(ops["tokenAVault"]) == ALLOCATION
    pool = market.build("decode", pool=market.encoded(pk(ops["pool"])),
                        position=market.encoded(pk(ops["position"])))
    assert pool["unlocked"] == "0" and int(pool["permanent"]) == int(pool["locked"]) > 0
    buyer = market.buyers[0]
    row = actions["rows"][0]
    market.time(END + 30)
    market.send("prelaunch claim", row["claim"], buyer)
    claimed = market.balance(row["base"])
    assert claimed == 10_000_000 * SOL * 30 // (30 * DAY)
    market.send("during activation delay", ops["buy"], buyer, "PoolDisabled")
    print("base units claimed 30s before public launch", claimed)
    print("PASS combined, max bytes", market.max_bytes, "units", receipt.compute_units_consumed())


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            failed_sale(sdk)
            completed_sale(sdk, mixed=False)
            completed_sale(sdk, mixed=True)
            pool_replay(sdk)
            atomic_replay(sdk)
        finally:
            sdk.stdin.close()
