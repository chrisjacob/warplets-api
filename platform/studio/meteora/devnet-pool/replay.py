"""Scaled, offline-only DAMM v2 exercise. All keys and funds are disposable VM fixtures."""
from base64 import b64decode, b64encode
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from runpy import run_path

from solders.account import Account
from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, SimulatedTransactionInfo, TransactionMetadata

HERE = Path(__file__).resolve().parent
adapter = run_path(str(HERE / "adapter.py"))
DAMM, sdk, instructions = (adapter[name] for name in ("DAMM", "sdk", "instructions"))
proof = run_path(str(HERE.parent / "liquidity-proof/replay.py"))
lab = proof["lab"]
Market, LiteSVM, pk, SOL = (lab[k] for k in ("Market", "LiteSVM", "pk", "SOL"))
TOKEN, NATIVE = pk(lab["TOKEN"]), pk(lab["NATIVE"])
START = 1_700_000_000
A, B = 400_000_000 * SOL, 10_000_000


class ScaledMarket(Market):
    def __init__(self):
        self.vm = vm = LiteSVM()
        assert vm.get_sigverify()
        image = (lab["ROOT"] / ".local" / f"{DAMM}.so").read_bytes()
        assert sha256(image).hexdigest() == lab["PINS"][str(DAMM)]
        vm.add_program(DAMM, image)
        # The same SPL wrapped SOL fixture as the parent comparison harness.
        mint = bytearray(82)
        mint[44:46] = bytes([9, 1])
        self.rent = vm.minimum_balance_for_rent_exemption(len(mint))
        vm.set_account(NATIVE, Account(self.rent, bytes(mint), TOKEN))
        self.signers = {key.pubkey(): key for key in (Keypair() for _ in range(4))}
        self.admin, self.mint, self.nft, self.trader = self.signers
        for key, amount in [(self.admin, 60_000_000), (self.trader, 6_000_000)]:
            assert isinstance(vm.airdrop(key, amount), TransactionMetadata)
            assert vm.get_balance(key) == amount
        self.max_bytes = 0
        self.accounts = {}
        self.time(START)


def exercise(m, build):
    vm = m.vm
    setup = build("setup")
    m.accounts = setup["addresses"]
    keys = {name: pk(value) for name, value in m.accounts.items()}
    addresses, groups = adapter["expected"](m.admin, m.mint, m.nft, m.trader, m.rent)
    positive_fees = 0
    negative_fees = 0

    def probe(ixs, payer, expected_error=None):
        nonlocal negative_fees, positive_fees
        signers = {payer, *(k.pubkey for ix in ixs for k in ix.accounts if k.is_signer)}
        tx = Transaction.new_signed_with_payer(ixs, payer, [m.signers[k] for k in signers], vm.latest_blockhash())
        tx.verify()
        assert len(bytes(tx)) <= 1232
        writable = {payer, *(k.pubkey for ix in ixs for k in ix.accounts if k.is_writable)}
        before = {key: vm.get_account(key) for key in writable}
        sim = vm.simulate_transaction(tx)
        assert sim.meta().signature() == tx.signatures[0]
        assert all(vm.get_account(key) == account for key, account in before.items())
        if expected_error is None:
            assert isinstance(sim, SimulatedTransactionInfo), sim
            # The success path uses the identical instructions, signers and blockhash.
            positive_fees += sim.meta().fee()
            return sim
        assert isinstance(sim, FailedTransactionMetadata)
        result = vm.send_transaction(tx)
        assert isinstance(result, FailedTransactionMetadata)
        assert sim.err() == result.err() and result.err().err.code == expected_error, result.err()
        fee = result.meta().fee()
        negative_fees += fee
        assert result.meta().signature() == tx.signatures[0] and fee > 0
        for key, old in before.items():
            if key == payer:
                old = Account(old.lamports - fee, old.data, old.owner, old.executable, old.rent_epoch)
            assert vm.get_account(key) == old
        vm.expire_blockhash()
        print("PASS atomic rollback apart from fees", expected_error, fee)

    def check_landed(stage, sim):
        assert isinstance(sim, SimulatedTransactionInfo)
        for key, expected in sim.post_accounts():
            actual = vm.get_account(key)
            if not expected.lamports and actual is None:
                continue
            assert actual == expected, (stage, key)
        print(stage, "CU", sim.meta().compute_units_consumed(), "fee", sim.meta().fee())

    count = 0
    # Unsigned mutations are refused before any signing path sees those packets.
    def reject_mutations(response):
        nonlocal count
        stage = response["action"]
        for name in (["mint", "open"] if stage == "setup" else ["packets"]):
            def rejected(altered):
                nonlocal count
                try:
                    adapter["check_response"](stage, altered, addresses, groups)
                except ValueError:
                    count += 1
                else:
                    raise AssertionError("Modified intent accepted")

            altered = deepcopy(response)
            altered[name].append(deepcopy(altered[name][0]))
            rejected(altered)
            altered = deepcopy(response)
            altered[name].pop()
            rejected(altered)
            for i in range(len(response[name])):
                altered = deepcopy(response)
                ix = altered[name][i]
                ix["data"] = b64encode(b64decode(ix["data"]) + bytes(1)).decode()
                rejected(altered)
                for field in ["pubkey", "isSigner", "isWritable"]:
                    altered = deepcopy(response)
                    target = altered[name][i]["keys"][0]
                    target[field] = str(m.nft) if field == "pubkey" else not target[field]
                    rejected(altered)

    reject_mutations(setup)
    sim = probe(instructions(setup["mint"]), m.admin)
    mint_receipt = m.send("mint", setup["mint"])
    assert mint_receipt.signature() == sim.meta().signature()
    check_landed("mint", sim)
    mint = vm.get_account(m.mint)
    assert mint.owner == TOKEN and len(mint.data) == 82
    assert mint.data[:4] == mint.data[46:50] == bytes(4)
    assert mint.data[44:46] == bytes([9, 1])
    assert int.from_bytes(mint.data[36:44], "little") == m.balance("creatorBase") == 10**18

    def cash(payer):
        names = ["traderBase", "traderQuote"] if payer == m.trader else ["creatorQuote"]
        return vm.get_balance(payer) + sum(vm.get_balance(keys[name]) or 0 for name in names)

    def run(packets, payer, parents, event_names):
        before = cash(payer)
        sim = probe(instructions(packets), payer)
        events, fee = proof["capture"](m, packets, payer, parents)
        check_landed(parents[0], sim)
        assert fee == sim.meta().fee()
        assert len(events) == len(event_names)
        for (_, data), name in zip(events, event_names, strict=True):
            assert b64decode(data)[:8] == sha256(("event:" + name).encode()).digest()[:8]
        assert vm.get_account(keys["pool"]).owner == vm.get_account(keys["position"]).owner == DAMM
        assert m.balance("creatorBase") == 10**18 - A
        nft = vm.get_account(keys["positionNftAccount"])
        assert nft.owner == adapter["TOKEN22"] and len(nft.data) == 165
        assert nft.data[:64] == bytes(m.nft) + bytes(m.admin) and nft.data[108] == 1
        assert int.from_bytes(nft.data[64:72], "little") == 1 and nft.data[72:76] == bytes(4)
        assert vm.get_account(m.nft).owner == adapter["TOKEN22"]
        return cash(payer) - before + fee

    # A last-instruction failure must unwind the entire pool and both vaults.
    opened = instructions(setup["open"])
    lock = opened[-1]
    opened[-1] = Instruction(DAMM, lock.data[:8] + (adapter["LOCKED"] + 1).to_bytes(16, "little"), lock.accounts)
    probe(opened, m.admin, 6023)
    assert all(vm.get_account(k) is None for k in (m.nft, keys["pool"], keys["position"], keys["tokenAVault"],
                                                  keys["tokenBVault"], keys["positionNftAccount"]))
    rent_keys = [keys[k] for k in ("pool", "position", "tokenAVault", "tokenBVault", "positionNftAccount")]
    opening = run(setup["open"], m.admin, ["initialize_customizable_pool", "permanent_lock_position"],
                  ["EvtCreatePosition", "EvtInitializePool", "EvtPermanentLockPosition"])
    assert -opening == sum(vm.get_balance(k) for k in [*rent_keys, m.nft])
    assert m.balance("creatorQuote") == 0

    def current(action, deny=False, corrupt=False):
        pool = vm.get_account(keys["pool"]).data
        pos = vm.get_account(keys["position"]).data
        if corrupt:
            pos = pos[:8] + bytes(m.mint) + pos[40:]
        try:
            data = build(action, pool=pool, position=pos, now=vm.get_clock().unix_timestamp)
        except ValueError:
            if deny:
                return
            raise
        assert not deny and data["addresses"] == addresses
        info = data["before"]
        assert info["activation"] == START
        for name, asset, mint in [("tokenAVault", "vaultA", m.mint), ("tokenBVault", "vaultB", NATIVE)]:
            holder = vm.get_account(keys[name])
            assert holder.owner == TOKEN and not holder.executable and len(holder.data) == 165
            assert holder.data[:64] == bytes(mint) + bytes(keys["poolAuthority"])
            assert m.balance(name) == int(info[asset])
            if asset == "vaultB":
                assert holder.data[109:113] == bytes([1, 0, 0, 0])
                assert holder.lamports == m.balance(name) + int.from_bytes(holder.data[113:121], "little")
        if action != "inspect":
            reject_mutations(data)
        return data

    m.time(START + 89)
    current("buy", deny=True)
    m.time(START + 90)
    current("buy", deny=True, corrupt=True)
    current("sell", deny=True)
    buy = current("buy")
    assert int(buy["input"]) == 100_000 and int(buy["fee"]) == 1000
    strict = instructions(buy["packets"])
    swap = strict[-2]
    strict[-2] = Instruction(DAMM, swap.data[:16] + (int(buy["output"]) + 1).to_bytes(8, "little")
                             + swap.data[24:], swap.accounts)
    probe(strict, m.trader, 6002)
    assert run(buy["packets"], m.trader, ["swap2"], ["EvtSwap2"]) == -100_000
    assert m.balance("traderBase") == int(buy["output"])
    current("buy", deny=True)
    m.time(START + 120)
    sell = current("sell")
    assert run(sell["packets"], m.trader, ["swap2"], ["EvtSwap2"]) == int(sell["output"])
    assert m.balance("traderBase") == int(buy["output"]) - int(sell["input"])
    claim = current("claim")

    # Negative control only, never an adapter action. Try to remove just one
    # liquidity unit from the position using the authorized position holder.
    removal = instructions(claim["packets"])
    metas = removal[-2].accounts
    metas[1] = AccountMeta(keys["pool"], False, True)
    tag = sha256(b"global:remove_liquidity").digest()[:8]
    removal[-2] = Instruction(DAMM, tag + (1).to_bytes(16, "little") + bytes(16), metas)
    probe(removal, m.admin, 6023)
    assert run(claim["packets"], m.admin, ["claim_position_fee"], ["EvtClaimPositionFee"]) == 410
    probe(removal, m.admin, 6023)
    current("claim", deny=True)
    final = current("inspect")["before"]
    assert int(final["accrued"]) - int(final["claimed"]) == 1
    assert vm.get_account(keys["creatorQuote"]) is None and vm.get_account(keys["traderQuote"]) is None
    assert count == 110 and (positive_fees, negative_fees) == (35_000, 25_000)
    assert 66_000_000 - vm.get_balance(m.admin) - vm.get_balance(m.trader) - negative_fees == 38_278_307
    print("PASS scaled pool", final)
    print("PASS", count, "mutated packets refused, success fees", positive_fees, "rollback fees", negative_fees)
    print("Net outlay excluding deliberate failures", 66_000_000 - vm.get_balance(m.admin)
          - vm.get_balance(m.trader) - negative_fees)


if __name__ == "__main__":
    market = ScaledMarket()
    with sdk(creator=market.admin, mint=market.mint, trader=market.trader, nft=market.nft, mint_rent=market.rent) as api:
        exercise(market, api)
