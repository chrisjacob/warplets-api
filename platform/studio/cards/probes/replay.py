"""Execute pinned Metaplex ELF images only in a disposable local LiteSVM."""
from base64 import b64decode
from hashlib import sha256
import json
from pathlib import Path
from subprocess import check_output
from types import SimpleNamespace

from solders.instruction import AccountMeta, Instruction
from solders.keypair import Keypair
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.system_program import TransferParams, transfer
from solders.transaction import Transaction
from solders.transaction_metadata import FailedTransactionMetadata

if not __debug__:
    raise RuntimeError("Run without optimization so that assertions remain enabled")
root = Path(__file__).resolve().parent


def initialize(opens_at=None):
    """Load the full sellout fixture or a compact machine for historical draw tests."""
    vm = LiteSVM()
    assert vm.get_sigverify()
    pins = json.loads((root / "pins.json").read_text())
    for address, digest in pins.items():
        binary = (root / ".local" / f"{address}.so").read_bytes()
        assert sha256(binary).hexdigest() == digest, "Program bytes changed"
        vm.add_program(Pubkey.from_string(address), binary)

    # Ephemeral keypairs never leave this process. No RPC client or wallet input.
    asset_start = 6
    extra_wallet_start = asset_start + (1001 if opens_at is None else 11)
    signers = [Keypair() for _ in range(extra_wallet_start + (99 if opens_at is None else 0))]
    keys = [s.pubkey() for s in signers]
    by_address = dict(zip(keys, signers))
    admin, machine, collection, destination, buyer, receiver = keys[:6]
    assets = keys[asset_start:extra_wallet_start]
    # Minter 2 has nine remaining mints. 98 other minters take ten each.
    # Include a fresh 101st minter to verify the supply boundary after sellout.
    minters = [5] * 9 + [i for i in range(extra_wallet_start, len(keys) - 1) for _ in range(10)] + [len(keys) - 1]
    if opens_at is not None:
        minters = []
    for account in (admin, buyer, receiver, destination, *keys[extra_wallet_start:]):
        vm.airdrop(account, 10_000_000_000)
        assert vm.get_balance(account) == 10_000_000_000
    inputs = {"keys": list(map(str, keys)), "rent": vm.minimum_balance_for_rent_exemption(17790),
              "minters": minters}
    if opens_at is not None:
        inputs["opensAt"] = opens_at
    payload = json.dumps(inputs)
    ops = json.loads(check_output(["node", "--no-addons", "packets.mjs"], cwd=root, input=payload.encode()))
    counter = Pubkey.from_string(ops["counter"])
    guard = Pubkey.from_string(ops["candyGuard"])
    wire_bytes = []

    def send(label, packets, payer=admin, error=None, payment=None):
        required = {payer}
        instructions = []
        if payment is not None:
            required.add(buyer)
            instructions.append(transfer(TransferParams(from_pubkey=buyer, to_pubkey=destination, lamports=payment)))
        for packet in packets:
            metas = [AccountMeta(Pubkey.from_string(k["pubkey"]), k["isSigner"], k["isWritable"])
                     for k in packet["keys"]]
            required.update(meta.pubkey for meta in metas if meta.is_signer)
            instructions.append(Instruction(Pubkey.from_string(packet["program"]), b64decode(packet["data"]), metas))
        tx = Transaction.new_signed_with_payer(instructions, payer, [by_address[p] for p in required],
                                               vm.latest_blockhash())
        assert len(bytes(tx)) <= 1232, (label, len(bytes(tx)))
        wire_bytes.append(len(bytes(tx)))
        result = vm.send_transaction(tx)
        if isinstance(result, FailedTransactionMetadata):
            logs = "\n".join(result.meta().logs())
            if error is None or error not in logs:
                raise RuntimeError(f"{label} failed: {result.err()}\n{logs}")
            if payment is not None:
                assert "InstructionError((2," in str(result.err()), result.err()
            print(label, "rejected", error)
        else:
            assert error is None, f"{label} should have failed"
        vm.expire_blockhash()
        return tx, result

    def count():
        return int.from_bytes(vm.get_account(counter).data, "little")

    def owner(asset):
        return Pubkey.from_bytes(vm.get_account(asset).data[1:33])

    setup_start = vm.get_balance(admin)
    send("create collection", ops["setup"])
    send("initialize wrapped machine", ops["create"])
    assert len(vm.get_account(machine).data) == 17790
    assert len(vm.get_account(guard).data) == 164
    assert vm.get_account(machine).data[40:72] == bytes(guard)
    assert int.from_bytes(vm.get_account(machine).data[112:120], "little") == 1000
    for packet in ops["load"]:
        send("load 40 config lines", packet)
    print("Simulated setup debit in lamports:", setup_start - vm.get_balance(admin))
    return SimpleNamespace(vm=vm, keys=keys, machine=machine, collection=collection, guard=guard,
                           ops=ops, counter=counter, send=send, count=count, owner=owner,
                           assets=assets, minters=minters, wire_bytes=wire_bytes)


if __name__ == "__main__":
    lab = initialize()
    admin, machine, collection, destination, buyer, receiver = lab.keys[:6]
    vm, ops, counter, send, count, owner = lab.vm, lab.ops, lab.counter, lab.send, lab.count, lab.owner
    keys, assets, minters, wire_bytes = lab.keys, lab.assets, lab.minters, lab.wire_bytes
    send("duplicate mint-limit ID", ops["duplicate"], error="DuplicatedMintLimitId")

    clock = vm.get_clock()
    clock.unix_timestamp = 1_799_999_999
    vm.set_clock(clock)
    send("one second early", ops["mints"][0], buyer, "MintNotLive")
    clock.unix_timestamp += 1
    vm.set_clock(clock)
    send("wrong payment destination", ops["wrongPayment"], buyer, "PublicKeyMismatch")
    assert vm.get_account(counter) is None and vm.get_account(assets[0]) is None
    initial = vm.get_balance(destination)
    assert initial == 10_000_000_000
    for i in range(10):
        before = vm.get_balance(buyer)
        send(f"mint {i+1}", ops["mints"][i], buyer)
        if i < 2:
            print(f"Simulated mint {i+1} lamports:", before - vm.get_balance(buyer), "bytes:", wire_bytes[-1])
        assert count() == i + 1 and owner(assets[i]) == buyer
        assert vm.get_balance(destination) - initial == (i + 1) * 10_000_000
    send("change machine count as holder", ops["resizeByOwner"], buyer, "ConstraintHasOne")
    send("change config-line count as machine authority", ops["resizeByAuthority"], admin, "CannotChangeNumberOfLines")
    send("submit guard update as holder", ops["ownerGuard"], buyer, "ConstraintHasOne")
    send("direct transfer", ops["transfer"], buyer)
    assert owner(assets[0]) == receiver and count() == 10
    send("mint eleven", ops["mints"][10], buyer, "AllowedMintLimitReached")
    send("different payer", ops["sponsored"], admin, "AllowedMintLimitReached")
    assert vm.get_balance(destination) - initial == 100_000_000 and vm.get_account(assets[10]) is None
    send("gift by new minter", ops["gift"], receiver)
    assert owner(assets[10]) == buyer and count() == 10
    assert vm.get_balance(destination) - initial == 110_000_000
    send("gift transfer back", ops["returnGift"], receiver)
    assert all(owner(asset) == buyer for asset in assets[:11]) and count() == 10
    assert int.from_bytes(vm.get_account(machine).data[104:112], "little") == 11

    send("install attributes", ops["reveal"])
    pair = assets[1:3]
    prior = [vm.get_account(a).data for a in pair]
    before = vm.get_balance(destination)
    # Illustrative lamports only. No conversion from the actual upgrade fee.
    fee = 123_456
    send("invalid second mutation", ops["invalidPair"], error="custom program error: 0x1a", payment=fee)
    assert prior == [vm.get_account(a).data for a in pair]
    assert vm.get_balance(destination) == before
    send("two authorized mutations", ops["validPair"], payment=fee)
    print("Atomic payment and pair update bytes:", wire_bytes[-1])
    assert vm.get_balance(destination) == before + fee
    for asset, level, original in zip(pair, (2, 4), prior):
        changed = vm.get_account(asset).data
        assert changed != original and owner(asset) == buyer
        assert b"Level\x01\x00\x00\x00" + str(level).encode() in changed
    for i, (packets, minter) in enumerate(zip(ops["remaining"][:-1], minters[:-1], strict=True), 11):
        send(f"mint {i+1}", packets, keys[minter])
        assert owner(assets[i]) == keys[minter]
    send("sold out", ops["remaining"][-1], keys[minters[-1]], "CandyMachineEmpty")
    assert vm.get_account(assets[-1]) is None
    assert int.from_bytes(vm.get_account(machine).data[104:112], "little") == 1000
    assert vm.get_balance(destination) - initial == 1000 * 10_000_000 + fee
    print("Maximum transaction bytes:", max(wire_bytes))
    print("PASS local LiteSVM. 1,000 mints, 100 minters, transfers, atomic payment + metadata rollback.")
