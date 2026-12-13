"""Mutation checks against archived public messages. No network or SDK processes."""
from base64 import b64decode, b64encode
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
from runpy import run_path
import sys
import unittest


def offline(event, args):
    if event in ("socket.connect", "socket.getaddrinfo", "subprocess.Popen"):
        raise RuntimeError("The receipt test must stay offline")


sys.addaudithook(offline)
e = run_path(str(Path(__file__).with_name("evidence.py")))
common = e["common"]


class Receipts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.proof = e["read"](e["PROOF"])
        cls.archive = e["read"](e["ARCHIVE"])
        cls.report = e["history"](cls.proof, cls.archive)

    def test_complete(self):
        self.assertEqual(self.report["transactions"], 49)
        self.assertEqual(self.report["sale"]["buyerSignatures"], 40)
        self.assertEqual(self.report["sale"]["principalIntoPool"], 10_000_000)
        self.assertEqual(self.report["sale"]["creatorQuoteRetained"], 0)
        self.assertEqual(self.report["failedSale"]["recovered"], 250_000)
        self.assertEqual(self.report["reserves"]["sourceRemaining"], "0")
        self.assertEqual(self.report["secondPool"]["claimed"], "410")
        self.assertEqual(self.report["networkFees"], self.report["signatures"] * 5000)

    def test_envelope(self):
        for field, value in (("genesis", "invalid"), ("totalFees", self.report["networkFees"] + 1),
                             ("payerDelta", 0), ("finalizedTransactions", 50)):
            with self.subTest(field), self.assertRaises(AssertionError):
                common["verify"]({**self.proof, field: value}, self.archive)
        with self.assertRaises(AssertionError):
            common["no_duplicates"]([("fee", 1), ("fee", 1)])
        with self.assertRaises(AssertionError):
            common["verify"](self.proof, {**self.archive, "simulation": {}})

    def test_step_binding(self):
        for field, value in (("label", "faucet"), ("signature", self.proof["steps"][0]["signature"]),
                             ("signer", self.proof["payer"]), ("bytes", 1233), ("sha256", None),
                             ("slot", 1), ("fee", True), ("simulationOnly", True)):
            proof = deepcopy(self.proof)
            step = next(r for r in proof["steps"] if r["label"] == "sale_refund")
            step[field] = value
            with self.subTest(field), self.assertRaises((ValueError, AssertionError)):
                common["verify"](proof, self.archive)

    def test_all_secondary_signatures_with_updated_digest(self):
        # Flip one byte of each secondary signature separately. The fee-payer
        # signature, message and transaction identifier remain unchanged.
        bidders = 0
        for label, receipt in self.archive.items():
            if not label.startswith("exact_"):
                continue
            original = b64decode(receipt["transaction"][0])
            self.assertIn(original[0], (2, 3, 4))
            for index in range(1, original[0]):
                proof = deepcopy(self.proof)
                record = deepcopy(receipt)
                payload = bytearray(original)
                payload[1 + 64*index] ^= 1
                record["transaction"][0] = b64encode(payload).decode()
                step = next(r for r in proof["steps"] if r["label"] == label)
                step["sha256"] = sha256(payload).hexdigest()
                with self.subTest(label, index=index), self.assertRaisesRegex(ValueError, label):
                    common["verify"](proof, {**self.archive, label: record})
                bidders += int(label.startswith("exact_bid_"))
        self.assertEqual(bidders, 40)

    def test_dropped_step(self):
        for label in ("exact_bid_39", "live_reserves", "live_claim"):
            proof = deepcopy(self.proof)
            proof["steps"] = [s for s in proof["steps"] if s["label"] != label]
            records = {k: v for k, v in self.archive.items() if k != label}
            with self.subTest(label), self.assertRaises(AssertionError):
                e["history"](proof, records)

    def test_amounts(self):
        for label in ("burn_mint", "sale_refund", "exact_bid_0", "exact_open", "exact_claim",
                      "live_reserves", "live_buy", "live_sell", "live_claim"):
            records = deepcopy(self.archive)
            token = records[label]["meta"]["postTokenBalances"][0]["uiTokenAmount"]
            token["amount"] = str(int(token["amount"]) + 1)
            with self.subTest(label), self.assertRaises((AssertionError, ValueError)):
                e["history"](self.proof, records)

    def test_missing_events_and_tampered_recipients(self):
        for label in ("pool_open", "sale_refund", "exact_bid_39", "exact_open", "exact_claim",
                      "live_reserves", "live_buy", "live_sell", "live_claim"):
            records = deepcopy(self.archive)
            records[label]["meta"]["innerInstructions"] = []
            with self.subTest(label), self.assertRaises((AssertionError, ValueError)):
                e["history"](self.proof, records)
        for key in ("owners", "atas"):
            proof = deepcopy(self.proof)
            dest = proof["reserves"][key]
            dest["cards"], dest["earn"] = dest["earn"], dest["cards"]
            with self.subTest(key), self.assertRaises((AssertionError, ValueError)):
                e["history"](proof, self.archive)

    def test_ledger_continuity(self):
        records = deepcopy(self.archive)
        meta = records["sale_withdraw"]["meta"]
        for field in ("preBalances", "postBalances"):
            meta[field][0] += 1
        # A +1 edit to both values preserves the delta but breaks continuity.
        common["verify"](self.proof, records)
        with self.assertRaisesRegex(AssertionError, "sale_withdraw"):
            e["reconcile"](self.proof, records)


if __name__ == "__main__":
    unittest.main()
