# Signed refund rehearsal after loss of Card access

Use the isolated [offline lab](../../VM_CHECKS.md) with solders 0.29.0 and the pinned local JavaScript packages. From the checkout root run

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/settlement/transfers/replay.py
```

The [VM](replay.py) executes SOL transfers with disposable signers. The [private review](review.mjs) builds the expected sale from the separate [Card and holder scenario](../failure.mjs). Both use the same public addresses. The oracle, holder histories, Card transfer, clock and slots are synthetic. There are no network submissions.

| Step | Observed principal | Check |
| --- | ---: | --- |
| 41 deposits | 41 SOL plus 1 lamport | Each buyer pays and signs. The final buyer uses a Card. |
| Full withdrawal | 40 SOL plus 1 lamport | The former participant remains in the ledger with a zero balance. |
| Used Card transfers, then the original owner withdraws one lamport | 40 SOL | Both owners are denied additional funding. The exiting buyer co-signs with escrow and pays the withdrawal fee. |
| Deadline | 40 SOL | Just 39 qualify. The approved book fails even though gross remaining principal meets the dollar floor. |
| Partial and final refunds | 0 SOL | The former Card holder receives one lamport first, followed by 39 full refunds and the former holder's remaining balance. The sponsor covers refund fees. |

All 84 transfers reconcile. The [VM accounting](../../activation/payments.py) checks each source, destination, fee payer, transaction result, exact duplicate rejection and unchanged balances after the duplicate. Final balances equal starting principal less each wallet's transaction fees. The observed VM totals were 225,000 lamports of buyer fees and 410,000 of sponsor fees. These measurements exclude live rent, priority fees and infrastructure.

The [packet verifier](../../activation/movement.mjs) matches every signed transfer to the retained events, checks effective privileges, and compares the ordered signatures, slots and times against a separate digest captured at VM execution. One signature set spans both batches. [Negative cases](../../activation/movement.probe.mjs) include reordering, missing rows, different amounts or recipients, wrong fee payer, repeated signatures and a freshly signed replacement.

A passing result establishes a consistent **local** sequence. Time and slot come from the trusted harness. An ordinary SOL transfer does not encode the sale identity or Card history. The escrow signer can still move funds outside the model. No production custody guarantee, independent finality evidence or on-chain enforcement follows from these checks.
