"""Local Presale → DAMM v2 accounting control. No RPC or user inputs."""
from base64 import b64encode
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output

from solders.pubkey import Pubkey
from solders.transaction import Transaction
from solders.transaction_metadata import TransactionMetadata

HERE = Path(__file__).resolve().parent
lab = run_path(str(HERE.parent / "replay/replay.py"))
Market, SOL, END, pk = (lab[k] for k in ("Market", "SOL", "END", "pk"))
DAMM = pk("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG")
AUTHORITY = Pubkey.find_program_address([b"__event_authority"], DAMM)[0]
EVENT_CPI = sha256(b"anchor:event").digest()[:8][::-1]


def capture(market, packets, payer, parents):
    """Only successful legacy transactions, direct DAMM calls and their own event CPIs."""
    ixs = market.instructions(packets)
    required = {payer, *(a.pubkey for ix in ixs for a in ix.accounts if a.is_signer)}
    tx = Transaction.new_signed_with_payer(ixs, payer, [market.signers[k] for k in required],
                                          market.vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232
    landed = market.vm.send_transaction(tx)
    assert isinstance(landed, TransactionMetadata) and landed.signature() == tx.signatures[0]
    keys = tx.message.account_keys
    inner = landed.inner_instructions()
    assert len(inner) == len(ixs)
    events, seen = [], []
    for ix, children in zip(ixs, inner, strict=True):
        if ix.program_id == DAMM:
            name = parents[len(seen)]
            assert ix.data[:8] == sha256(("global:" + name).encode()).digest()[:8]
            seen.append(name)
        for child in children:
            call = child.instruction()
            if keys[call.program_id_index] != DAMM:
                continue
            assert ix.program_id == DAMM and child.stack_height() == 2
            assert [keys[index] for index in call.accounts] == [AUTHORITY]
            assert call.data[:8] == EVENT_CPI
            events.append([name, b64encode(call.data[8:]).decode()])
    assert seen == parents and events
    market.vm.expire_blockhash()
    return events, landed.fee()


def exercise(codec):
    # Equal deposits isolate liquidity accounting from the known allocation mismatch.
    market = Market(codec, [3 * SOL] * 40)
    vm, admin, trader = market.vm, market.admin, market.buyers[0]
    actions = market.setup_sale()
    for owner, row in zip(market.buyers, actions["rows"], strict=True):
        market.send("admit", row["approve"], owner)
        market.send("deposit", row["fund"], owner)
    market.time(END)
    creator = market.build("creator", state=market.encoded(pk(market.accounts["address"])))
    activation = END + 60
    ops = market.build("pool", activation=activation)
    keys = {field: pk(ops[field]) for field in ("pool", "position", "tokenAVault", "tokenBVault")}
    assert all(vm.get_account(account) is None for account in keys.values())
    assert market.balance("quoteVault") == int(creator["expectedAccepted"]) == 120 * SOL
    assert market.balance("creatorQuote") == 0 and market.balance("creatorBase") == 600_000_000 * SOL
    assert market.balance(ops["traderBase"]) == 0

    def step(packets, payer, parents):
        # Include ATA rent in the payer's balances. WSOL setup/close moves
        # lamports internally between the owner's wallet and token accounts.
        def cash():
            names = [ops["traderBase"], ops["traderQuote"]] if payer == trader else [market.accounts["creatorQuote"]]
            return vm.get_balance(payer) + sum(vm.get_balance(pk(address)) or 0 for address in names)

        before = cash()
        events, fee = capture(market, packets, payer, parents)
        assert vm.get_account(keys["pool"]).owner == vm.get_account(keys["position"]).owner == DAMM
        assert market.balance("creatorQuote") == market.balance("quoteVault") == 0
        assert market.balance("creatorBase") == 200_000_000 * SOL
        assert market.balance(ops["traderQuote"]) == 0
        # The classic SPL native reserve option stores rent separately from quote.
        wsol = vm.get_account(keys["tokenBVault"])
        assert wsol.data[109:113] == bytes([1, 0, 0, 0])
        rent = int.from_bytes(wsol.data[113:121], "little")
        assert wsol.lamports - rent == market.balance(ops["tokenBVault"])
        return dict(events=events, time=vm.get_clock().unix_timestamp,
                    pool=market.encoded(keys["pool"]), position=market.encoded(keys["position"]),
                    vaultA=market.encoded(keys["tokenAVault"]), vaultB=market.encoded(keys["tokenBVault"]),
                    tokenA=str(market.balance(ops["tokenAVault"])), tokenB=str(market.balance(ops["tokenBVault"])),
                    traderBase=str(market.balance(ops["traderBase"])), payerDelta=str(cash() - before + fee))

    opening = step(creator["withdraw"] + ops["fromExisting"], admin,
                   ["initialize_customizable_pool", "permanent_lock_position"])
    market.time(activation)
    buy = step(ops["buy"], trader, ["swap2"])
    market.time(activation + 91)
    sell = step(ops["sell"], trader, ["swap2"])
    claim = step(ops["claim"], admin, ["claim_position_fee"])
    assert market.balance(ops["tokenBVault"]) > 120 * SOL
    payload = dict(addresses={field: str(key) for field, key in keys.items()}, mint=str(market.mint),
                   creator=str(admin), nft=market.input["keys"][4], activation=activation,
                   opening=opening, buy=buy, sell=sell, claim=claim)
    result = check_output(["node", "--no-addons", "verify.mjs"], cwd=HERE,
                          input=json.dumps(payload).encode())
    print("PASS offline DAMM evidence", result.decode().strip())


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as sdk:
        try:
            exercise(sdk)
        finally:
            sdk.stdin.close()
            assert sdk.wait(timeout=15) == 0
