"""Signed, isolated counterfactuals on the same scaled profile. No wallet or network."""
from base64 import b64encode
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from runpy import run_path
from struct import pack, unpack_from

from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata, TransactionMetadata

HERE = Path(__file__).resolve().parent
fixture = run_path(str(HERE / "replay.py"))
api = fixture["api"]
Trial, START, END, DURATION = (fixture[k] for k in ("Trial", "START", "END", "DURATION"))
PRESALE, DAMM, sdk, instructions, TOKEN, NATIVE, pk = (
    fixture[k] for k in ("PRESALE", "DAMM", "sdk", "instructions", "TOKEN", "NATIVE", "pk"))
AMOUNT, FLOOR, ALLOCATION = (api[k] for k in ("AMOUNT", "FLOOR", "ALLOCATION"))
SUPPLY, SHARE, TERM = 10**18, ALLOCATION // 40, 30 * 86400


def reject(test):
    try:
        test()
    except ValueError:
        return
    raise AssertionError("unexpected adapter acceptance")


def branch(m, build, failed):
    setup = build("setup")
    creator, vm = m.admin, m.vm
    keys = {name: pk(value) for name, value in setup["addresses"].items()}
    m.accounts = setup["addresses"]
    positions = [{k: pk(v) for k, v in row.items()} for row in setup["rows"]]
    assert len(set(key for row in positions for key in row.values())) == 120
    assert all(vm.get_account(k) is None for k in [*keys.values(), *m.buyers])
    assert all(vm.get_account(key) is None for row in positions for key in row.values())
    counts = {"tx": 0, "fees": 0, "maxBytes": 0}

    def send(packets, payer, signers, failure=None):
        ixs = instructions(packets)
        required = {payer, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_signer)}
        assert required == set(signers)
        tx = Transaction.new_signed_with_payer(ixs, payer, [m.signers[key] for key in required], vm.latest_blockhash())
        tx.verify()
        assert len(bytes(tx)) <= 1232
        assert len(tx.signatures) == len(required)
        writable = {payer, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_writable)}
        before = {k: vm.get_account(k) for k in writable}
        receipt = vm.send_transaction(tx)
        vm.expire_blockhash()
        if failure is None:
            assert isinstance(receipt, TransactionMetadata), receipt
        else:
            assert isinstance(receipt, FailedTransactionMetadata) and receipt.err().index == failure
            receipt = receipt.meta()
            for key, account in before.items():
                if key == payer:
                    assert vm.get_balance(payer) == account.lamports - receipt.fee()
                else:
                    assert vm.get_account(key) == account
        assert receipt.signature() == tx.signatures[0] and receipt.fee() == 5000 * len(required)
        counts["tx"] += 1
        counts["fees"] += receipt.fee()
        counts["maxBytes"] = max(counts["maxBytes"], len(bytes(tx)))

    def data(key, expected_owner):
        account = vm.get_account(key)
        assert account.owner == expected_owner and not account.executable
        return account.data

    def sale():
        state = data(keys["address"], PRESALE)
        assert len(state) == 1272 and state[:8] == sha256(b"account:Presale").digest()[:8]
        assert state[8:200] == b"".join(bytes(k) for k in (
            creator, NATIVE, m.mint, keys["baseVault"], keys["quoteVault"], m.base))
        assert unpack_from("<5Q", state, 208) == (100_000_000, FLOOR, START, END, ALLOCATION)
        assert unpack_from("<QQ", state, 304) == (END, END + TERM)
        return state

    def escrow(i):
        raw = data(positions[i]["escrow"], PRESALE)
        assert len(raw) == 200 and raw[:8] == sha256(b"account:Escrow").digest()[:8]
        assert raw[8:72] == bytes(keys["address"]) + bytes(m.buyers[i])
        assert unpack_from("<Q", raw, 104)[0] == AMOUNT
        return raw

    def quote_balance(key, owner, amount):
        raw = data(key, TOKEN)
        assert raw[:64] == bytes(NATIVE) + bytes(owner)
        assert unpack_from("<Q", raw, 64)[0] == amount
        assert vm.get_balance(key) == vm.minimum_balance_for_rent_exemption(165) + amount

    def ask(action, indices=(), order=None, now=None):
        rows = indices or range(40)
        inputs = [] if action == "admit" else [escrow(i) for i in (rows if order is None else order)]
        return build(action, state=sale(), indices=indices, escrows=inputs,
                     now=vm.get_clock().unix_timestamp if now is None else now)

    send(setup["mint"], creator, [creator, m.mint])
    mint = data(m.mint, TOKEN)
    assert mint[:4] == mint[46:50] == bytes(4) and int.from_bytes(mint[36:44], "little") == SUPPLY
    send(setup["initialize"], creator, [creator, m.base])
    assert m.balance("baseVault") == ALLOCATION and m.balance("creatorBase") == SUPPLY - ALLOCATION
    reject(lambda: ask("admit", [0]))
    m.time(START)
    for i in range(0, 40, 5):
        send(ask("admit", range(i, i + 5))["packets"], creator, [creator, m.base])
        assert vm.get_account(keys["operator"]) is None
        assert unpack_from("<Q", sale(), 256)[0] == i + 5
        m.time(vm.get_clock().unix_timestamp + 18)
    reject(lambda: ask("sponsored", [1, 1]))
    reject(lambda: ask("sponsored", [0, 1], order=[1, 0]))
    for i in range(0, 40, 3):
        group = range(i, min(i + 3, 40))
        before = vm.get_balance(creator)
        send(ask("sponsored", group)["packets"], creator, [creator, *(m.buyers[j] for j in group)])
        assert before - vm.get_balance(creator) == AMOUNT * len(group) + 5000 * (len(group) + 1)
        for j in group:
            assert unpack_from("<QQBB", escrow(j), 72) == (AMOUNT, 0, 0, 0)
            assert vm.get_account(positions[j]["quote"]) is None and vm.get_account(m.buyers[j]) is None
        quote_balance(keys["quoteVault"], keys["authority"], AMOUNT * group.stop)
        m.time(vm.get_clock().unix_timestamp + 18)
    assert vm.get_clock().unix_timestamp == START + 396
    reject(lambda: ask("sponsored", [0]))
    reject(lambda: ask("open"))
    reject(lambda: ask("open", order=[0] * 40, now=END))
    assert m.funds - vm.get_balance(creator) == 50_563_175

    if failed:
        # One last-second lamport flips this native exact-floor control to failure.
        # Give the VM owners independent fee and associated-account rent budgets.
        m.signers = {wallet: m.signers[wallet] for wallet in m.buyers}
        creator_snapshot = vm.get_account(creator)
        for wallet in m.buyers:
            assert isinstance(vm.airdrop(wallet, 2_000_000), TransactionMetadata)
        plans = [api["presale"]["reference"](dict(creator=creator, mint=m.mint, base=m.base, buyer=w),
                                             m.rent, START) for w in m.buyers]
        m.time(END - 1)
        withdraw = plans[-1]["withdraw"]["packets"]
        payload = sha256(b"global:withdraw").digest()[:8] + pack("<QI", 1, 0)
        withdraw[-1]["data"] = b64encode(payload).decode()
        send(withdraw, m.buyers[-1], [m.buyers[-1]])
        quote_balance(keys["quoteVault"], keys["authority"], FLOOR - 1)
        m.time(END)
        reject(lambda: ask("open"))
        for i, wallet in enumerate(m.buyers):
            if i == 39:
                m.time(END + 365 * 86400)
            send(plans[i]["refund"]["packets"], wallet, [wallet])
            quote_balance(positions[i]["quote"], wallet, AMOUNT)
            assert unpack_from("<QQBB", escrow(i), 72) == (AMOUNT - int(i == 39), 0, 1, 0)
        assert vm.get_account(creator) == creator_snapshot and vm.get_account(keys["pool"]) is None
        quote_balance(keys["quoteVault"], keys["authority"], 0)
        assert m.balance("baseVault") == ALLOCATION
        print("PASS 1 lamport below floor, 40 independent refunds without creator", counts)
        return

    m.time(END)
    opening = ask("open")["packets"]
    reject(lambda: ask("claimSponsored", [0]))
    # A failed permanent lock must roll back creator withdrawal, pool and accounts.
    bad = deepcopy(opening)
    lock = instructions(opening)[-1]
    assert lock.program_id == DAMM and len(lock.data) == 24
    amount = int.from_bytes(lock.data[8:], "little")
    assert amount == api["pool"]["LOCKED"]
    bad[-1]["data"] = b64encode(lock.data[:8] + (amount + 1).to_bytes(16, "little")).decode()
    send(bad, creator, [creator, m.nft], failure=len(bad) - 1)
    quote_balance(keys["quoteVault"], keys["authority"], FLOOR)
    assert vm.get_account(keys["pool"]) is None and vm.get_account(keys["creatorQuote"]) is None
    assert m.balance("creatorBase") == SUPPLY - ALLOCATION
    m.time(END + 7)
    send(ask("open")["packets"], creator, [creator, m.nft])
    reject(lambda: ask("open"))
    for key, owner in [(keys["quoteVault"], keys["authority"]), (keys["creatorQuote"], creator)]:
        quote_balance(key, owner, 0)
    quote_balance(keys["tokenBVault"], keys["poolAuthority"], FLOOR)
    assert m.balance("tokenAVault") == m.balance("baseVault") == ALLOCATION
    assert m.balance("creatorBase") == SUPPLY - 2 * ALLOCATION
    assert ask("inspect")["claimed"] == "0"
    m.time(END + 97)
    with api["pool"]["sdk"](creator=creator, mint=m.mint, nft=m.nft, trader=m.buyers[0],
                             mint_rent=m.rent) as pool_build:
        validated = pool_build("buy", pool=data(keys["pool"], DAMM), position=data(keys["position"], DAMM),
                               now=vm.get_clock().unix_timestamp)
        assert validated["before"]["activation"] == END + 7
        assert validated["locked"] == str(amount)
    # Additional sponsor rent is needed only for the extended 40-account proof.
    assert isinstance(vm.airdrop(creator, 25_000_000), TransactionMetadata)
    m.time(END + TERM)
    for i, wallet in enumerate(m.buyers):
        send(ask("claimSponsored", [i])["packets"], creator, [creator, wallet])
        raw = data(positions[i]["base"], TOKEN)
        assert raw[:64] == bytes(m.mint) + bytes(wallet)
        assert unpack_from("<Q", raw, 64)[0] == SHARE
        assert unpack_from("<QQBB", escrow(i), 72) == (AMOUNT, SHARE, 0, 0)
        assert m.balance("baseVault") == ALLOCATION - SHARE * (i + 1)
    reject(lambda: ask("claimSponsored", [0]))
    assert ask("inspect")["claimed"] == str(ALLOCATION)
    assert SHARE * len(m.buyers) + m.balance("tokenAVault") + m.balance("creatorBase") == SUPPLY
    print("PASS failed lock rollback, 7-second opening lag, 40 full allocations", counts)


if __name__ == "__main__":
    for failed in (False, True):
        m = Trial(2575)
        with sdk(creator=m.admin, mint=m.mint, base=m.base, nft=m.nft, buyers=m.buyers,
                 mint_rent=m.rent, start=START, duration=DURATION) as builder:
            branch(m, builder, failed)
