# Independent verification of the 40-buyer Devnet control

The [read-only auditor](audit.py) checks a single scaled rehearsal recorded under `exact` in [proof.json](../../devnet/proof.json). It uses public data and the isolated [solders 0.29.0 lab](../../VM_CHECKS.md#local-inputs). It has no wallet, signing, simulation, faucet or submission path.

Run this from the transition checkout root on Windows after the public manifest contains the completed rehearsal.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/devnet-success/audit.py
```

This normally makes 29 read requests to the official Solana Devnet endpoint. It checks the genesis hash, one batch of signature statuses, 26 finalized transactions and one consistent accounts snapshot. A missing receipt or failed check stops the run. The shared RPC reader may retry HTTP 429 twice with backoff. The final accounts snapshot makes one request.

## Historical transaction checks

[The common wire verifier](../../devnet/audit.py) validates the original signed bytes, every signature, fee payer, fee, slot, digest and lamport changes. The [Python reference](adapter.py) independently derives the addresses and expected instruction bytes without running the JavaScript SDK. The auditor recompiles each legacy message with its original blockhash and compares the entire message, including program order and signer permissions. It also checks pre/post token balances, SPL transfers and direct event instructions of the two programs.

| Operation | Transactions | Evidence required |
| --- | ---: | --- |
| Mint and initialize | 2 | Fixed supply of one billion nine-decimal SPL test tokens, no remaining mint or freeze authority, 400 million tokens in the sale vault, 780-second funding period |
| Admit | 8 | Five distinct new escrow accounts per transaction. Events identify the temporary operator, each buyer and the running escrow count. The operator is closed in the same transaction. |
| Deposit | 14 | Forty different buyer signatures over the individual deposits. A single sponsor supplies the 250,000 lamports per position and pays fees and account funding. Each temporary wrapped SOL account starts and ends absent. |
| Open | 1 | In one message withdraw exactly 10 million lamports, transfer all of it into the new pool alongside 400 million tokens and permanently lock the entire initial position. Zero residual quote tokens in the creator account at completion. |
| First claim | 1 | Buyer and sponsor signatures, transfer into the buyer's derived account, amounts in the claim event and both cumulative counters |

The creator's wrapped SOL account temporarily receives the withdrawal. The proof concerns this specific successful cooperative transaction. The program also allows a creator to choose a different withdrawal route. The 40 identities are test roles funded by one sponsor. The exercise provides no evidence of independent economic demand, cap enforcement under unequal bids or protection after a failed opening.

## Timing and ongoing claims

The pinned sale config has zero upfront release, no cliff and 30-day linear vesting from the sale deadline. [Meteora's vesting formula](https://docs.meteora.ag/helper-products/presale-vault/formulas) determines the amount available at each whole second. The auditor obtains the pool activation clock from the initialization event. It inverts the first cumulative claim amount to recover the unique implied vesting second and checks the forward calculation. The claim event contains no timestamp. The RPC blocktime is reported separately.

Read `historical.firstClaim.activationLagSeconds` and `acceleratedUnits` together. A positive lag means vesting started before the pool opened. The second number is the difference in base units from the intended activation-based schedule at that inferred second. Reproducing that discrepancy is evidence of the remaining timing problem.

## What can change

The live account check independently compares the finalized loader records, current upgrade authorities, deployment slots and full program images to the [reviewed pins](../replay/pins.json). It verifies the same sale and schedule, all 40 buyer-bound accounts, their principal and cumulative payouts, remaining sale inventory, the pool identity and the original position's permanent lock.

Later buyer claims may raise the cumulative counters. Swaps, fee collections, separate liquidity positions, reserve transfers and reuse of unrelated wrapped SOL accounts can change current balances. Historical verifications use the token records from each transaction. They never substitute a later balance for the original payment. The live verification still requires the original escrow accounts, vaults, position and program revisions to be available.

## Archived evidence

With the same pinned Python environment, `runpy.run_path("platform/studio/meteora/devnet-success/audit.py")` exposes two independent functions.

- `history(proof, rows, receipts)` is offline. Both mappings use the original `exact_*` step labels. Receipts must contain raw base64 signed transactions and the RPC fields retained by [the archive verifier](../../devnet/evidence.py), including inner instructions. This checks the listed transactions without asserting current network finality.
- `current(proof)` checks the live program and account snapshot with one read. Use the command above for genesis, finalized status and receipt checks as well.

Signatures authenticate messages. The execution metadata and current state depend on the RPC source. Archived metadata alone cannot independently authenticate finality or attest the historical binary. The programs remain upgradeable. These checks provide no assurance about a custom escrow program.

## Public result on 13 December 2026

The 26 messages matched, including 40 distinct buyer signatures. At finalized slot 532526323 the account reader found all 40 escrows, no remaining sale quote, 399,999,891,975,308,642 unclaimed token base units, [the original position](https://explorer.solana.com/address/G62Ze5JCCPqMZXFJMLEf5zkPNXaksJaK2DpZG87PBWn2?cluster=devnet) with 36,893,488,145,574,125,592,629,044,838,400 permanent liquidity units and zero unlocked. The sponsor debit was 60,455,725 lamports including 390,000 in fees, 50,065,725 in account funding and 10,000,000 of pool capital.

The [opening](https://explorer.solana.com/tx/2jnLUzZJpPsvT6YGa2ubLbBDDmSn2p5zJqPPdc3HFbyJZLrZMNR4ky7uEH7Z7SFwiV33ypghAuvXh8CpC1TZjyDg?cluster=devnet) finalized at slot 532525858, with activation recorded at 06:01:29 UTC. The [partial claim](https://explorer.solana.com/tx/2aNsMwEvfBrNVRjoUK9e9WFhmVzWFdMh4aLNJnhCHAjy3MxwmzkGD73mnRMSodboBnWjq1aiMzrJEkewcWrpK7EQ?cluster=devnet) finalized at 532525916. The buyer received 108,024,691,358 base units. Recorded pool activation occurred 14 seconds after the native vesting start, accounting for 54,012,345,679 early units. [See the clock calculation](../../../../docs/10X_ESCROW_DESIGN.md#real-devnet-timing-observation).
