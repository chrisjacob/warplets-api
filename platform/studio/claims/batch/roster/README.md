# Funding across Card collections

**Offline reference, 13 December 2026.** [RosterLedger](ledger.mjs) replays one token's complete ordered history. It shares the [existing receipt checks](../ledger.mjs) and [proof format](../tree.mjs). Keep the original BatchLedger for the fixed-roster experiments only. Starting a new projection at a late mint loses prior funded balances.

The [seven roster and recovery checks](roster.probe.mjs) use the installed Card probe dependencies. From the repository root run the fixed and variable roster suites together.

```powershell
node --no-addons --test platform/studio/claims/batch/batch.probe.mjs platform/studio/claims/batch/roster/roster.probe.mjs
```

## Funding and recovery

1. Start before launch with one fixed meme, mint and authority. Append the ordered RewardBook observations, including every mint. For this meme, Card payouts require a claim receipt. One clock covers book events, cuts, registrations and claims.
2. At an explicit cut, group positive **cumulative earned minus all prior funded allocations** by the Card's original collection. The private book preserves lifetime funding across transfers, late mints and retirement. Check aggregate earnings against the full pool. A collection contributes at most 1,000 positions and ten proof siblings. Zero increments get no leaf.
3. Use `preview(at)` for group totals. Append a `cut` with time, slot, order and one unique seed per group. This reserves local allocations and commits all roots to the checkpoint. No tokens move. `pending()` lists exactly which distributions still require evidence. Append each `fund` observation at its actual later position. Only confirmed distributions permit claims. Mints and prior claims can continue while registration is incomplete. Another cut waits for all registrations.
4. Retain `events()` as a typed transcript with BigInts. Retain the count and digest from `checkpoint()` independently. `RosterLedger.restore(config, events, checkpoint)` rebuilds and verifies the trees and receipts. An interrupted acknowledgement requires reconciliation against the real distribution address before any retry. Never reconstruct a different allocation from a newer timestamp.
5. At audit, earned equals paid plus confirmed outstanding plus reserved plus earnings awaiting the next cut. Idle emissions and rounding remain outside the earned amount.

## Evidence and boundaries

- One Card earned 228,435,672,514 base units by +60 s. A second minted at +90 s. At +120 s the cohort had earned 456,871,345,029 units. The next cut reserved only 228,435,672,515. Both roots paid exactly once.
- A later 1,001-position cut split across two collections. After one registration, an interrupted transcript restored the original second tree. An intervening mint entered a later cut. The buyer of an inactive Card claimed both remaining balances. Missing, repeated and altered registrations, stale positions, a direct credit attempt, old ownership and changed or incomplete transcripts failed.
- Ten full collections produced 10,000 historical positions across ten roots, with 85,622,258,771,923,532 base units observed as funded in the fixture. The buyer of an already retired Card retained a verified old claim after the eleventh launch. These counts include inactive positions. No lifetime cap is inferred from the simultaneous active-Card bound.
- The [signed VM replay](../vm/README.md) separately covers one collection and two cuts. Multi-collection inputs here are synthetic. The VM lookup includes a particular collection. Recheck the table and packet for other collections. A 10,000-position fully claimed cut would retain 10.1616 simulated SOL for claim accounts alone at the VM's rent schedule.

## Durable local recovery

[openRoster](journal.mjs) reuses the SQLite transaction helper and RewardBook event codecs. Give it a dedicated Node DatabaseSync handle under ignored private storage and the same token configuration every time. Omit the third argument only for an empty journal. Keep the count and head from each committed append outside the database.

- `journal.append(...events)` supports up to 1,000 ordered observations, 64 KiB per row and 4 MiB per append. Decimal strings on disk restore exact amounts. Exact repeats at the same slot and position are idempotent. Changed observations fail. A failed batch rolls back as a unit. Discard any writer that attempted a speculative update.
- `openRoster(db, config, reviewedCheckpoint)` reconstructs all positions, pending funding and proofs from the beginning. If the final acknowledgement was lost, supply a fourth argument containing the exact, independently checked observations beyond that checkpoint. Missing or extra rows, edits, changed configuration and prior pins without the correct continuation fail. Reopening never supplies a missing transaction or creates a new payment. Never infer an approved continuation by trusting rows from the same affected database.
- The file-backed test closes and reopens twice around a two-collection reservation, sale and buyer payout. A second test checks a partial-batch conflict, stale concurrent projection and successful recovery. A third alters ordering, encoding, amounts and heads. The signed single-collection VM checks use SQLite in memory and exercise a lost seller acknowledgement.

Reopening still needs the complete history and builds all leaves in memory. This assumes authentic observations, one ordered writer and a trusted external checkpoint. It cannot detect a stale history paired with an equally stale checkpoint. It supplies no custody, independent chain verification, finality, public proof store, automatic retries or release of abandoned reservations. A missing registration blocks further cuts until resolved. Immediate production access, on-chain costs and long-term storage remain open.
