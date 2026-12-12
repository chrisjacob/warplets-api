"""Run only through the existing synthetic activation VM. No network or keys on disk."""
from base64 import b64encode
import json
from pathlib import Path
from struct import pack
from subprocess import check_output

from solders.instruction import Instruction
from solders.keypair import Keypair
from solders.pubkey import Pubkey
from solders.token import ID as TOKEN
from solders.token.state import Mint
from solders.transaction_metadata import FailedTransactionMetadata


def review(payload):
    return json.loads(check_output(["node", "--no-addons", "verify.mjs"], cwd=Path(__file__).resolve().parent,
                                   input=json.dumps(payload).encode()))


def campaign(market, vesting, d, reserves, expected_pin, release_pin, reference, activated):
    vm, mint, admin = market.vm, market.mint, market.admin
    send, account, ata, meta = (vesting[k] for k in ("send", "account", "ata", "meta"))
    member = Pubkey.from_string(d.claims[0]["wallet"])
    custodian = Keypair()
    principal = custodian.pubkey()
    market.signers[principal] = custodian
    roles = {name: owner for name, (owner, _) in reserves.items()}
    pinned = {name: str(owner) for name, owner in roles.items()}
    roles.update(member=member, principal=principal)
    for owner in [principal, *(k for k, _ in reserves.values())]:
        vm.airdrop(owner, 10_000_000)  # Local fee lamports only.
    send(vm, [account(admin, mint, principal)], admin, market.signers)
    assert d.amount(principal) == 0 and d.amount(member) == 10_000_000 * 10**9
    owners = {name: str(key) for name, key in roles.items()}
    pool = reference["tokenAVault"]
    addresses = [reference[k] for k in ("pool", "tokenAVault", "tokenBVault")]
    expected = {addr: activated[addr] for addr in addresses}
    source = dict(mint=str(mint), market=reference, releasePin=release_pin, reserveOwners=pinned, claims=d.claims)
    evidence = dict(source=source, expectedPin=expected_pin, owners=owners)
    plan = review(evidence)
    routes = dict(stake=("member", "principal"), unstake=("principal", "member"),
                  claimStake=("stake", "member"), claimEarn=("earn", "member"))

    def raw(key):
        value = vm.get_account(key)
        assert value.owner == TOKEN and not value.executable
        return dict(program=str(value.owner), address=str(key), data=b64encode(value.data).decode("ascii"))

    def snapshot():
        return dict(mint=raw(mint), **{k: raw(ata(mint, owner)) for k, owner in roles.items()})

    liquidity = market.balance(pool)
    buyer_amount = d.amount(market.buyers[0])
    assert liquidity + buyer_amount == 400_000_000 * 10**9
    bystanders = {Pubkey.from_string(c["wallet"]): int(c["claimed"]) for c in d.claims}
    assert bystanders.pop(member) == d.amount(member)
    assert len(bystanders) == 99 and set(bystanders) == set(d.wallets) - {member}
    initial = sum(bystanders.values())
    assert initial == 390_000_000 * 10**9

    def reconcile():
        supply = Mint.from_bytes(vm.get_account(mint).data)
        assert supply.mint_authority is None and supply.freeze_authority is None and supply.decimals == 9
        assert d.amount(d.dist) == d.amount(admin) == 0
        assert market.balance(pool) == liquidity and d.amount(market.buyers[0]) == buyer_amount
        assert all(d.amount(owner) == amount for owner, amount in bystanders.items())
        assert liquidity + buyer_amount + initial + sum(map(d.amount, roles.values())) == supply.supply
        return supply.supply

    reconcile()
    records = []
    for step in plan["steps"]:
        at, units, kind = step["at"], int(step["amount"]), step["kind"]
        window = []
        # This isolated market has no more trades. Stop on any change to
        # the market or either vault before authorizing a subsequent award.
        for tick in range(at - (300 if kind == "inspect" else 0), at + 1, 30):
            vm.warp_to_slot(vm.get_clock().slot + 1)
            market.time(tick)
            if kind == "inspect":
                accounts = vm.accounts(addresses)
                assert accounts == expected
                window.append(dict(at=vm.get_clock().unix_timestamp, slot=vm.get_clock().slot, accounts=accounts))
        record = dict(at=vm.get_clock().unix_timestamp, slot=vm.get_clock().slot, before=snapshot())
        if kind == "inspect":
            record["window"] = window
        if kind != "inspect":
            if kind == "burn":
                signer = roles[step["category"]]
                ix = Instruction(TOKEN, pack("<BQB", 15, units, 9), [
                    meta(ata(mint, signer), True), meta(mint, True), meta(signer, False, True)])
            else:
                signer, recipient = (roles[k] for k in routes[kind])
                ix = Instruction(TOKEN, pack("<BQB", 12, units, 9), [
                    meta(ata(mint, signer), True), meta(mint), meta(ata(mint, recipient), True),
                    meta(signer, False, True)])
            payout = kind in ("unstake", "claimStake", "claimEarn")
            payer = member if payout else signer
            tx, _ = send(vm, [ix], payer, market.signers)
            assert len(tx.signatures) == (2 if payout else 1) and tx.message.account_keys[0] == payer
            record.update(transaction=b64encode(bytes(tx)).decode("ascii"), after=snapshot())
            duplicate = vm.send_transaction(tx)
            assert isinstance(duplicate, FailedTransactionMetadata) and "AlreadyProcessed" in str(duplicate.err())
            assert record["after"] == snapshot()
        if kind != "burn":
            assert int(step["liquid"]) == d.amount(member)
            assert int(step["principal"]) == d.amount(principal)
        reconcile()
        records.append(record)
    result = review(dict(**evidence, records=records, planPin=plan["pin"], oracles=plan["oracles"]))
    assert not result["executable"] and result["simulated"]
    assert int(result["supply"]) == reconcile() == 10**18 - int(result["burned"])
    assert d.amount(principal) == d.amount(roles["cards"]) == d.amount(roles["earn"]) == 0
    assert d.amount(roles["stake"]) == int(result["roundingReserve"])
    print("PASS same mint campaign", json.dumps(result))
