# Offline reward ledger

Run `node --test platform/studio/rewards/*.test.mjs` from the transition root. All keys, slots, balances, deposits, claims and events are fixture inputs. Only the studio preview uses nine SPL decimals. A real adapter must prove program, mint, transaction, token accounts, current owner, signer, slot and instruction order independently.

## Processing observations

- [RewardBook](book.mjs) composes the studio Card ledger with token-specific Stake and Card pools. Supply a unique eventId, UTC seconds, slot and order (zero-based position within the fixture slot). Apply events in finalized order. The same ID with the same canonical body replays its original receipt. A changed body or an ambiguous position fails.
- Register each collection once. Successful launch starts a token reserve and updates every active cohort at that cut. Mint and paired upgrade update only affected asset weights on the still-emitting tokens. Transfer keeps historical rewards on the same asset. A Card claim needs the current owner and revision. The owner may claim after the Card and token reward periods end. Neither a sale nor a Level change erases amounts paid.
- A credit models a separate verified payment to a wallet, keyed by globally unique evidence ID. Presale and Earn credits have independent release bounds. Because this model has no matching sender debits, cumulative generic received credits are separately limited to the initial liquidity allocation. Earlier synthetic histories that relied on counting released but unpaid units as liquid must be rejected, preserved separately and rebuilt from corrected observations. A credible source adapter must further prove exact vested allocation, settlement cut, paid amount, mint and recipient. This limited ledger models inbound payments, stake, unstake and internal claims. Do not use it for all wallet transfers, a full trading history or as a chain balance. Ordinary staking uses available liquid tokens only, with no minimum or lock. Founder is a disclosed wallet, never a privileged weight.
- [Pool](pool.mjs) checkpoints a cumulative Q128 reward-per-weight index at weight changes, with separate bases per asset or wallet. If a single weight holds the entire pool, it receives every emitted atom. If no weight exists, the interval creates an obligation to burn. An audit separates future releases, claims already paid, claimable amounts, idle units and rounding reserves. Rounding stays funded. It never becomes implicit founder revenue or automatic burn. Claims and display reads have no effect on another member's dust.
- This replaces the fixed-duration legacy farm projection and the old pre-mint Vault entitlement. Keep historical liabilities intact. Existing ownership and archive experiments remain evidence for separate security checks.

## Recovery

Open [a journal](journal.mjs) only against a fresh dedicated Node SQLite database under an ignored local directory. Use `openJournal(db,{founder,expectedHead})`. Default head is the empty history for the given founder. Privately retain the input transcript, expected count and SHA-256 head outside this file. Batches accept 1–1,000 events, 16 KiB per encoded event. Append under an immediate transaction. Readers reject stale projections. If an append fails, reopen against a trusted head before continuing.

After uncertain acknowledgement, first compare the prior head and the candidate head recomputed by separate replay of the exact proposed observations. If neither matches, stop. Never regenerate an economic event just because its reply was lost. Restoring validates each stored ID, canonical body, sequence and receipt chain and rechecks the retained head. Hashes alone cannot prove the source or integrity of an operator-supplied initial head. The local audit is intentionally explicit and linear. No per-request scans, timers, background workers, hosted jobs or discovery processes are attached. A production event store still needs independent trust, retention, bounded recovery and finalized reconciliation.

## Integrated local Earn and Stake

`openCombinedJournal(db,{founder,expectedHead})` uses the same transaction, replay and head checks with a distinct starting digest. Use a separate empty DB. It preserves the standalone format and never rewrites old heads. The private contents include synthetic post text and account evidence. Never expose the journal to a public client or use real posts, private risk records or signing data. The larger QA entries are limited to 1 MiB, the combined batch to 4 MiB. A cohort that cannot fit requires reviewed chunking before use. This prototype retains RAM projections and replays the full journal only on explicit open.

- Use the existing reward events and a private Earn envelope with kind earn, action, eventId, slot, order and body. The ordering is shared. Review and approval positions represent the observed local cut and have no implication of blockchain inclusion. The exact same command must retry under the original ID. Give each new economic event a unique ID.
- Open an Earn week before the first successful launch. Open its successor by the current close, before the prior review. Successful launches enroll tokens directly. Do not add a second list of memes. Omit Cards from submission input. An owner index supplies the actual minted active Cards from the ordered replay. Stake proofs must match that member, meme, units and observation slot at submission and final settlement. External identity, price quality, finalized event order and complete ownership remain trusted fixture inputs.
- The only Earn credit path in this mode is a settled claim. The receipt supplies the credit wallet, mint reference, time and amount. The Earn debit, liquid credit and chained receipt commit together. A duplicate under a new event ID, conflicting replay, caller-supplied reward credit or SQL failure invalidates the speculative write. Reload from a trusted head after an interrupted write.
- [Example](../example.mjs) runs through both weeks with a Card transfer and recovery. [Regression tests](combined.test.mjs) exercise a real local file reopen, rollback after both postings, changed stake, altered inputs, re-keyed claims and mismatched evidence. This is off-chain local accounting only. No external transfer can be made atomic with SQLite merely by wrapping it in a transaction.

## Read-only reward vault

The [Stake example](http://127.0.0.1:4198/stake#vault) shows one participant from the public synthetic history. `rewardVault(wallet,meme,at)` in the private combined journal totals the current owner's unclaimed Card balances, that wallet's stake accrual and settled unpaid Earn awards for **one meme**. Separate receipt totals track who actually claimed each stream. On transfer, previously claimed tokens stay in the claimant's history and only outstanding Card rewards move. Principal, staked amounts, presale allocations, sale proceeds and unsettled awards are excluded. The local server publishes only its fixed anonymous example. No user address, account lookup, RPC or payout is available through the example.

[Valuation](valuation.mjs) multiplies unclaimed base units by synthetic integer billionths of USD per token and floors only the resulting cents. A fresh current price and a high over the declared complete sample are independent marks. Incomplete history hides the high. Quotes older than 60 seconds in this example hide the current estimate too. That tolerance and the three test price observations are illustrations. A source for production history, stale limits and market-quality controls is unapproved. A historical high can precede accrual. Neither estimate proves sale proceeds or profitability.

Run `node --test platform/studio/rewards/*.test.mjs platform/studio/example.test.mjs platform/studio/server.test.mjs` and the browser checks in the [studio guide](../README.md).

## Large weekly decisions

An original local Earn event was limited to 1 MiB. A valid review of 2,400 sample entries exceeded it, which could strand a cohort after entries were accepted. The [page store](pages.mjs) splits **only** a complete review or settlement above that size into 256 KiB blobs behind one receipt. Submit such a decision alone. The metadata and each result, signal or proof stay bounded at 16 KiB. The ordinary event and batch limits are unchanged. The SHA-256, byte length, order, header and complete replay protect the decision against partial reads. An independent head is still mandatory. A failed page insert rolls back the entire decision. Reopen from the last retained head before trying again. The Card recovery rehearsal copies the pages with its prefix.

This is an isolated SQLite change. No production store or migration is involved. The implementation bounds a single decision at 128 MiB and still computes ranking and validates the entire cohort in memory. It has no public upload route or signing authority. Production sizing, streaming, request limits, projected throughput and cost need review before opening submissions. An oversize or incomplete operation fails closed. Never select a truncated subset.

```powershell
node --test platform/studio/rewards/pages.test.mjs
node --test platform/studio/rewards/cohort-capacity.spec.mjs
$env:STUDIO_VOLUME='10000'
node --test platform/studio/rewards/cohort-capacity.spec.mjs
Remove-Item Env:STUDIO_VOLUME
```

The optional capacity drill builds local ledgers, simulates an interrupted third-page insert, reopens the prior checkpoint, verifies a complete approval, settles once, replays every event and rejects an altered page. It uses synthetic assessments and synthetic stake for every entrant, zero provider calls. With 10,000 entries the review took 17 pages (4,449,092 bytes) and the settlement took 15 (3,799,181 bytes). All 30,007 events reconciled and exactly 100 winners remained. These results describe a single local exercise.
