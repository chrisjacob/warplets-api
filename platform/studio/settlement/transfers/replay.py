"""Local failed-sale ledger. Every account and movement is disposable."""
import json
from pathlib import Path
from runpy import run_path
from subprocess import check_output

from solders.keypair import Keypair
from solders.litesvm import LiteSVM

HERE = Path(__file__).resolve().parent
Payments = run_path(str(HERE.parents[1] / "activation" / "payments.py"))["Payments"]
SOL = 10**9
OPEN = 1835535600
BASE = 500_000_000


def run():
    vm = LiteSVM()
    signers = {k.pubkey(): k for k in (Keypair() for _ in range(46))}
    escrow, sponsor, asset, successor, mint, *wallets = signers
    assert len(wallets) == 41
    for wallet in [sponsor, *wallets]:
        vm.airdrop(wallet, 3 * SOL)
        assert vm.get_balance(wallet) == 3 * SOL

    funding = Payments(vm, signers)
    funding.at(BASE + 10, OPEN)
    owner = wallets[40]
    for wallet in wallets:
        funding.pay(wallet, escrow, SOL + int(wallet == owner), wallet)
    assert vm.get_balance(escrow) == 41 * SOL + 1
    funding.at(BASE + 11, OPEN + 1)
    funding.pay(escrow, wallets[39], SOL, wallets[39])
    funding.at(BASE + 12, OPEN + 2)
    funding.pay(escrow, owner, 1, owner)
    funding.at(BASE + 13, OPEN + 172800)
    assert vm.get_balance(escrow) == 40 * SOL
    refunds = Payments(vm, signers)
    refunds.at(BASE + 14, OPEN + 172801)
    refunds.pay(escrow, owner, 1, sponsor)
    assert vm.get_balance(escrow) == 40 * SOL - 1
    for wallet in wallets[:39]:
        refunds.pay(escrow, wallet, SOL, sponsor)
    refunds.pay(escrow, owner, SOL - 1, sponsor)
    assert not vm.get_balance(escrow)
    assert all(vm.get_balance(k) + funding.fees[k] == 3 * SOL for k in wallets)
    assert vm.get_balance(sponsor) + refunds.fees[sponsor] == 3 * SOL
    evidence = dict(wallets=list(map(str, wallets)), escrow=str(escrow), sponsor=str(sponsor),
                    asset=str(asset), successor=str(successor), mint=str(mint),
                    funding=funding.observations, refunds=refunds.observations,
                    fundingPin=funding.pin(), refundPin=refunds.pin())
    summary = json.loads(check_output(["node", "--no-addons", "review.mjs"], cwd=HERE,
                                      input=json.dumps(evidence).encode()))
    assert summary["paid"] == str(40 * SOL) and summary["outstanding"] == "0" and summary["complete"]
    assert not any(summary[k] for k in ("chainVerified", "custodyVerified", "executable"))
    audit = summary["allocationCheck"]
    assert audit["wallets"] == 41 and audit["observations"] == 41
    assert audit["outcome"] == "failed" and not audit["executable"]
    print("PASS local failed sale", summary["transfers"], "transfers, 39 qualified, 40 SOL returned,",
          sum(funding.fees.values()), "buyer fee lamports,", refunds.fees[sponsor], "sponsor fee lamports")


if __name__ == "__main__":
    run()
