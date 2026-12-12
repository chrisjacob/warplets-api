"""Cross-check each synthetic case with closed-form amounts, without a live wallet."""
from hashlib import sha256
import json
from pathlib import Path
import runpy
import subprocess
import unittest

HERE = Path(__file__).resolve().parent
verify = runpy.run_path(str(HERE / "check.py"))["verify"]
SOL = 10**9
TOKEN_CAP = 10_000_000 * 10**9

# Generate private receipts in memory. Only the public synthetic inputs, roots
# and proofs cross the process boundary. Python receives no reference output file or seed.
GENERATE = r"""
import {createHash,randomBytes} from 'node:crypto';
import {examples} from '../cases.mjs';
import {SOURCE,encode} from '../format.mjs';
import {propose} from '../propose.mjs';
import {reviewBatch,reviewReceipt} from './review.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const {inputs}=await examples();
const groups=Map.groupBy(inputs.trimEnd().split('\n').slice(1).map(row=>row.split('\t')),row=>row[0]);
const batches={};
for(const [name,rows] of groups) {
  const source=encode([SOURCE,name,'close',1_700_000_000,100_000_000])+
    rows.map(([,id,gross,withdrawn,eligible])=>encode([id,BigInt(gross)-BigInt(withdrawn),eligible])).join('');
  const file=Buffer.from(await propose([Buffer.from(source)]));
  const pins={ledgerSha256:sha(source),manifestSha256:sha(file),seed:randomBytes(32)};
  const {root}=await reviewReceipt([file],pins);
  const proofs=await reviewBatch([file],{...pins,root},rows.map(row=>row[1]));
  batches[name]={root,proofs};
}
console.log(JSON.stringify({inputs,batches}));
"""


def entitlement(name, number):
    # Only these eight hand-computable cases, no general allocation algorithm.
    if name == "mixed":
        if number <= 10:
            return 3 * SOL, TOKEN_CAP
        # 90 equal buyers split the remaining 300M. First 30 get one extra atom.
        units, extra = divmod(30 * TOKEN_CAP, 90)
        return SOL, units + (number - 10 <= extra)
    if name == "rounding":
        # 41 equal bids. Each accepted lamport corresponds to 10^6 token atoms.
        base, extra = divmod(400 * SOL, 41)
        accepted = base + (number <= extra)
        return accepted, accepted * 10**6
    if name in ("exactFloor", "withdrawExact"):
        return SOL, TOKEN_CAP
    if name in ("tooFew", "lostAccess", "belowFloor", "withdrawOneMore"):
        return 0, 0
    raise ValueError("Unknown example")


class Examples(unittest.TestCase):
    def test_each_wallet(self):
        raw = subprocess.check_output(["node", "--no-addons", "--input-type=module"],
                                      cwd=HERE, input=GENERATE.encode("ascii"))
        data = json.loads(raw)
        inputs, batches = data["inputs"], data["batches"]
        self.assertEqual(sha256(inputs.encode("ascii")).hexdigest(),
                         "e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b")
        self.assertEqual(len(batches), 8)
        self.assertEqual(sum(len(group["proofs"]) for group in batches.values()), 379)
        for line in inputs.splitlines()[1:]:
            name, wallet, gross, withdrawn, eligible = line.split("\t")
            batch = batches[name]
            number = int(wallet[1:])
            proof = batch["proofs"][number - 1].encode("ascii")
            with self.subTest(case=name, wallet=wallet):
                result = verify(proof, batch["root"], name, "close", wallet)
                committed = int(gross) - int(withdrawn)
                accepted, tokens = entitlement(name, number)
                # In this fixed set, every wallet in a passing sale was admitted.
                self.assertEqual(result, dict(
                    included=True, success=accepted > 0, eligible=eligible == "1",
                    committed=str(committed), accepted=str(accepted),
                    refund=str(committed - accepted), tokens=str(tokens),
                    executable=False, chainVerified=False, custodyVerified=False))


if __name__ == "__main__":
    unittest.main()
