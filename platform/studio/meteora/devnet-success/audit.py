"""Read-only audit of the 40-position native Devnet control. No wallet or RPC submission."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from runpy import run_path
from struct import pack, unpack_from
import sys
from urllib.request import Request, build_opener

from solders.message import Message
from solders.signature import Signature

HERE = Path(__file__).resolve().parent
DEV = HERE.parents[1] / "devnet"
sale = run_path(str(HERE.parent / "devnet-refund/audit.py"))
pool = run_path(str(HERE.parent / "devnet-pool/audit.py"))
profile = run_path(str(HERE / "adapter.py"))
common = sale["common"]
rpc, GENESIS, u64 = (common[k] for k in ("rpc", "GENESIS", "u64"))
pk, tag, message, LOADER = (sale[k] for k in ("pk", "tag", "message", "LOADER"))
PRESALE, DAMM, TOKEN, WSOL = (profile[k] for k in ("PRESALE", "DAMM", "TOKEN", "NATIVE"))
TOKEN22, LOCKED, DELTA, u128 = (pool[k] for k in ("TOKEN22", "LOCKED", "DELTA", "u128"))
PINS = {str(PRESALE): sale["PIN"], str(DAMM): pool["program_pin"]}
TOTAL, BASE, BID, FLOOR = 10**18, 400_000_000 * 10**9, 250_000, 10_000_000
COUNT, TERM, SHARE = 40, 30 * 86400, BASE // 40
MINT_RENT, ATA_RENT = 540_750, 754_475
ADMISSIONS = {f"admit_{i}": range(i, i + 5) for i in range(0, COUNT, 5)}
DEPOSITS = {f"bid_{i}": range(i, min(i + 3, COUNT)) for i in range(0, COUNT, 3)}
ACTIONS = ["mint", "setup", *ADMISSIONS, *DEPOSITS, "open", "claim"]


def reconstruct(creator, exact):
    """Generate the expected account graph and ordered legacy instructions without Node."""
    owner = pk(creator)
    mint, base, nft = (pk(exact[key]) for key in ("mint", "base", "nft"))
    buyers = list(map(pk, exact["owners"]))
    identities = [owner, mint, base, nft, *buyers]
    assert len(identities) == len(set(identities)) == COUNT + 4 and all(k.is_on_curve() for k in identities)
    start, end = u64(exact["start"]), u64(exact["end"])
    assert end == start + 780 and u64(exact["principal"]) == FLOOR == COUNT * BID
    assert exact["locked"] == str(LOCKED) and u64(exact["activation"]) >= end
    assert 0 < u64(exact["claimed"]) < SHARE
    names, rows, setup, group = profile["reference"](owner, mint, base, nft, buyers, MINT_RENT, start, end)
    assert names == exact["addresses"] and rows == exact["rows"]
    assert len(set(v for row in rows for v in row.values())) == COUNT * 3
    return {
        "mint": setup["mint"], "setup": setup["initialize"],
        **{name: group("admit", batch) for name, batch in ADMISSIONS.items()},
        **{name: group("sponsored", batch) for name, batch in DEPOSITS.items()},
        "open": group("open", []), "claim": group("claimSponsored", [0]),
    }


def verify_wire(proof, action, expected, step, receipt):
    creator = proof["payer"]
    required = {"slot", "fee", "units", "blockTime", "signer", "sha256", "bytes", "deltas"}
    assert required <= step.keys() and step["label"] == "exact_" + action
    record = common["check_step"](step, receipt, creator, {creator: 0}, {})
    msg = message(receipt)
    assert msg == Message.new_with_blockhash(expected, pk(creator), msg.recent_blockhash), action
    writes = {str(k.pubkey) for ix in expected for k in ix.accounts if k.is_writable}
    assert set(step["deltas"]) == writes | {creator}
    assert step["simulationSlot"] <= step["slot"] <= step["snapshotSlot"]
    programs = {str(ix.program_id) for ix in expected} & PINS.keys()
    assert len(step["programs"]) == len(programs) and {p["program"] for p in step["programs"]} == programs
    for pin in step["programs"]:
        assert pin == dict(**PINS[pin["program"]], slot=pin["slot"])
        assert pin["deployedSlot"] <= pin["slot"] <= step["simulationSlot"]
    return msg, record


def transfers(receipt, msg):
    """Decode direct legacy SPL token transfers from the sale and pool programs."""
    moves = []
    for group in receipt["meta"]["innerInstructions"]:
        parent = group["index"]
        program = msg.account_keys[msg.instructions[parent].program_id_index]
        if program not in (PRESALE, DAMM):
            continue
        for ix in group["instructions"]:
            if msg.account_keys[ix["programIdIndex"]] != TOKEN:
                continue
            raw = pool["b58decode"](ix["data"])
            if raw[0] not in (3, 12):  # Transfer or TransferChecked
                continue
            assert ix["stackHeight"] == 2
            accounts = [str(msg.account_keys[i]) for i in ix["accounts"]]
            if raw[0] == 12:
                assert len(raw) == 10 and raw[-1] == 9
                source, asset, destination, authority = accounts
            else:
                assert len(raw) == 9
                source, destination, authority = accounts
                asset = None
            moves.append((parent, source, destination, authority, unpack_from("<Q", raw, 1)[0], asset))
    return moves


def check_moves(receipt, msg, expected):
    actual = transfers(receipt, msg)
    for seen, wanted in zip(actual, expected, strict=True):
        assert seen[:5] == wanted[:5] and seen[5] in (None, wanted[5]), (seen, wanted)


def token_state(receipt, msg, before, after):
    keys = list(map(str, msg.account_keys))
    pool["token_rows"](receipt["meta"], keys, before, "pre")
    pool["token_rows"](receipt["meta"], keys, after, "post")


def token(account, asset, authority, amount, nft=False):
    return {account: (asset, authority, str(TOKEN22 if nft else TOKEN), 0 if nft else 9, str(amount))}


def cash(receipt, msg, address):
    index = msg.account_keys.index(pk(address))
    return tuple(receipt["meta"][key][index] for key in ("preBalances", "postBalances"))


def bids(exact, action, receipt, msg, logs, debit):
    group = DEPOSITS[action]
    a = exact["addresses"]
    vault, authority = a["quoteVault"], a["authority"]
    assert debit == BID * len(group)
    # The buyer authorizes the deposit and ATA closure. The sponsor alone
    # supplies principal, advances rent and pays fees in this test.
    signers = set(map(str, msg.account_keys[1:msg.header.num_required_signatures]))
    assert signers == {exact["owners"][i] for i in group}
    assert cash(receipt, msg, vault) == (ATA_RENT + group.start * BID, ATA_RENT + group.stop * BID)
    token_state(receipt, msg, token(vault, str(WSOL), authority, group.start * BID),
                token(vault, str(WSOL), authority, group.stop * BID))
    deposits, moves = [], []
    for j, i in enumerate(group):
        owner, row = exact["owners"][i], exact["rows"][i]
        assert cash(receipt, msg, row["quote"]) == (0, 0)
        before, after = cash(receipt, msg, owner)
        assert before == after
        parent = 5 * j + 3
        record = (tag("event:EvtDeposit") + bytes(pk(a["address"])) + bytes(pk(row["escrow"]))
                  + pack("<3Q", BID, BID, (i + 1) * BID) + bytes(pk(owner)) + bytes(8))
        deposits.append((parent, record))
        moves.append((parent, row["quote"], vault, owner, BID, str(WSOL)))
    assert logs == deposits
    check_moves(receipt, msg, moves)
    return signers


def opening(proof, group, receipt, msg, logs, debit):
    exact = proof["exact"]
    creator, mint, nft, a = proof["payer"], exact["mint"], exact["nft"], exact["addresses"]
    authority, pool_authority = a["authority"], a["poolAuthority"]
    prior = (token(a["creatorBase"], mint, creator, TOTAL - BASE)
             | token(a["quoteVault"], str(WSOL), authority, FLOOR))
    after = (token(a["creatorBase"], mint, creator, TOTAL - 2 * BASE)
             | token(a["quoteVault"], str(WSOL), authority, 0)
             | token(a["creatorQuote"], str(WSOL), creator, 0)
             | token(a["tokenAVault"], mint, pool_authority, BASE)
             | token(a["tokenBVault"], str(WSOL), pool_authority, FLOOR)
             | token(a["positionNftAccount"], nft, creator, 1, nft=True))
    token_state(receipt, msg, prior, after)
    check_moves(receipt, msg, [
        (1, a["quoteVault"], a["creatorQuote"], authority, FLOOR, str(WSOL)),
        (2, a["creatorBase"], a["tokenAVault"], creator, BASE, mint),
        (2, a["creatorQuote"], a["tokenBVault"], creator, FLOOR, str(WSOL)),
    ])
    assert cash(receipt, msg, a["quoteVault"]) == (ATA_RENT + FLOOR, ATA_RENT)
    assert cash(receipt, msg, a["creatorQuote"]) == (0, ATA_RENT)
    assert cash(receipt, msg, a["tokenBVault"]) == (0, ATA_RENT + FLOOR)
    # All creator cash outflow apart from network fees is account funding.
    new_accounts = [nft, *(a[k] for k in ("pool", "position", "positionNftAccount", "creatorQuote",
                                          "tokenAVault", "tokenBVault"))]
    new_cash = [cash(receipt, msg, key) for key in new_accounts]
    assert all(start == 0 < end for start, end in new_cash)
    assert debit == sum(end for _, end in new_cash) - FLOOR

    pool_id, position, owner = bytes(pk(a["pool"])), bytes(pk(a["position"])), bytes(pk(creator))
    withdrawal = tag("event:EvtCreatorWithdraw") + bytes(pk(a["address"])) + pack("<Q", FLOOR) + owner
    assert logs == [(1, withdrawal + bytes([2]))]
    # Direct initialization and permanent position lock are the final two
    # top-level instructions. Their self-CPI events bind this exact new pool.
    create = tag("event:EvtCreatePosition") + pool_id + owner + position + bytes(pk(nft))
    init = (tag("event:EvtInitializePool") + pool_id + bytes(pk(mint)) + bytes(WSOL) + owner * 2
            + bytes(32) + group[2].data[8:71] + bytes([1, 2]) + u128(DELTA) + u128(pool["profile"]["SQRT"])
            + pack("<QBBQQQQB", exact["activation"], 0, 0, BASE, FLOOR, BASE, FLOOR, 1))
    lock = tag("event:EvtPermanentLockPosition") + pool_id + position + u128(LOCKED) * 2
    assert pool["events"](receipt, msg) == [(2, create), (2, init), (3, lock)]


def first_claim(exact, receipt, msg, logs, debit):
    mint, a = exact["mint"], exact["addresses"]
    owner, position, amount = exact["owners"][0], exact["rows"][0], exact["claimed"]
    vault = a["baseVault"]
    assert set(map(str, msg.account_keys[1:msg.header.num_required_signatures])) == {owner}
    assert cash(receipt, msg, position["base"]) == (0, ATA_RENT)
    assert debit == ATA_RENT
    token_state(receipt, msg, token(vault, mint, a["authority"], BASE),
                token(vault, mint, a["authority"], BASE - amount) | token(position["base"], mint, owner, amount))
    check_moves(receipt, msg, [(1, vault, position["base"], a["authority"], amount, mint)])
    event = (tag("event:EvtClaim") + bytes(pk(a["address"])) + bytes(pk(position["escrow"]))
             + pack("<3Q", amount, amount, amount) + bytes(pk(owner)))
    assert logs == [(1, event)]

    # No timestamp is encoded in EvtClaim. Invert the whole-second linear
    # release, then verify that the result reproduces the actual integer claim.
    # The RPC's estimated block time can differ from the program clock.
    elapsed = (amount * TERM + SHARE - 1) // SHARE
    lag = exact["activation"] - exact["end"]
    assert 0 <= lag <= elapsed < TERM and SHARE * elapsed // TERM == amount
    from_activation = SHARE * (elapsed - lag) // TERM
    return dict(owner=owner, destination=position["base"], share=str(SHARE), credited=str(amount),
                vestingStart=exact["end"], activation=exact["activation"], activationLagSeconds=lag,
                inferredClaimTime=exact["end"] + elapsed, rpcBlockTime=receipt["blockTime"],
                unitsIfVestingBeganAtActivation=str(from_activation), acceleratedUnits=str(amount - from_activation))


def history(proof, rows, receipts):
    """Offline verification. Keys in both mappings are exact_* labels. No RPC calls."""
    creator, exact = proof["payer"], proof["exact"]
    assert proof["genesis"] == GENESIS
    expected = reconstruct(creator, exact)
    names = exact["addresses"]
    asset = exact["mint"]
    seen, records, last, claim = set(), {}, 0, None
    for action in ACTIONS:
        label = "exact_" + action
        step, receipt = rows[label], receipts[label]
        assert last < u64(step["slot"]) <= u64(exact["slot"]) and not step.get("simulationOnly")
        last = step["slot"]
        group = expected[action]
        msg, record = verify_wire(proof, action, group, step, receipt)
        logs = sale["events"](receipt, msg)
        debit = -record["signerDelta"] - record["fee"]
        assert debit > 0
        stamp = u64(record["blockTime"])
        if action in ("mint", "setup"):
            assert stamp < exact["start"]
        elif action in ("open", "claim"):
            assert stamp >= exact["end"]
        else:
            assert exact["start"] <= stamp < exact["end"]
        if action == "mint":
            token_state(receipt, msg, {}, token(names["creatorBase"], asset, creator, TOTAL))
            assert cash(receipt, msg, asset) == (0, MINT_RENT)
            assert cash(receipt, msg, names["creatorBase"]) == (0, ATA_RENT)
            assert debit == MINT_RENT + ATA_RENT
        elif action == "setup":
            token_state(receipt, msg, token(names["creatorBase"], asset, creator, TOTAL),
                        token(names["creatorBase"], asset, creator, TOTAL - BASE)
                        | token(names["baseVault"], asset, names["authority"], BASE)
                        | token(names["quoteVault"], str(WSOL), names["authority"], 0))
            check_moves(receipt, msg, [(0, names["creatorBase"], names["baseVault"], creator, BASE, asset)])
            init = [cash(receipt, msg, names[k]) for k in ("address", "baseVault", "quoteVault")]
            assert all(start == 0 < end for start, end in init)
            assert debit == sum(end for _, end in init) and init[1:] == [(0, ATA_RENT)] * 2
            registry = pack("<I3QH", 1, 1, 100_000_000, BASE, 0) + bytes(32)
            timing = pack("<QQBB4Q", 0, TERM, 2, 1, exact["start"], exact["end"], 100_000_000, FLOOR)
            created = tag("event:EvtPresaleVaultCreate") + bytes(pk(asset)) + bytes(WSOL) + registry + timing
            assert logs == [(0, created)]
        elif action in ADMISSIONS:
            token_state(receipt, msg, {}, {})
            assert cash(receipt, msg, names["operator"]) == (0, 0)
            rents = [cash(receipt, msg, exact["rows"][i]["escrow"]) for i in ADMISSIONS[action]]
            assert all(start == 0 < end for start, end in rents) and debit == sum(end for _, end in rents)
            operator = (tag("event:EvtOperatorCreate") + bytes(pk(creator)) + bytes(pk(names["operator"]))
                        + bytes(pk(exact["base"])))
            escrow = tag("event:EvtEscrowCreate") + bytes(pk(names["address"]))
            events = [(j, escrow + bytes(pk(exact["owners"][i])) + pack("<BQ", 2, i + 1))
                      for j, i in enumerate(ADMISSIONS[action], 1)]
            assert logs == [(0, operator), *events]
        elif action in DEPOSITS:
            signed = bids(exact, action, receipt, msg, logs, debit)
            assert not seen.intersection(signed)
            seen.update(signed)
        elif action == "open":
            opening(proof, group, receipt, msg, logs, debit)
        else:
            claim = first_claim(exact, receipt, msg, logs, debit)
        records[label] = dict(slot=last, signature=step["signature"], fee=record["fee"], sponsorDebit=debit)
    assert seen == set(exact["owners"]) and len(seen) == COUNT
    assert len(set(record["signature"] for record in records.values())) == len(ACTIONS)
    fees = sum(r["fee"] for r in records.values())
    debit = sum(r["sponsorDebit"] for r in records.values())
    return dict(transactions=records, buyerSignatures=len(seen), sponsor=creator, principal=FLOOR,
                principalIntoPool=FLOOR, creatorQuoteRetained=0, transactionFees=fees,
                accountFunding=debit - FLOOR, sponsorTotalDebit=debit + fees, firstClaim=claim)


def snapshot(names, minimum):
    """Read all pins, positions and balances at one finalized slot. No user-configurable endpoint."""
    assert 1 <= len(names) == len(set(names.values())) <= 100
    params = [list(names.values()), dict(commitment="finalized", encoding="base64", minContextSlot=minimum)]
    body = json.dumps(dict(jsonrpc="2.0", id=1, method="getMultipleAccounts", params=params)).encode()
    url = common["RPC"]
    request = Request(url, data=body, headers={"Content-Type": "application/json"})
    with build_opener(common["Direct"]()).open(request, timeout=30) as response:
        assert response.geturl() == url and response.status == 200
        raw = response.read(3_700_001)
    assert len(raw) <= 3_700_000
    reply = json.loads(raw, object_pairs_hook=common["no_duplicates"])
    assert reply["jsonrpc"] == "2.0" and reply["id"] == 1 and "error" not in reply
    slot = reply["result"]["context"]["slot"]
    assert slot >= minimum
    return slot, dict(zip(names, reply["result"]["value"], strict=True))


def current(proof):
    """Check current finalized evidence separately from the historical account changes."""
    exact, creator = proof["exact"], pk(proof["payer"])
    reconstruct(proof["payer"], exact)
    a = exact["addresses"]
    # Intentionally omit general-purpose creator accounts, buyer ATAs and
    # inventory. Subsequent fee claims, reserve payments and sales are valid.
    addresses = {name: a[name] for name in ("address", "baseVault", "quoteVault", "pool", "position",
                                             "tokenAVault", "tokenBVault")}
    addresses["mint"] = exact["mint"]
    for i, row in enumerate(exact["rows"]):
        addresses[f"buyer{i}"] = row["escrow"]
    for key, pin in PINS.items():
        addresses[key] = key
        addresses[key + "_data"] = pin["programData"]
    slot, accounts = snapshot(addresses, u64(exact["slot"]))

    def read(name, owner, length, executable=False):
        account = accounts[name]
        assert account and account["owner"] == str(owner) and account["executable"] is executable, name
        encoded, encoding = account["data"]
        raw = b64decode(encoded, validate=True)
        assert encoding == "base64" and len(raw) == length, name
        return raw

    for program, length in [(PRESALE, 774_288), (DAMM, 1_559_448)]:
        pin = PINS[str(program)]
        assert read(str(program), LOADER, 36, True) == pack("<I", 2) + bytes(pk(pin["programData"]))
        page = read(str(program) + "_data", LOADER, 45 + length)
        assert page[:45] == pack("<IQB", 3, pin["deployedSlot"], 1) + bytes(pk(pin["upgradeAuthority"]))
        assert sha256(page[45:]).hexdigest() == pin["sha256"]

    state = read("address", PRESALE, 1272)
    asset, address = pk(exact["mint"]), pk(a["address"])
    assert state[:8] == tag("account:Presale")
    assert state[8:200] == b"".join(map(bytes, [creator, WSOL, asset, pk(a["baseVault"]),
                                                pk(a["quoteVault"]), pk(exact["base"])]))
    assert state[201:203] == bytes([1, 2])
    assert unpack_from("<7Q", state, 208) == (100_000_000, FLOOR, exact["start"], exact["end"], BASE, FLOOR, COUNT)
    assert unpack_from("<2Q", state, 272) == (0, TERM)
    assert unpack_from("<2Q", state, 304) == (exact["end"], exact["end"] + TERM)
    assert state[352:357] == bytes([1, 0, 0, 1, 0]) and state[358:360] == bytes(2)
    paid = []
    for i, owner in enumerate(exact["owners"]):
        data = read(f"buyer{i}", PRESALE, 200)
        assert data[:72] == tag("account:Escrow") + bytes(address) + bytes(pk(owner))
        principal, claimed, refund_flag, registry = unpack_from("<QQBB", data, 72)
        assert principal == BID and 0 <= claimed <= SHARE and registry == 0 and refund_flag in (0, 1)
        assert unpack_from("<Q", data, 104)[0] == BID and unpack_from("<Q", data, 120)[0] == 0
        paid.append(claimed)
    assert paid[0] >= exact["claimed"]
    assert unpack_from("<3Q", state, 320) == (sum(paid), 0, 0)
    assert unpack_from("<8QH", state, 472) == (BASE, FLOOR, COUNT, sum(paid), 0, 1, 100_000_000, 0, 0)
    mint = read("mint", TOKEN, 82)
    assert mint[:4] == mint[46:50] == bytes(4) and mint[44:46] == bytes([9, 1])
    assert unpack_from("<Q", mint, 36)[0] <= TOTAL

    def amount(name, token_mint, authority):
        data = read(name, TOKEN, 165)
        assert data[:64] == bytes(token_mint) + bytes(pk(a[authority]))
        assert data[108] == 1
        return unpack_from("<Q", data, 64)[0]

    base_remaining = amount("baseVault", asset, "authority")
    assert base_remaining >= BASE - sum(paid)
    quote_remaining = amount("quoteVault", WSOL, "authority")
    p, pos = read("pool", DAMM, 1112), read("position", DAMM, 408)
    assert p[:8] == tag("account:Pool") and p[168:232] == bytes(asset) + bytes(WSOL)
    assert p[232:296] == bytes(pk(a["tokenAVault"])) + bytes(pk(a["tokenBVault"]))
    assert p[648:680] == bytes(creator) and unpack_from("<Q", p, 472)[0] == exact["activation"]
    assert pos[:72] == tag("account:Position") + bytes(pk(a["pool"])) + bytes(pk(exact["nft"]))
    assert pos[152:200] == bytes(32) + u128(LOCKED)
    assert int.from_bytes(p[360:376], "little") >= int.from_bytes(p[552:568], "little") >= LOCKED
    return dict(slot=slot, programs=list(PINS.values()), sale=a["address"], escrows=len(paid),
                cumulativeUnits=str(sum(paid)), firstBeneficiaryCumulative=str(paid[0]),
                saleBase=str(base_remaining), saleQuote=str(quote_remaining),
                pool=a["pool"], position=a["position"], permanentlyLocked=str(LOCKED), unlocked="0",
                poolBase=str(amount("tokenAVault", asset, "poolAuthority")),
                poolQuote=str(amount("tokenBVault", WSOL, "poolAuthority")))


def audit():
    path = DEV / "proof.json"
    proof = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=common["no_duplicates"])
    assert proof["genesis"] == GENESIS
    reconstruct(proof["payer"], proof["exact"])
    labels = {r["label"]: r for r in proof["steps"]}
    assert len(labels) == len(proof["steps"]) == len({r["signature"] for r in proof["steps"]})
    rows = {"exact_" + name: labels["exact_" + name] for name in ACTIONS}
    signatures = [row["signature"] for row in rows.values()]
    assert all(str(Signature.from_string(sig)) == sig for sig in signatures)
    assert rpc("getGenesisHash") == GENESIS
    statuses = rpc("getSignatureStatuses", signatures, dict(searchTransactionHistory=True))
    receipts = {}
    for (label, row), status in zip(rows.items(), statuses["value"], strict=True):
        assert status and status["confirmationStatus"] == "finalized" and status["err"] is None
        assert status["slot"] == row["slot"] <= statuses["context"]["slot"]
        receipts[label] = rpc("getTransaction", row["signature"],
                              dict(commitment="finalized", encoding="base64", maxSupportedTransactionVersion=0))
    return dict(genesis=GENESIS, historical=history(proof, rows, receipts), current=current(proof))


if __name__ == "__main__":
    if len(sys.argv) != 1:
        raise SystemExit("No arguments supported")
    print(json.dumps(audit(), sort_keys=True))
