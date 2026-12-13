"""Read-only, fixed-profile Devnet verifier. No secrets, driver, SDK subprocess or transaction submission."""
from base64 import b64decode
from hashlib import sha256
import json
from math import isqrt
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
profile = run_path(str(HERE / "adapter.py"))
DAMM, NATIVE, TOKEN, TOKEN22, A, B, LOCKED, DELTA = (
    profile[k] for k in ("DAMM", "NATIVE", "TOKEN", "TOKEN22", "A", "B", "LOCKED", "DELTA"))
rpc, genesis = common["rpc"], common["GENESIS"]
loader = Pubkey.from_string("BPFLoaderUpgradeab1e11111111111111111111111")
program_data = Pubkey.find_program_address([bytes(DAMM)], loader)[0]
program_hash = json.loads((HERE.parent / "replay/pins.json").read_text())[str(DAMM)]
authority = "DHLXnJdACTY83yKwnUkeoDjqi4QBbsYGa1v8tJL76ViX"
program_pin = dict(program=str(DAMM), programData=str(program_data), upgradeAuthority=authority,
                   deployedSlot=503166267, sha256=program_hash)
pk = Pubkey.from_string
b58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
actions = ["mint", "open", "fund", "buy", "sell", "claim"]


def b58decode(text):
    assert 0 < len(text) <= 512
    x = 0
    for char in text:
        x = x * 58 + b58.index(char)
    return bytes(len(text) - len(text.lstrip("1"))) + x.to_bytes((x.bit_length() + 7) // 8, "big")


def tag(name):
    return sha256(name.encode("ascii")).digest()[:8]


def u128(value):
    return value.to_bytes(16, "little")


def events(receipt, message):
    """Only direct event CPIs from the pinned program with the derived event authority."""
    result = []
    event_authority = Pubkey.find_program_address([b"__event_authority"], DAMM)[0]
    for group in receipt["meta"]["innerInstructions"]:
        parent = group["index"]
        for ix in group["instructions"]:
            if message.account_keys[ix["programIdIndex"]] != DAMM:
                continue
            assert message.account_keys[message.instructions[parent].program_id_index] == DAMM
            assert ix["stackHeight"] == 2 and [message.account_keys[i] for i in ix["accounts"]] == [event_authority]
            raw = b58decode(ix["data"])
            assert raw[:8] == tag("anchor:event")[::-1]
            result.append((parent, raw[8:]))
    return result


def token_rows(meta, keys, expected, phase):
    observed = {}
    for entry in meta[phase + "TokenBalances"]:
        account = keys[entry["accountIndex"]]
        assert account not in observed
        value = entry["uiTokenAmount"]
        observed[account] = (entry["mint"], entry["owner"], entry["programId"], value["decimals"], value["amount"])
    assert observed == expected, phase


def replay(proof, rows, receipts, *, launched=False):
    owner = pk(proof["payer"])
    report = proof["live" if launched else "pool"]
    mint, nft, trader = (pk(report[k]) for k in ("mint", "nft", "trader"))
    assert len({owner, mint, nft, trader}) == 4 and all(k.is_on_curve() for k in (owner, mint, nft, trader))
    # Reconstruct full legacy messages from role keys and the mint rent,
    # checked against the actual signed instruction and account changes.
    if launched:
        # devnet-success/history checks exact_mint and the entire withdrawal,
        # DAMM initialization and permanent lock. Here we validate the use of
        # that same pool after allocating the remaining 200M reserve tokens.
        exact = proof["exact"]
        assert report["mint"] == exact["mint"] and report["nft"] == exact["nft"]
        assert report["before"]["activation"] == exact["activation"]
        assert report["locked"] == exact["locked"] and report["trader"] not in exact["owners"]
    rent = rows["mint"]["deltas"][str(mint)]
    assert 0 < rent <= 2_000_000
    names, groups = profile["expected"](owner, mint, nft, trader, rent)
    groups["fund"] = [transfer(TransferParams(from_pubkey=owner, to_pubkey=trader, lamports=2_000_000 if launched else 6_000_000))]
    keys = {name: pk(value) for name, value in names.items()}
    pool, position = bytes(keys["pool"]), bytes(keys["position"])
    issued, funded, records, logs = {}, {str(owner): 0}, {}, {}
    for action in (actions[2:] if launched else actions):
        row, receipt = rows[action], receipts[action]
        expected_signer = trader if action in ("buy", "sell") else owner
        assert {"slot", "fee", "units", "blockTime", "signer", "sha256", "bytes", "deltas"} <= row.keys()
        checked = common["check_step"](row, receipt, str(owner), funded, issued)
        tx = VersionedTransaction.from_bytes(b64decode(receipt["transaction"][0], validate=True))
        msg = tx.message
        group = groups[action]
        assert msg == Message.new_with_blockhash(group, expected_signer, msg.recent_blockhash), action
        writable = {str(k.pubkey) for ix in group for k in ix.accounts if k.is_writable}
        assert set(row["deltas"]) == {str(expected_signer)} | writable
        assert row["simulationSlot"] <= row["slot"] <= row["snapshotSlot"]
        if action in ("mint", "fund"):
            assert not row["programs"]
        else:
            pin, = row["programs"]
            assert pin == dict(**program_pin, slot=pin["slot"])
            assert pin["deployedSlot"] <= pin["slot"] <= row["simulationSlot"]
        logs[action] = events(receipt, msg)
        records[action] = dict(signature=row["signature"], slot=checked["slot"], fee=checked["fee"],
                               signerDelta=checked["signerDelta"], events=len(logs[action]))

    def tokens(action, before, after):
        receipt = receipts[action]
        tx = VersionedTransaction.from_bytes(b64decode(receipt["transaction"][0]))
        accounts = list(map(str, tx.message.account_keys))
        token_rows(receipt["meta"], accounts, before, "pre")
        token_rows(receipt["meta"], accounts, after, "post")

    def balance(name, asset, holder, value):
        is_nft = asset == nft
        return {names[name]: (str(asset), str(holder), str(TOKEN22 if is_nft else TOKEN), 0 if is_nft else 9,
                              str(value))}

    def vaults(a, b):
        return (balance("tokenAVault", mint, keys["poolAuthority"], a)
                | balance("tokenBVault", NATIVE, keys["poolAuthority"], b))

    assert not logs["fund"]
    tokens("fund", {}, {})
    activation = report["before"]["activation"]
    wrapped = balance("creatorQuote", NATIVE, owner, 0)
    if launched:
        assert rows["fund"]["deltas"][str(trader)] == 2_000_000
        assert rows["fund"]["deltas"][str(owner)] == -2_005_000
        for k in ("pool", "position", "creatorBase", "creatorQuote", "tokenAVault", "tokenBVault"):
            assert names[k] == exact["addresses"][k]
        retained = balance("creatorBase", mint, owner, 0) | balance("positionNftAccount", nft, owner, 1)
    else:
        assert not logs["mint"] and not logs["fund"]
        tokens("mint", {}, balance("creatorBase", mint, owner, 10**18))
        retained = balance("creatorBase", mint, owner, 10**18 - A)
        retained |= balance("positionNftAccount", nft, owner, 1)
        tokens("open", balance("creatorBase", mint, owner, 10**18), retained | wrapped | vaults(A, B))
        # IDL 0.2.5. Check the exact encoded bodies, including parent order, the
        # activation clock (distinct from blockTime), and the amount locked.
        init = groups["open"][4].data
        create = tag("event:EvtCreatePosition") + pool + bytes(owner) + position + bytes(nft)
        opened = (tag("event:EvtInitializePool") + pool + bytes(mint) + bytes(NATIVE) + bytes(owner) * 2
                  + bytes(32) + init[8:71] + bytes([1, 2]) + u128(DELTA) + u128(profile["SQRT"])
                  + pack("<QBBQQQQB", activation, 0, 0, A, B, A, B, 1))
        lock = tag("event:EvtPermanentLockPosition") + pool + position + u128(LOCKED) * 2
        assert logs["open"] == [(4, create), (4, opened), (5, lock)], "Opening events"
        assert rows["open"]["deltas"][names["tokenBVault"]] == B + rows["open"]["deltas"][names["creatorQuote"]]

    a, b, trader_base = A, B, 0
    protocol = compound = accrued = checkpoint = 0
    last = activation + 90
    history = {}
    for action, amount in [("buy", 100_000), ("sell", 100_000 * 10**9)]:
        is_buy = action == "buy"
        before = vaults(a, b + protocol + accrued)
        if not is_buy:
            before |= balance("traderBase", mint, trader, trader_base)
        gross = amount if is_buy else b * amount // (a + amount)
        fee = (gross + 99) // 100
        protocol_fee, compounding = fee // 5, (fee - fee // 5) // 2
        claiming = fee - protocol_fee - compounding
        net = gross - fee
        out = a * net // (b + net) if is_buy else net
        protocol += protocol_fee
        compound += compounding
        accrued += claiming
        checkpoint += (claiming << 128) // DELTA
        trader_base += out if is_buy else -amount
        a = A - trader_base
        b += (net if is_buy else -gross) + compounding
        after = balance("traderBase", mint, trader, trader_base) | vaults(a, b + protocol + accrued)
        tokens(action, before, after)
        assert rows[action]["deltas"][names["tokenBVault"]] == (amount if is_buy else -out)
        assert records[action]["signerDelta"] == ((-amount if is_buy else out) - records[action]["fee"]
                                                  - rows[action]["deltas"][names["traderBase"]])
        (parent, swap), = logs[action]
        stamp = unpack_from("<Q", swap, len(swap) - 24)[0]
        assert last <= stamp
        last = stamp
        assert parent == (4 if is_buy else 2)
        assert swap == (tag("event:EvtSwap2") + pool + bytes([int(is_buy), 2, 0])
                        + pack("<QQBQQQQ", amount, out, 0, amount, net if is_buy else amount, 0, out)
                        + u128(isqrt((b << 128) // a))
                        + pack("<10Q", claiming, protocol_fee, compounding, 0, amount, out, out, stamp, a, b))
        history[action] = dict(timestamp=stamp, amountIn=str(amount), amountOut=str(out), fee=fee)

    paid = (LOCKED * checkpoint) >> 128
    tokens("claim", retained | wrapped | vaults(a, b + protocol + accrued),
           retained | vaults(a, b + protocol + accrued - paid))
    assert logs["claim"] == [(2, tag("event:EvtClaimPositionFee") + pool + position + bytes(owner)
                              + pack("<QQ", 0, paid))]
    claim = rows["claim"]["deltas"]
    assert -claim[names["tokenBVault"]] == paid
    assert -claim[names["creatorQuote"]] == rows["open"]["deltas"][names["creatorQuote"]]
    assert claim[str(owner)] == paid - claim[names["creatorQuote"]] - records["claim"]["fee"]
    totals = dict(activation=activation, base=str(a), quote=str(b), vaultA=str(a), vaultB=str(b + protocol + accrued - paid),
                  protocol=str(protocol), compounded=str(compound), accrued=str(accrued), claimed=str(paid))
    assert report == dict(action="inspect", addresses=names, before=totals, locked=str(LOCKED), seed=str(B),
                          mint=str(mint), nft=str(nft), trader=str(trader), program=str(DAMM))
    return dict(traderFunding=records.pop("fund"), transactions=records,
                transactionFees=sum(v["fee"] for v in records.values()), swaps=history, afterClaim=totals)

def current(pool, minimum, creator):
    # One read suffices for the code, its loader metadata, pool, position and vaults.
    addresses = pool["addresses"]
    keys = [str(DAMM), str(program_data), addresses["pool"], addresses["position"],
            addresses["tokenAVault"], addresses["tokenBVault"]]
    rpc_url = common["RPC"]
    opts = dict(commitment="finalized", encoding="base64", minContextSlot=minimum)
    body = json.dumps(dict(jsonrpc="2.0", id=1, method="getMultipleAccounts", params=[keys, opts])).encode()
    with build_opener(common["Direct"]()).open(
            Request(rpc_url, data=body, headers={"Content-Type": "application/json"}), timeout=25) as response:
        assert response.status == 200 and response.geturl() == rpc_url
        raw = response.read(2_500_001)
    assert len(raw) <= 2_500_000
    reply = json.loads(raw, object_pairs_hook=common["no_duplicates"])
    assert reply["id"] == 1 and reply["jsonrpc"] == "2.0" and "error" not in reply
    result = reply["result"]
    slot = result["context"]["slot"]
    assert slot >= minimum and len(result["value"]) == len(keys)

    def get(index, owner, size, executable=False):
        account = result["value"][index]
        assert account["owner"] == str(owner) and account["executable"] is executable
        data, encoding = account["data"]
        data = b64decode(data, validate=True)
        assert encoding == "base64" and len(data) == size
        return data

    assert get(0, loader, 36, True) == pack("<I", 2) + bytes(program_data)
    code = get(1, loader, 45 + 1_559_448)
    assert code[:45] == pack("<IQB", 3, program_pin["deployedSlot"], 1) + bytes(pk(authority))
    assert sha256(code[45:]).hexdigest() == program_hash
    asset = pk(pool["mint"])
    state = get(2, DAMM, 1112)
    position = get(3, DAMM, 408)
    assert state[:8] == tag("account:Pool") and position[:8] == tag("account:Position")
    assert state[648:680] == bytes(pk(creator))
    assert state[168:232] == bytes(asset) + bytes(NATIVE)
    assert state[232:296] == bytes(pk(keys[4])) + bytes(pk(keys[5]))
    assert unpack_from("<Q", state, 472)[0] == pool["before"]["activation"]
    assert position[8:72] == bytes(pk(keys[2])) + bytes(pk(pool["nft"]))
    assert position[152:200] == bytes(32) + u128(LOCKED)
    total_locked = int.from_bytes(state[552:568], "little")
    assert int.from_bytes(state[360:376], "little") >= total_locked >= LOCKED > 0

    def vault(i, mint):
        data = get(i, TOKEN, 165)
        assert data[:64] == bytes(mint) + bytes(pk(addresses["poolAuthority"]))
        assert data[108] == 1
        return str(unpack_from("<Q", data, 64)[0])

    amounts = dict(vaultA=vault(4, asset), vaultB=vault(5, NATIVE))
    return dict(slot=slot, program=program_pin, position=keys[3], pool=keys[2], locked=str(LOCKED),
                poolPermanent=str(total_locked), unlocked="0", vested="0", **amounts,
                vaultsMatchAfterClaim=all(pool["before"][k] == v for k, v in amounts.items()))


def audit():
    proof = json.loads((DEV / "proof.json").read_text(encoding="utf-8-sig"), object_pairs_hook=common["no_duplicates"])
    assert proof["genesis"] == genesis
    steps = proof["steps"]
    labels = {row["label"]: row for row in steps}
    assert len(labels) == len(steps) == len({row["signature"] for row in steps})
    rows = {a: labels["fund_trader" if a == "fund" else "pool_" + a] for a in actions}
    signatures = [row["signature"] for row in rows.values()]
    assert all(str(Signature.from_string(sig)) == sig for sig in signatures)
    assert rpc("getGenesisHash") == genesis
    statuses = rpc("getSignatureStatuses", signatures, dict(searchTransactionHistory=True))
    receipts = {}
    last = 0
    for (action, row), status in zip(rows.items(), statuses["value"], strict=True):
        assert not row.get("simulationOnly") and last < row["slot"] <= statuses["context"]["slot"]
        assert status and status["slot"] == row["slot"]
        assert status["confirmationStatus"] == "finalized" and status["err"] is None
        last = row["slot"]
        receipts[action] = rpc("getTransaction", row["signature"],
                               dict(commitment="finalized", encoding="base64", maxSupportedTransactionVersion=0))
    history = replay(proof, rows, receipts)
    return dict(genesis=genesis, historical=history, current=current(proof["pool"], last, proof["payer"]))


if __name__ == "__main__":
    if len(sys.argv) != 1:
        raise SystemExit("No arguments supported")
    print(json.dumps(audit(), sort_keys=True))
