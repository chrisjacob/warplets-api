"""Run python -I -B check_python.py. Only the interop tests need Node."""
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
CHECK = HERE / "check.py"
verify = runpy.run_path(str(CHECK))["verify"]

# Existing JS generator, synthetic memory-only seed. No real wallet or ledger.
GENERATE = """
import {createHash} from 'node:crypto';
import {fixture,propose} from '../propose.mjs';
import {reviewReceipt} from './review.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const cases=[];
for(const [size,index] of [[1,0],[16,7],[513,1],[513,101],[513,512]]) {
  const ledger=fixture(size), file=Buffer.from(await propose([Buffer.from(ledger)]));
  const pins={ledgerSha256:sha(ledger),manifestSha256:sha(file),seed:Buffer.alloc(32,13)};
  const {root,sale,cut}=await reviewReceipt([file],pins);
  const wallet='buyer'+String(index).padStart(6,'0');
  const raw=await reviewReceipt([file],{...pins,wallet,root});
  cases.push({raw,root,sale,cut,wallet});
}
console.log(JSON.stringify(cases));
"""


def encode(row):
    return (json.dumps(row, separators=(",", ":")) + "\n").encode("ascii")


class RowChecks(unittest.TestCase):
    def test_matching_root_cannot_override_row_rules(self):
        # Build an isolated one-row proof for each case, even the invalid ones.
        def check(**patch):
            row = dict(schema="10x.proposed-allocation.v1", sale="sale", cut="cut", success=False,
                       count=1, source="a"*64, index=0, nonce="b"*64, wallet="buyer", committed="1",
                       eligible=True, accepted="0", refund="1", tokens="0", siblings=[])
            row.update(patch)

            def digest(*parts):
                return sha256(encode([row["schema"], *parts])[:-1]).hexdigest()

            leaf = digest("row", row["index"], row["nonce"], "buyer", row["committed"], row["eligible"],
                          row["accepted"], row["refund"], row["tokens"])
            root = digest("root", "sale", "cut", row["success"], row["count"], row["source"], leaf)
            return verify(encode(row), root, "sale", "cut", "buyer")

        self.assertEqual(check()["refund"], "1")
        for patch in [dict(accepted="1", refund="0"), dict(accepted="1", refund="0", success=True, eligible=False),
                      dict(accepted="1", refund="0", success=True, tokens="10000000000000001"),
                      dict(tokens="1"), dict(committed="2"), dict(committed="01"), dict(refund=1),
                      dict(committed=str(2**64), refund=str(2**64)), dict(nonce="B"*64), dict(success=0),
                      dict(eligible=1), dict(count=True), dict(index=False), dict(schema="unsupported")]:
            with self.assertRaises(ValueError):
                check(**patch)


class ReceiptTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        output = subprocess.check_output(["node", "--no-addons", "--input-type=module"],
                                         cwd=HERE, input=GENERATE.encode("ascii"))
        cls.cases = json.loads(output)
        cls.good = cls.cases[2]
        cls.row = json.loads(cls.good["raw"])

    def test_cli_matches_node_for_single_odd_even_excluded_and_paid_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.json"
            # Give the holder only the stdlib checker and one receipt at a time.
            standalone = Path(tmp) / "check.py"
            standalone.write_bytes(CHECK.read_bytes())
            for case in self.cases:
                path.write_bytes(case["raw"].encode("ascii"))
                args = [str(path), case["root"].upper(), case["sale"], case["cut"]]
                wallet = case["wallet"].encode("ascii")
                expected = subprocess.check_output(["node", "--no-addons", str(HERE / "cli.mjs"),
                                                    "check", *args], input=wallet + b"\n", cwd=tmp)
                for flags, ending in (([], b""), (["-O"], b"\r\n")):
                    result = subprocess.run([sys.executable, "-I", "-B", *flags, str(standalone), *args],
                                            cwd=tmp, input=wallet + ending, capture_output=True, check=True,
                                            env={**os.environ, "PATH": ""})
                    self.assertEqual(result.stdout, expected)
                    self.assertNotIn(wallet, result.stdout)
                    self.assertEqual(result.stderr, b"")
        # This fixture exercises a fractional allocation above 2**53.
        self.assertEqual(self.row["tokens"], "9999999998579430")

    def test_strict_bytes_and_altered_path(self):
        row = self.row
        raw = encode(row)
        path = row["siblings"]
        pins = {k: v for k, v in self.good.items() if k != "raw"}
        invalid = [raw.rstrip(), raw + b"\n", raw.replace(b"\n", b"\r\n"), b" " + raw,
                   raw.replace(b"{", b'{"cut":"cut1",'), raw.replace(b"buyer", b"\\u0062uyer"),
                   encode(dict(reversed(list(row.items())))), raw * 3, b"[]", b"null", b"\xff"]
        for patch in [dict(note="extra"), dict(eligible=1), dict(count=513.0), dict(index=True),
                      dict(source="0"*64), dict(nonce="1"*64), dict(tokens="1"), dict(index=3),
                      dict(accepted=str(int(row["accepted"])-1), refund=str(int(row["refund"])+1)),
                      dict(siblings=path[:-1]), dict(siblings=path[::-1]), dict(siblings=path+["0"*64])]:
            invalid.append(encode({**row, **patch}))
        for value in invalid:
            with self.assertRaises(ValueError):
                verify(value, **pins)
        for key in pins:
            with self.assertRaises(ValueError):
                verify(raw, **{**pins, key: "0"*64 if key == "root" else "unrelated"})

    def test_optimized_cli_errors_are_private(self):
        root = self.good["root"]
        wallet = self.good["wallet"].encode("ascii")
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / self.good["wallet"]
            raw = encode(self.row)
            for data, expected, pin in [
                (None, wallet, root), (b"{"+wallet, wallet, root), (raw*3, wallet, root),
                (raw, wallet, "0"*64), (raw, wallet+b"\nother", root), (raw, wallet+b"\n\n", root),
                (raw, b"wrong", root), (raw, b"\xff", root), (raw, b"w"*67, root),
            ]:
                if data is not None:
                    file.write_bytes(data)
                result = subprocess.run([sys.executable, "-I", "-B", "-O", str(CHECK), str(file),
                                         pin, "demo", "cut1"], input=expected, cwd=tmp, capture_output=True)
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, b"")
                self.assertTrue(result.stderr.startswith(b"Private receipt check failed."))
                self.assertNotIn(wallet, result.stderr)
                self.assertNotIn(b"Traceback", result.stderr)


if __name__ == "__main__":
    unittest.main()
