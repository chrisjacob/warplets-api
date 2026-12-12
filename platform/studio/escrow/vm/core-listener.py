"""Offline Core registration and fixed Oracle result on a synthetic Card and collection."""
from base64 import b64decode, b64encode
import json
from pathlib import Path
from runpy import run_path
from subprocess import check_output

import solders
from solders.account import Account
from solders.pubkey import Pubkey

HERE = Path(__file__).resolve().parent
PROBES = HERE.parents[1] / "cards/probes"
CORE = Pubkey.from_string("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
# An executable test address already pinned by the lab. No callback program is needed for registration.
TARGET = Pubkey.from_string("CMAGAKJ67e9hRZgfC5SFTbZH8MgEmtqazKXjmkaJjWTJ")


def codec(keys, **options):
    packet = dict(keys=list(map(str, keys)), **options)
    return json.loads(check_output(["node", "--no-addons", "core-listener.mjs"],
                                   cwd=HERE, input=json.dumps(packet).encode()))


def main():
    if not __debug__ or solders.__version__ != "0.29.0":
        raise RuntimeError("Use the pinned solders lab with assertions enabled")
    now = 1_800_000_000
    lab = run_path(str(PROBES / "replay.py"))["initialize"](opens_at=now)
    vm, asset, collection = lab.vm, lab.assets[0], lab.collection
    admin, _, _, _, buyer, receiver = lab.keys[:6]
    clock = vm.get_clock()
    clock.unix_timestamp = now
    vm.set_clock(clock)
    lab.send("Card mint", lab.ops["mints"][0], buyer)
    assert lab.owner(asset) == buyer and buyer != admin
    assert vm.get_account(collection).data[1:33] == bytes(admin)
    assert vm.get_account(TARGET).executable
    oracle = Pubkey.new_unique()
    keys = [admin, collection, asset, buyer, TARGET, oracle, receiver]
    ops = codec(keys)
    # Fixed SDK-encoded V1 Pass data. No oracle writer or external program runs.
    data = b64decode(ops["oracleData"], validate=True)
    assert vm.get_account(oracle) is None
    vm.set_account(oracle, Account(vm.minimum_balance_for_rent_exemption(len(data)), data, Pubkey.new_unique()))
    initial = vm.get_account(oracle)
    scopes = {"asset": asset, "collection": collection}

    def snapshot():
        return {scope: vm.get_account(address) for scope, address in scopes.items()}

    # Try both registrations before any control adapter can affect another instruction.
    for kind in ("LifecycleHook", "LinkedLifecycleHook", "Oracle"):
        for scope in scopes:
            before = snapshot()
            assert all(state.owner == CORE for state in before.values())
            cash = vm.get_balance(admin)
            # Linked adapters belong to the collection. The asset instruction
            # rejects that target before checking feature availability.
            code = 0x2e if (scope, kind) == ("asset", "LinkedLifecycleHook") else 0x17
            expected = None if kind == "Oracle" else f"custom program error: {code:#x}"
            tx, result = lab.send(f"{scope} {kind}", ops[scope][kind], admin, expected)
            tx.verify()
            msg = tx.message
            assert msg.account_keys[:msg.header.num_required_signatures] == [admin]
            assert len(msg.instructions) == 1 and msg.account_keys[msg.instructions[0].program_id_index] == CORE
            after = snapshot()
            if expected:
                assert result.err().index == 0 and result.err().err.code == code
                assert before == after and cash - vm.get_balance(admin) == result.meta().fee()
            else:
                assert result.signature() == tx.signatures[0] and after[scope].data != before[scope].data
                assert all(after[s] == before[s] for s in scopes if s != scope)
                print(scope, "Oracle registered for Transfer and Burn")
    for action, owner in [("transfer", buyer), ("burn", receiver)]:
        before = snapshot()
        assert lab.owner(asset) == owner and vm.get_account(oracle) == initial
        encoded = {s: b64encode(state.data).decode("ascii") for s, state in before.items()}
        packets = codec(keys, action=action, after=encoded)
        if action == "transfer":
            assert packets["plain"] == lab.ops["transfer"]
        # Compare the generated low-level instruction to the plugin-aware builder.
        tx, result = lab.send(action + " without Oracle", packets["plain"], owner, "custom program error: 0x22")
        tx.verify()
        assert result.err().index == 0 and result.err().err.code == 0x22
        assert snapshot() == before and vm.get_account(oracle) == initial
        tx, result = lab.send(action + " with Oracle", packets["aware"], owner)
        tx.verify()
        assert tx.signatures[0] == result.signature()
        assert tx.message.account_keys[:tx.message.header.num_required_signatures] == [owner]
        assert vm.get_account(oracle) == initial
        if action == "transfer":
            assert lab.owner(asset) == receiver
        else:
            burned = vm.get_account(asset)
            assert burned is None or burned.data == bytes(1), len(burned.data)
        print(action, "accepted with read-only Oracle. Mock result unchanged.")
    print("PASS three NotAvailable, one InvalidPluginAdapterTarget, two decoded Oracle controls.")


if __name__ == "__main__":
    main()
