# Verified draws in the shared local journal

Run from the repository root using Node 22 with `node:sqlite` and the existing pinned `platform/beacon` dependencies installed.

```sh
node --no-addons --test --test-reporter=spec platform/studio/cards/integration/journal.spec.mjs platform/studio/cards/verified-draw.spec.mjs platform/studio/rewards/combined.test.mjs
```

All observations are synthetic. The tests use in-memory SQLite and the checked-in signed Quicknet round 30,000,000. They require no RPC, wallets or credentials.

## How the fixture works

- `openDrawJournal(db, options)` opens the existing combined journal. Supply an independent `expectedHead` on recovery. Keep the SQLite handle and underlying trusted journal private.
- `append(events)` accepts ordinary trusted observations, including the Earn week, collections, launches, transfers, claims and submissions. Direct mint and upgrade events are rejected.
- `commit({kind, event, committedAt, traitChoices})` runs the standard Card preflight and returns a handle with a request digest and target round. Supply UTC seconds, integer payment amounts as BigInts and the approved trait table when artwork is drawn. The caller cannot provide a ticket, draw result or reveal time in the request.
- `await handle.settle(proof, {at, slot, order})` verifies the pinned beacon signature and derives the draw through `commitCardDraw`. It checks chronology, mint inventory or paired ownership again after verification. Only the combined journal applies the resulting observation and updates Card rewards. Its receipts remain non-executable. An exact retry of a successful handle returns the previous receipt after proof verification.
- The adapter reads admitted rows incrementally to reconstruct Card preflight state. The original Card ledger enforces collection supply, remaining level quotas, lifetime primary counts and pair rules. The combined book remains the source for balances, ownership and Earn levels. There is no schema change.

## Evidence and limits

Eight integration cases exercise invalid proofs, replay, concurrent inventory changes, founding activation, current-owner payout, paired artwork and level-only upgrades, transfer during verification, multi-reserve reactivation, Earn admission and rollback. The quota case starts with **999 trusted synthetic issues**, then verifies the final 10X draw and a draw in a second collection. The paired cases start with two trusted synthetic issues. These earlier observations have fixture digests only. The second successful launch uses a compressed test timeline.

The signed historical round authenticates entropy. This fixture assumes truthful payment, asset, owner, time and ordering observations. It cannot prove a commitment preceded public entropy or force publication and resolution of every paid intent. Multiple pending mints against one inventory can conflict. A changed inventory fails closed. Paid ordering, cancellation and recovery policy remain unresolved.

Pending handles exist in memory only. SQLite persists the derived draw and its proof ID. It does not persist the pending request or beacon transcript. A reviewed journal prefix is trusted on reopen, including any older draws. To reproduce a failed write, retain the original request, trait table, proof, ordering and independent pre-write head, then reopen and re-run against that prefix. This local adapter has no authority to charge, mint, update metadata or pay claims.
