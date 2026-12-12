"""Local timing control. Same signed Core transfer, two possible execution slots."""
from pathlib import Path
from runpy import run_path
from subprocess import PIPE, Popen, check_output
import json

from solders.transaction import Transaction
from solders.transaction_metadata import SimulatedTransactionInfo, TransactionMetadata

HERE = Path(__file__).resolve().parent
control = run_path(str(HERE.parents[1] / "meteora/eligibility/compare.py"))
Market, ROOT, GROSS, MINTED, OPEN, END, mint_card = (
    control[k] for k in ("Market", "ROOT", "GROSS", "MINTED", "OPEN", "END", "mint_card"))


def experiment(sdk):
    market = Market(sdk, GROSS, setup_at=MINTED-1)
    vm = market.vm
    asset, collection, successor, instructions = mint_card(market)
    original = vm.get_account(asset)
    buyer = market.buyers[40]
    assert original.data[1:33] == bytes(buyer)

    def at(slot, second):
        market.time(second)
        clock = vm.get_clock()
        assert slot > clock.slot
        clock.slot = slot
        vm.set_clock(clock)

    at(500000010, OPEN)
    at(500000011, END - 1)
    tx = Transaction.new_signed_with_payer(market.instructions(instructions), buyer,
                                          [market.signers[buyer]], vm.latest_blockhash())
    tx.verify()
    assert len(bytes(tx)) <= 1232
    # One branch is simulated. No write to the original asset occurs here.
    simulation = vm.simulate_transaction(tx)
    assert isinstance(simulation, SimulatedTransactionInfo)
    early = dict(simulation.post_accounts())[asset]
    assert early.data[1:33] == bytes(successor)
    assert vm.get_account(asset) == original
    at(500000012, END)
    assert vm.get_account(asset) == original
    at(500000013, END + 1)
    result = vm.send_transaction(tx)
    assert isinstance(result, TransactionMetadata) and result.signature() == tx.signatures[0]
    late = vm.get_account(asset)
    assert early == late and late.owner == original.owner
    # Never export the signature or key material. Only pass the observed public
    # owner labels, public Card and collection, and timing to the model.
    labels = {bytes(buyer): "original", bytes(successor): "successor"}
    snapshots = [labels[account.data[1:33]] for account in (original, early, late)]
    payload = dict(entered=snapshots[0], before=snapshots[1], after=snapshots[2], opensAt=OPEN, deadline=END,
                   asset=str(asset), collection=str(collection), mintedAt=MINTED)
    answer = json.loads(check_output(["node", "--no-addons", "card-cut.mjs"], cwd=HERE,
                                    input=json.dumps(payload).encode()))
    assert answer == {"early": "0", "late": "40000000000", "executable": False}
    print("PASS same signed transfer, identical later Core account, different cutoff results", answer)


if __name__ == "__main__":
    with Popen(["node", "--no-addons", "packets.mjs"], cwd=ROOT, stdin=PIPE, stdout=PIPE,
               text=True, encoding="utf-8") as codec:
        try:
            experiment(codec)
        finally:
            codec.stdin.close()
            assert codec.wait(timeout=15) == 0
