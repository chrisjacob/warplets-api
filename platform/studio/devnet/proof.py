"""Shared checks for the fixed, disposable Devnet rehearsals. No wallet CLI."""
from base64 import b64decode, b64encode
from hashlib import sha256
import hmac
import json
import os
from pathlib import Path
from runpy import run_path
import time

from solders.hash import Hash
from solders.keypair import Keypair
from solders.pubkey import Pubkey
from solders.transaction import Transaction

HERE = Path(__file__).resolve().parent
env = run_path(str(HERE / "lab.py"))
rpc, STATE, FINAL, B64, GENESIS = (env[k] for k in ("rpc", "STATE", "FINAL", "B64", "GENESIS"))
pk = Pubkey.from_string
TOKEN = pk("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA")
ATA = pk("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL")
NATIVE = pk("So11111111111111111111111111111111111111112")
CLOCK = pk("SysvarC1ock11111111111111111111111111111111")
SYSTEM = Pubkey.default()
METEORA = json.loads((HERE.parent / "meteora/replay/pins.json").read_text())
AUTHORITIES = {
    "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG": "DHLXnJdACTY83yKwnUkeoDjqi4QBbsYGa1v8tJL76ViX",
    "presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj": "5unTfT2kssBuNvHPY6LbJfJpLqEcdMxGYLWHwShaeTLi",
}


def data(account):
    assert account and account["data"][1] == "base64" and not account["executable"]
    return b64decode(account["data"][0], validate=True)


def snapshot(keys, earliest=0):
    order = list(dict.fromkeys([CLOCK, *keys]))
    answer = rpc("getMultipleAccounts", list(map(str, order)), dict(**B64, minContextSlot=earliest))
    slot = answer["context"]["slot"]
    accounts = dict(zip(order, answer["value"], strict=True))
    clock = accounts.pop(CLOCK)
    assert clock["owner"] == "Sysvar1111111111111111111111111111111111111"
    raw = data(clock)
    assert len(raw) == 40 and int.from_bytes(raw[:8], "little") == slot >= earliest
    return slot, int.from_bytes(raw[32:], "little", signed=True), accounts


def attest(program):
    loader = pk("BPFLoaderUpgradeab1e11111111111111111111111")
    address = Pubkey.find_program_address([bytes(program)], loader)[0]
    slot, _, accounts = snapshot([program, address])
    code, page = accounts[program], accounts[address]
    assert code["owner"] == page["owner"] == str(loader) and code["executable"]
    assert b64decode(code["data"][0]) == bytes([2, 0, 0, 0]) + bytes(address)
    info = data(page)
    assert info[:4] == bytes([3, 0, 0, 0]) and info[12] == 1
    digest = sha256(info[45:]).hexdigest()
    authority = str(Pubkey.from_bytes(info[13:45]))
    assert digest == METEORA[str(program)] and authority == AUTHORITIES[str(program)]
    return dict(program=str(program), programData=str(address), slot=slot, sha256=digest,
                upgradeAuthority=authority, deployedSlot=int.from_bytes(info[4:12], "little"))


def identity():
    assert rpc("getGenesisHash") == GENESIS
    return env["wallet"]()


def role(name):
    # Domain-separated disposable keys. The unrelated payer seed stays in lab.py.
    path = STATE / "actors.dpapi"
    if not path.exists():
        sealed = env["dpapi"](os.urandom(32), True)
        with path.open("xb") as target:
            target.write(sealed)
    root = env["dpapi"](path.read_bytes(), False)
    return Keypair.from_seed(hmac.digest(root, (GENESIS + "/" + name).encode("ascii"), "sha256"))


def amount(account, mint, owner=None):
    raw = data(account)
    assert account["owner"] == str(TOKEN) and len(raw) == 165 and raw[:32] == bytes(mint)
    assert owner is None or raw[32:64] == bytes(owner)
    assert raw[108] == 1
    total = int.from_bytes(raw[64:72], "little")
    if mint == NATIVE:
        assert raw[109:113] == bytes([1, 0, 0, 0])
        assert int.from_bytes(raw[113:121], "little") + total == account["lamports"]
    return total


def supply(account):
    raw = data(account)
    assert account["owner"] == str(TOKEN) and len(raw) == 82
    assert raw[:4] == raw[46:50] == bytes(4) and raw[44:46] == bytes([9, 1])
    return int.from_bytes(raw[36:44], "little")


def rent(space):
    result = rpc("getMinimumBalanceForRentExemption", space, FINAL)
    assert 0 < result < 4_000_000
    return result


def save(path, record):
    with path.open("x", encoding="utf-8") as output:
        json.dump(record, output, sort_keys=True)
        output.flush()
        os.fsync(output.fileno())


def confirmed(signature, attempts=14):
    for n in range(attempts):
        if n:
            time.sleep(2)
        info = rpc("getSignatureStatuses", [signature], {"searchTransactionHistory": True})["value"][0]
        if not info:
            continue
        if info["confirmationStatus"] == "finalized":
            assert info["err"] is None, info["err"]
            receipt = rpc("getTransaction", signature, dict(**B64, maxSupportedTransactionVersion=0))
            if receipt:
                assert info["slot"] == receipt["slot"]
                return receipt
    raise RuntimeError("Unknown finality. Retain the intent and check the same signature.")


def reconcile(record):
    # No rebroadcast. Even an ambiguous RPC write leaves a durable signature.
    receipt = confirmed(record["signature"])
    raw = b64decode(receipt["transaction"][0], validate=True)
    assert sha256(raw).hexdigest() == record["sha256"]
    tx = Transaction.from_bytes(raw)
    tx.verify()
    assert str(tx.signatures[0]) == record["signature"]
    meta = receipt["meta"]
    assert meta["err"] is None and meta["fee"] == record["fee"]
    assert sum(meta["preBalances"]) - sum(meta["postBalances"]) == meta["fee"]
    keys = list(map(str, tx.message.account_keys))
    for key, delta in record["deltas"].items():
        idx = keys.index(key)
        assert meta["postBalances"][idx] - meta["preBalances"][idx] == delta
    return dict(**record, slot=receipt["slot"], blockTime=receipt["blockTime"],
                units=meta.get("computeUnitsConsumed"))


def step(label, signers, instructions, max_debit, verify, *, negative=None):
    # Called only by finite, reviewed profiles. No templates or addresses from a caller.
    assert label.isidentifier() and signers and instructions and rpc("getGenesisHash") == GENESIS
    path = STATE / (label + ".intent")
    payer = signers[0].pubkey()
    if path.exists():
        raise RuntimeError(f"Already recorded {label}. Use the receipt to resume, never repeat.")
    programs = {ix.program_id for ix in instructions}
    assert programs <= {SYSTEM, TOKEN, ATA, *map(pk, METEORA)}
    pins = [attest(key) for key in programs if str(key) in METEORA]
    keys = list(dict.fromkeys([payer, *(a.pubkey for ix in instructions for a in ix.accounts if a.is_writable)]))
    before_slot, _, before = snapshot(keys)
    block = rpc("getLatestBlockhash", dict(**FINAL, minContextSlot=before_slot))["value"]
    tx = Transaction.new_signed_with_payer(instructions, payer, signers, Hash.from_string(block["blockhash"]))
    tx.verify()
    wire = bytes(tx)
    assert len(wire) <= 1232 and len(tx.signatures) == len(signers)
    encoded = b64encode(wire).decode("ascii")
    result = rpc("simulateTransaction", encoded, dict(**B64, sigVerify=True, minContextSlot=before_slot,
                 accounts=dict(encoding="base64", addresses=list(map(str, keys)))))
    sim = result["value"]
    if negative is not None:
        assert sim["err"] == negative, sim["err"]
        _, _, after = snapshot(keys, before_slot)
        assert after == before
        print("EXPECTED only in simulation", label, sim["err"])
        return dict(label=label, simulationOnly=True, error=negative, slot=result["context"]["slot"])
    assert not sim["err"], (sim["err"], sim["logs"][-6:])
    predicted = dict(zip(keys, sim["accounts"], strict=True))
    # simulateTransaction can show a just-closed account as an empty system
    # account. At finality we independently require the expected disappearance.
    for key, view in predicted.items():
        if view is not None and view["lamports"] == 0:
            assert view["owner"] == str(SYSTEM) and not data(view) and view["space"] == 0
            predicted[key] = None
    verify(before, predicted)
    deltas = {str(k): (predicted[k] or {}).get("lamports", 0) - (before[k] or {}).get("lamports", 0)
              for k in keys}
    fee = -sum(deltas.values())
    assert 0 < fee == len(signers) * 5_000 and -deltas[str(payer)] <= max_debit, (deltas, fee)
    record = dict(label=label, signature=str(tx.signatures[0]), signer=str(payer),
                  sha256=sha256(wire).hexdigest(), bytes=len(wire), fee=fee, deltas=deltas,
                  simulationSlot=result["context"]["slot"], programs=pins)
    assert rpc("getGenesisHash") == GENESIS
    save(path, record)
    print("Submit once", label, record["signature"], flush=True)
    signature = rpc("sendTransaction", encoded, dict(encoding="base64", skipPreflight=False,
                    preflightCommitment="finalized", minContextSlot=before_slot, maxRetries=2))
    assert signature == record["signature"]
    final = reconcile(record)
    slot, _, actual = snapshot(keys, final["slot"])
    verify(before, actual)
    final["snapshotSlot"] = slot
    save(STATE / (label + ".final"), final)
    print("FINAL", label, final["slot"], final["fee"], flush=True)
    return final


def done(label):
    assert label.isidentifier()
    intent, complete = (STATE / (label + suffix) for suffix in (".intent", ".final"))
    if not intent.exists():
        assert not complete.exists()
        return None
    record = json.loads(intent.read_text())
    assert record["label"] == label
    if complete.exists():
        final = json.loads(complete.read_text())
        assert all(final[key] == value for key, value in record.items())
        return final
    # A receipt recovered after interruption proves the exact bytes on chain.
    # The caller still has to verify current state before the next step.
    final = reconcile(record)
    final["interrupted"] = True
    save(complete, final)
    return final


def fund(actor, payer, recipient):
    from solders.system_program import transfer, TransferParams
    total = {"buyer": 6_000_000, "trader": 6_000_000}[actor]
    label = "fund_" + actor
    if done(label):
        return
    source = payer.pubkey()
    assert recipient == role(actor).pubkey() and source != recipient

    def check(before, after):
        assert before[recipient] is None
        assert after[recipient]["owner"] == str(SYSTEM) and not data(after[recipient])
        assert after[recipient]["lamports"] == total
        assert before[source]["lamports"] - after[source]["lamports"] == total + 5_000

    ix = transfer(TransferParams(from_pubkey=source, to_pubkey=recipient, lamports=total))
    step(label, [payer], [ix], total + 5_000, check)


def wait_until(second):
    # A short, bounded, in-process wait for a known test window only.
    for _ in range(4):
        _, now, _ = snapshot([])
        if now >= second:
            return now
        remaining = second - now
        assert 0 < remaining <= 900
        print("Waiting on Devnet clock", remaining, "seconds", flush=True)
        time.sleep(remaining + 1)
    raise RuntimeError("Clock did not reach the target")
