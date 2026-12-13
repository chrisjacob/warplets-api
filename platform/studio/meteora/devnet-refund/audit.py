"""Independent read-only inspection of the public failed-sale proof. No wallet or signing code."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from struct import pack, unpack_from
import sys
from urllib.request import Request, build_opener

from solders.message import Message
from solders.pubkey import Pubkey
from solders.signature import Signature
from solders.system_program import transfer, TransferParams
from solders.transaction import VersionedTransaction

HERE = Path(__file__).resolve().parent
DEV = HERE.parents[1] / "devnet"
common = run_path(str(DEV / "audit.py"))
adapter = run_path(str(HERE / "adapter.py"))
rpc, genesis = common["rpc"], common["GENESIS"]
pk = Pubkey.from_string
SALE = adapter["PRESALE"]
TOKEN = pk(common["TOKEN"])
WSOL = pk("So11111111111111111111111111111111111111112")
AUTH = Pubkey.find_program_address([b"presale_authority"], SALE)[0]
EVENT = Pubkey.find_program_address([b"__event_authority"], SALE)[0]
LOADER = pk("BPFLoaderUpgradeab1e11111111111111111111111")
PAGE = Pubkey.find_program_address([bytes(SALE)], LOADER)[0]
PIN = dict(program=str(SALE), programData=str(PAGE), deployedSlot=423910887,
           upgradeAuthority="5unTfT2kssBuNvHPY6LbJfJpLqEcdMxGYLWHwShaeTLi",
           sha256=json.loads((HERE.parent / "replay/pins.json").read_text())[str(SALE)])
TOTAL, ALLOCATION = 10**18, 400_000_000 * 10**9
GROSS, EXIT, FLOOR, CEILING = 250_000, 50_000, 1_000_000, 10_000_000


def tag(text):
    return sha256(text.encode("ascii")).digest()[:8]


def message(receipt):
    return VersionedTransaction.from_bytes(b64decode(receipt["transaction"][0], validate=True)).message


def events(receipt, msg):
    # Restrict the evidence to direct event CPIs of the Presale instruction.
    result = []
    for group in receipt["meta"]["innerInstructions"]:
        for ix in group["instructions"]:
            if msg.account_keys[ix["programIdIndex"]] != SALE:
                continue
            parent = group["index"]
            assert msg.account_keys[msg.instructions[parent].program_id_index] == SALE
            assert ix["stackHeight"] == 2 and [msg.account_keys[i] for i in ix["accounts"]] == [EVENT]
            text = ix["data"]
            assert 0 < len(text) <= 512
            x = 0
            for character in text:
                x = x * 58 + "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".index(character)
            data = bytes(len(text) - len(text.lstrip("1"))) + x.to_bytes((x.bit_length() + 7) // 8, "big")
            assert data[:8] == tag("anchor:event")[::-1]
            result.append((parent, data[8:]))
    return result


def tokens(receipt, before, after):
    keys = message(receipt).account_keys
    for when, wanted in (("pre", before), ("post", after)):
        seen = {}
        for row in receipt["meta"][when + "TokenBalances"]:
            key = keys[row["accountIndex"]]
            assert key not in seen and row["programId"] == str(TOKEN)
            assert row["uiTokenAmount"]["decimals"] == 9
            seen[key] = (pk(row["mint"]), pk(row["owner"]), int(row["uiTokenAmount"]["amount"]))
        assert seen == wanted, (when, seen, wanted)


def history(proof, rows, receipts):
    result = proof["refund"]
    owner, mint, buyer = pk(proof["payer"]), pk(result["mint"]), pk(result["buyer"])
    # The second signer for initialization binds the base of every sale PDA.
    base = message(receipts["initialize"]).account_keys[1]
    roles = dict(creator=owner, mint=mint, buyer=buyer, base=base)
    start = common["u64"](result["start"])
    end = start + 240
    rent = rows["mint"]["deltas"][str(mint)]
    ref = adapter["reference"](roles, rent, start)
    setup = ref["setup"]
    names = setup["addresses"]
    addresses = {name: pk(value) for name, value in names.items()}
    partial = EXIT if "withdraw" in rows else 0
    due = GROSS - partial
    assert result == dict(slot=result["slot"], addresses=names, start=start, end=end, buyer=str(buyer),
                          mint=str(mint), deposit=GROSS, withdrawn=partial, refund=due,
                          walletWrapped=GROSS, remainingVault=0)
    assert common["u64"](result["slot"]) >= rows["refund"]["slot"] and 0 < due < FLOOR
    funded, issued, records, logs = {str(owner): 0}, {}, {}, {}
    for action, row in rows.items():
        receipt = receipts[action]
        assert {"slot", "fee", "units", "blockTime", "signer", "sha256", "bytes", "deltas"} <= row.keys()
        record = common["check_step"](row, receipt, str(owner), funded, issued)
        msg = message(receipt)
        if action == "fund":
            group = [transfer(TransferParams(from_pubkey=owner, to_pubkey=buyer, lamports=6_000_000))]
        else:
            packets = setup[action] if action in ("mint", "initialize") else ref[action]["packets"]
            group = adapter["instructions"](packets)
        signer = buyer if action in ("deposit", "withdraw", "refund") else owner
        assert msg == Message.new_with_blockhash(group, signer, msg.recent_blockhash), action
        if signer == buyer:
            assert msg.header.num_required_signatures == 1 and owner not in msg.account_keys
        assert set(row["deltas"]) == {str(signer), *(str(k.pubkey) for ix in group
                                                  for k in ix.accounts if k.is_writable)}
        assert row["simulationSlot"] <= row["slot"] <= row["snapshotSlot"]
        # Cross-check recorded block timestamps against the exact schedule.
        # The Presale program itself makes the chain-clock decision.
        stamp = record["blockTime"]
        if action == "refund":
            assert stamp >= end
        elif action in ("admit", "deposit", "withdraw"):
            assert start <= stamp < end
        else:
            assert stamp < start
        if action in ("mint", "fund"):
            assert row["programs"] == []
        else:
            pin, = row["programs"]
            assert pin == dict(**PIN, slot=pin["slot"])
            assert PIN["deployedSlot"] <= pin["slot"] <= row["simulationSlot"]
        logs[action] = events(receipt, msg)
        records[action] = dict(signature=row["signature"], slot=row["slot"], fee=record["fee"],
                               signer=str(signer), signerDelta=record["signerDelta"])

    def delta(action, role):
        return rows[action]["deltas"][names[role]]

    def debit(action):
        return -records[action]["signerDelta"] - records[action]["fee"]

    def inventory(units):
        return {addresses["creatorBase"]: (mint, owner, units)}

    def wrapped(balance, paid=0):
        state = {addresses["quoteVault"]: (WSOL, AUTH, balance)}
        if paid:
            state[addresses["buyerQuote"]] = (WSOL, buyer, paid)
        return state

    tokens(receipts["mint"], {}, inventory(TOTAL))
    vault = {addresses["baseVault"]: (mint, AUTH, ALLOCATION)}
    tokens(receipts["initialize"], inventory(TOTAL), inventory(TOTAL - ALLOCATION) | vault | wrapped(0))
    tokens(receipts["deposit"], wrapped(0), wrapped(GROSS))
    if partial:
        tokens(receipts["withdraw"], wrapped(GROSS), wrapped(due, partial))
    tokens(receipts["refund"], wrapped(due, partial), wrapped(0, GROSS))

    assert debit("fund") == 6_000_000 and rows["fund"]["deltas"][str(buyer)] == 6_000_000
    assert debit("mint") == rent + delta("mint", "creatorBase")
    assert debit("initialize") == sum(delta("initialize", key) for key in ("address", "baseVault", "quoteVault"))
    assert debit("admit") == delta("admit", "escrow") > 0 and delta("admit", "operator") == 0
    assert debit("deposit") == delta("deposit", "quoteVault") == GROSS and delta("deposit", "buyerQuote") == 0
    account_rent = delta("initialize", "quoteVault")
    assert account_rent == delta("initialize", "baseVault") == delta("mint", "creatorBase") > 0
    if partial:
        assert debit("withdraw") == account_rent and debit("refund") == 0
        assert delta("withdraw", "buyerQuote") == account_rent + partial
        assert delta("withdraw", "quoteVault") == -partial
    else:
        assert debit("refund") == account_rent
    assert delta("refund", "buyerQuote") == due + debit("refund")
    assert delta("refund", "quoteVault") == -due

    pair = bytes(addresses["address"]) + bytes(addresses["escrow"])
    assert logs["deposit"] == [(3, tag("event:EvtDeposit") + pair + pack("<3Q", GROSS, GROSS, GROSS)
                                + bytes(buyer) + bytes(8))]
    if partial:
        assert logs["withdraw"] == [(1, tag("event:EvtWithdraw") + pair + pack("<3Q", partial, due, due)
                                     + bytes(buyer))]
    assert logs["refund"] == [(1, tag("event:EvtWithdrawRemainingQuote") + pair + bytes(buyer)
                               + pack("<QQ", due, due))]
    fees = sum(item["fee"] for item in records.values() if item["signer"] == str(buyer))
    return roles, dict(records=records, recovered=GROSS, withdrawn=partial, refund=due,
                       buyerFees=fees, buyerTokenRent=account_rent)


def current(report, roles):
    keys = dict(report["addresses"], mint=report["mint"], program=str(SALE), page=str(PAGE))
    params = [list(keys.values()), dict(commitment="finalized", encoding="base64", minContextSlot=report["slot"])]
    payload = json.dumps(dict(jsonrpc="2.0", id=1, method="getMultipleAccounts", params=params)).encode()
    url = common["RPC"]
    request = Request(url, data=payload, headers={"Content-Type": "application/json"})
    with build_opener(common["Direct"]()).open(request, timeout=20) as response:
        assert response.status == 200 and response.geturl() == url
        raw = response.read(2_000_001)
    assert len(raw) <= 2_000_000
    reply = json.loads(raw, object_pairs_hook=common["no_duplicates"])
    assert reply["id"] == 1 and reply["jsonrpc"] == "2.0" and "error" not in reply
    slot = reply["result"]["context"]["slot"]
    assert slot >= report["slot"]
    accounts = dict(zip(keys, reply["result"]["value"], strict=True))

    def read(name, owner, size, executable=False):
        account = accounts[name]
        assert account["owner"] == str(owner) and account["executable"] is executable
        encoded, encoding = account["data"]
        data = b64decode(encoded, validate=True)
        assert encoding == "base64" and len(data) == size
        return data

    assert read("program", LOADER, 36, True) == pack("<I", 2) + bytes(PAGE)
    code = read("page", LOADER, 45 + 774_288)
    assert code[:45] == pack("<IQB", 3, PIN["deployedSlot"], 1) + bytes(pk(PIN["upgradeAuthority"]))
    assert sha256(code[45:]).hexdigest() == PIN["sha256"]
    assert all(accounts[k] is None for k in ("operator", "buyerBase"))

    # Presale 0.1.1 fixed-layout accounts. Revenue and claims remain zero.
    creator, mint, buyer, base = (roles[k] for k in ("creator", "mint", "buyer", "base"))
    sale, escrow = read("address", SALE, 1272), read("escrow", SALE, 200)
    assert sale[:8] == tag("account:Presale") and escrow[:8] == tag("account:Escrow")
    assert sale[8:200] == b"".join(map(bytes, [creator, WSOL, mint, pk(keys["baseVault"]),
                                               pk(keys["quoteVault"]), base]))
    due = report["refund"]
    assert sale[201:203] == bytes([1, 2])
    assert unpack_from("<7Q", sale, 208) == (CEILING, FLOOR, report["start"], report["end"], ALLOCATION, due, 1)
    assert unpack_from("<2Q", sale, 272) == (0, 30 * 86400)
    assert unpack_from("<3Q", sale, 320) == (0, due, 0)
    assert unpack_from("<6BH", sale, 352) == (0, 0, 0, 1, 0, 0, 0)
    assert unpack_from("<8QH", sale, 472) == (ALLOCATION, due, 1, 0, due, 1, CEILING, 0, 0)
    assert escrow[8:72] == bytes(pk(keys["address"])) + bytes(buyer)
    assert unpack_from("<QQBB", escrow, 72) == (due, 0, 1, 0)
    assert unpack_from("<QQ", escrow, 96) == (0, GROSS) and unpack_from("<Q", escrow, 120)[0] == 0

    asset = read("mint", TOKEN, 82)
    assert asset[:4] == asset[46:50] == bytes(4)
    assert unpack_from("<QBB", asset, 36) == (TOTAL, 9, 1)

    def balance(name, token, owner, expected=None):
        data = read(name, TOKEN, 165)
        assert data[:64] == bytes(token) + bytes(owner)
        amount = unpack_from("<Q", data, 64)[0]
        assert expected is None or amount == expected
        assert data[72:76] == bytes(4) and data[108] == 1
        assert data[129:133] == bytes(4)
        if token == WSOL:
            flag, reserve = unpack_from("<IQ", data, 109)
            assert flag == 1 and reserve > 0 and accounts[name]["lamports"] == amount + reserve
        else:
            assert data[109:113] == bytes(4)
        return amount

    balance("baseVault", mint, AUTH, ALLOCATION)
    balance("creatorBase", mint, creator, TOTAL - ALLOCATION)
    balance("buyerQuote", WSOL, buyer, GROSS)
    balance("quoteVault", WSOL, AUTH, 0)
    # The same creator may use its wSOL ATA for unrelated campaigns. The
    # signed messages and sale flag establish that no proceeds went there.
    other_quote = None if accounts["creatorQuote"] is None else balance("creatorQuote", WSOL, creator)
    return dict(slot=slot, program=PIN, currentCreatorWrapped=other_quote, sale=keys["address"], mint=str(mint), buyer=str(buyer),
                operatorClosed=True, escrowRefunded=True, buyerWrapped=GROSS, vaultWrapped=0,
                creatorWithdrawn=False, mintAuthorityRevoked=True, freezeAuthorityAbsent=True)


def audit():
    proof = json.loads((DEV / "proof.json").read_text(encoding="utf-8-sig"), object_pairs_hook=common["no_duplicates"])
    assert proof["genesis"] == genesis
    steps = proof["steps"]
    labels = {step["label"]: step for step in steps}
    assert len(labels) == len(steps) == len({step["signature"] for step in steps})
    actions = ["mint", "initialize", "admit", "deposit"]
    if "sale_withdraw" in labels:
        actions.append("withdraw")
    actions.append("refund")
    rows = {"fund": labels["fund_buyer"], **{action: labels["sale_" + action] for action in actions}}
    signatures = [row["signature"] for row in rows.values()]
    assert all(str(Signature.from_string(sig)) == sig for sig in signatures)
    assert rpc("getGenesisHash") == genesis
    statuses = rpc("getSignatureStatuses", signatures, dict(searchTransactionHistory=True))
    receipts = {}
    last = 0
    for (key, row), status in zip(rows.items(), statuses["value"], strict=True):
        assert not row.get("simulationOnly") and last < row["slot"] <= statuses["context"]["slot"]
        assert status and status["confirmationStatus"] == "finalized" and status["err"] is None
        assert status["slot"] == row["slot"]
        last = row["slot"]
        receipts[key] = rpc("getTransaction", row["signature"],
                            dict(commitment="finalized", encoding="base64", maxSupportedTransactionVersion=0))
    roles, trace = history(proof, rows, receipts)
    return dict(genesis=genesis, historical=trace, current=current(proof["refund"], roles))


if __name__ == "__main__":
    if len(sys.argv) != 1:
        raise SystemExit("No arguments supported")
    print(json.dumps(audit(), sort_keys=True))
