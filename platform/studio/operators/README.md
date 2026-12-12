# Private regular presale rehearsal

Run from the checkout root with Node 22.22.3. The commands use in-memory SQLite and synthetic labels only. They open no network connection, accept no wallet input and write no database files. Node may print its experimental SQLite warning.

```powershell
node platform/studio/operators/demo.mjs
node --test platform/studio/operators/*.test.mjs
```

## Three simulated outcomes

[The fixture](demo.mjs) takes a single opening holder snapshot after observing a previously released 1X Card. Each of 39 holders has 20 continuous days of 6,000 claimed wallet tokens and 4,000 staked tokens. They each commit 1 SOL at a synthetic USD 100 per SOL. The unused Card moves to a buyer who commits 2 SOL, bringing the qualifying count to 40. That buyer transfers the Card again and withdraws 1 SOL. The count falls to 39. A duplicate address and one additional address enter through a reviewed expansion one day after opening. The new address funds only in the launch and recovery runs.

| Outcome at the 48-hour deadline | Eligible funded wallets | Net committed | Final accepted | Final returned | Events replayed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pool activated a day later | 40 | 41 SOL | 40 SOL | 1 SOL | 92 |
| Additional wallet never funds | 39 | 40 SOL | 0 SOL | 40 SOL | 89 |
| No pool, full recovery observed | 40 | 41 SOL | 0 SOL | 41 SOL | 92 |

Returned amounts exclude the earlier 1 SOL withdrawal. In the recovery run, 40 SOL of the 41 SOL returned came back from the failed pool attempt. Only the activated run releases the 400 million presale tokens, all claimed by day 30 after activation. The CLI prints lamports and token atoms as exact decimal strings. Each run retries every event, replays it against a fresh instance, compares individual balances, and checks the access journal and materialized tables with [auditWhitelist](../access/audit.mjs).

## Where eligibility is checked

[RegularRehearsal](regular.mjs) combines the [admission journal](../access/README.md) with [Sale](../sale.mjs). Use only trusted synthetic inputs. See [PRODUCT.md](../../../PRODUCT.md), [D07 and D30](../../../DECISIONS.md) and [the implementation plan](../../../docs/10X_IMPLEMENTATION_PLAN.md).

- Each event binds a sale ID, a unique event ID, its kind and UTC second. Observations, snapshots, imports, reviews, deposits and close also require the current admission version. Exact retries return the first receipt. Changed content under the same event ID fails. A rejected commitment rolls back both the first funding record and the Card spend.
- The opening holder snapshot is fixed. An empty Card inventory or holder registry needs an explicit empty array, `complete: true`, `emptyAttested: true` and an evidence reference on the corresponding event. A curated-only sale still needs a deadline Card observation. Only active, previously released Cards at the prior successful launch index qualify. Each later Card observation requires a greater slot and every previously known asset. Deposit decisions require that slot and timestamp. Close requires the deadline observation, including when processing occurs later. Missing evidence stops settlement.
- The SQLite admission count includes protected funded wallets. The rehearsal reports this separately as `admitted`. Its `eligible` check requires a clear static route or valid Card ownership. An unused Card can move to a new wallet. First funding consumes the selected Card for that launch. A later buyer cannot use it even after the original depositor fully withdraws. Losing the sole qualifying route blocks increases. The depositor may still withdraw before close and receives a full refund if ineligible at close. An independent holder snapshot or curated route survives transfer. All routes share one wallet cap.
- Withdrawals, refunds and claims use Sale's timing and balances independently of subsequent access decisions. A failed regular attempt leaves the prior successful index unchanged. A fresh attempt has its own sale ID, commitments and Card uses.

**Open policy detail.** D07 requires dynamic revalidation and a single funded use per Card. This rehearsal binds the first selected active Card even for a wallet with a static route, requires the same active Card or a static route thereafter, and permits requalification after reacquiring the same Card. Substitution of another unused Card for a funded wallet is deliberately unresolved. These are local assumptions for testing. The general checker and private operator now share one admission query. Only the private operator can distinguish the protected funding receipt from continuing eligibility. Recheck eligibility against current evidence before increases and final allocations.

**Proof limits.** The in-memory fixture trusts completeness, ownership, timestamps, slot order, review references, pool evidence and recovery assertions. A full observation of known assets is a test convenience. No chain ingestion, authority update, escrow revocation, settlement, issuer identity or launch safety is proved. A real implementation still requires independent evidence for all these controls, including same-slot ordering, verified transfers and atomic funding. Discard the instance to reset. No operator endpoint is exposed.

**Follow-up controls.** The opening snapshot must remain reachable. Before it is frozen, observations may only advance within the opening second. A complete cut includes inactive Cards, so a later cut cannot silently add an asset minted before the preceding complete observation. A new mint in a later slot of the same second is possible. The sale checks required and optional fields per event and rejects contradictory launch and recovery evidence. While awaiting a pool proof, the balance separates pendingRefund from refundable. The allocation index is populated once at close and replaced only on full recovery.

## Replaying regular access from the book

The [private regular replay](replay/README.md) derives Card observations from accepted events in the shared reward ledger and verifies holder balances against a separate transfer history. Compare the 39- and 40-qualifier outcomes with `node platform/studio/operators/replay/demo.mjs`. This rehearsal rejects changed same-slot ownership, missing events and oversized inventories. Its commitments are synthetic.
