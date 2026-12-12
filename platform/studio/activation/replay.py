"""Generate short-lived activation evidence in the existing isolated local VM."""
from argparse import ArgumentParser
from base64 import b64encode
from pathlib import Path
from runpy import run_path
from subprocess import check_output, Popen, PIPE
import json

HERE = Path(__file__).resolve().parent
parser = ArgumentParser()
parser.add_argument("--example", action="store_true", help="Exclusively create the public example receipt")
parser.add_argument("--founding", action="store_true", help="Bind an independent replay to the founding rehearsal")
args = parser.parse_args()
EXAMPLE = HERE.parents[1] / ".local" / ("activation-founding.json" if args.founding else "activation-example.json")
if args.example and EXAMPLE.exists():
    raise FileExistsError("The existing example is preserved. Use the default in-memory run.")
# This also runs the earlier pinned-image self-tests. Keep their account setup,
# signature verification, wire-size bounds and SDK instruction builder intact.
lab = run_path(str(HERE.parent / "meteora" / "replay" / "replay.py"))
Market, pk, SOL, START = (lab[k] for k in ("Market", "pk", "SOL", "START"))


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
            account = self.vm.get_account(pk(address))
            assert account and not account.executable
            result[address] = dict(owner=str(account.owner), lamports=str(account.lamports),
                                   data=b64encode(account.data).decode())
        return result


def run(codec):
    market = Market(codec, [0])
    ops = market.build("pool")
    init = ops["create"][-2]
    curves = json.loads(check_output(["node", "--no-addons", "schedules.mjs"],
                                    cwd=HERE.parent / "meteora" / "schedule",
                                    input=init["data"], text=True, encoding="ascii"))
    init["data"] = next(c["initializer"] for c in curves if c["name"] == "exact-10")
    vm = market.vm = Recorder(market.vm)
    expected = dict(saleId="founding" if args.founding else "regular", at=START, createdAt=START-10,
                    lpQuote=str(120*SOL), lpTokens=str(lab["ALLOCATION"]),
                    creator=str(market.admin), mint=str(market.mint),
                    trader=str(market.buyers[0]), positionMint=market.input["keys"][4])
    addresses = [expected["mint"], lab["NATIVE"], expected["positionMint"], init["keys"][2]["pubkey"],
                 market.accounts["creatorBase"], market.accounts["creatorQuote"]]
    addresses.extend(ops[k] for k in ["pool", "position", "tokenAVault", "tokenBVault"])
    assert vm.get_clock().unix_timestamp == expected["createdAt"]
    market.send("create and lock", ops["create"])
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
    if args.example:
        EXAMPLE.parent.mkdir(parents=True, exist_ok=True)
        with EXAMPLE.open("x", encoding="utf-8", newline="\n") as file:
            json.dump(result, file, indent=2)
            file.write("\n")
        print("Created", EXAMPLE)
        print("Synthetic mint", expected["mint"])
    print("PASS local activation", result["receiptSha256"])


with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        run(sdk)
    finally:
        sdk.stdin.close()
