"""Generate short-lived activation evidence in the existing isolated local VM."""
from argparse import ArgumentParser
from pathlib import Path
from runpy import run_path
from subprocess import Popen, PIPE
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
activate = run_path(str(HERE / "pool.py"))["activate"]


def run(codec):
    market = lab["Market"](codec, [0])
    result = activate(lab, market, "founding" if args.founding else "regular")
    if args.example:
        EXAMPLE.parent.mkdir(parents=True, exist_ok=True)
        with EXAMPLE.open("x", encoding="utf-8", newline="\n") as file:
            json.dump(result, file, indent=2)
            file.write("\n")
        print("Created", EXAMPLE)
        print("Synthetic mint", result["receipt"]["mint"])
    print("PASS local activation", result["receiptSha256"])


with Popen(["node", "--no-addons", "packets.mjs"], cwd=lab["ROOT"], stdin=PIPE, stdout=PIPE,
           text=True, encoding="utf-8") as sdk:
    try:
        run(sdk)
    finally:
        sdk.stdin.close()
