"""Shared ephemeral VM pool capture. No wallet import or network client."""
from base64 import b64encode, b64decode
from copy import deepcopy
from pathlib import Path
from subprocess import check_output
from solders.pubkey import Pubkey
import json

HERE = Path(__file__).resolve().parent


class Recorder:
    def __init__(self, vm):
        self.vm = vm

    def __getattr__(self, name):
        return getattr(self.vm, name)

    def send_transaction(self, transaction):
        self.packet = b64encode(bytes(transaction)).decode()
        return self.vm.send_transaction(transaction)

    def accounts(self, addresses):
        result = {}
        for address in addresses:
            account = self.vm.get_account(Pubkey.from_string(address))
            assert account and not account.executable
            result[address] = dict(owner=str(account.owner), lamports=str(account.lamports),
                                   data=b64encode(account.data).decode())
        return result


def endpoint_schedule(ops):
    init = ops["create"][-2]
    curves = json.loads(check_output(["node", "--no-addons", "schedules.mjs"],
                                    cwd=HERE.parent / "meteora" / "schedule",
                                    input=init["data"], text=True, encoding="ascii"))
    init["data"] = next(c["initializer"] for c in curves if c["name"] == "exact-10")
    return ops


def activate(lab, market, sale_id, funding=None, stop_on_rollback=False):
    SOL, START = lab["SOL"], lab["START"]
    market.time(START-10)
    ops = endpoint_schedule(market.build("pool"))
    init = ops["create"][-2]
    vm = market.vm = Recorder(market.vm)
    expected = dict(saleId=sale_id, at=START, createdAt=START-10,
                    lpQuote=str(120*SOL), lpTokens=str(lab["ALLOCATION"]),
                    creator=str(market.admin), mint=str(market.mint),
                    trader=str(market.buyers[0]), positionMint=market.input["keys"][4])
    addresses = [expected["mint"], lab["NATIVE"], expected["positionMint"], init["keys"][2]["pubkey"],
                 market.accounts["creatorBase"], market.accounts["creatorQuote"]]
    addresses.extend(ops[k] for k in ["pool", "position", "tokenAVault", "tokenBVault"])
    assert vm.get_clock().unix_timestamp == expected["createdAt"]
    prefix = []
    if funding is not None:
        source, instruction = funding
        expected["fundingFrom"] = str(source)
        prefix = [instruction]
        # Make the last lock fail, after the contribution transfer, wrapping
        # and pool creation have all been attempted. The VM must roll back.
        before = vm.get_balance(source)
        damaged = deepcopy(ops["create"])
        damaged[-1]["data"] = b64encode(bytes(8)).decode()
        failed = market.send("invalid final lock", prefix + damaged, error="failed")
        assert "InstructionError((6," in str(failed.err()), failed.err()
        assert vm.get_balance(source) == before and vm.get_account(Pubkey.from_string(ops["pool"])) is None
        assert market.balance("creatorBase") == 10**18 and market.balance("creatorQuote") == 0
        unused = [expected["positionMint"], init["keys"][2]["pubkey"], ops["position"],
                  ops["tokenAVault"], ops["tokenBVault"], market.accounts["creatorQuote"]]
        assert all(vm.get_account(Pubkey.from_string(address)) is None for address in unused)
        if stop_on_rollback:
            return None
    landed = market.send("create and lock", prefix + ops["create"])
    if funding is not None:
        assert vm.get_balance(source) == before - int(expected["lpQuote"])
        print("atomic creation", len(b64decode(vm.packet)), "bytes", landed.compute_units_consumed(), "CU")
    creation = dict(packet=vm.packet, at=vm.get_clock().unix_timestamp, accounts=vm.accounts(addresses))
    market.time(START-1)
    market.send("one second early", ops["buy"], market.buyers[0], "PoolDisabled")
    assert vm.accounts(addresses) == creation["accounts"]
    market.time(START)
    market.send("public-style buy", ops["buy"], market.buyers[0])
    activation = dict(packet=vm.packet, at=vm.get_clock().unix_timestamp,
                      accounts=vm.accounts(addresses + [ops["traderBase"]]))
    observation = dict(image=lab["PINS"][ops["create"][-2]["program"]], creation=creation,
                       activation=activation)
    # Only signed public transaction bytes and synthetic account snapshots
    # cross this pipe. The returned receipt excludes all packets and signatures.
    result = json.loads(check_output(["node", "--no-addons", "inspect.probe.mjs"], cwd=HERE,
                                    input=json.dumps(dict(expected=expected, observation=observation)),
                                    text=True, encoding="utf-8"))
    assert set(result) == {"receipt", "receiptSha256"}
    if funding is not None:
        result["observation"] = observation
    return result
