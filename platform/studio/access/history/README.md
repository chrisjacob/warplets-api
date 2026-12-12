# Finalized holder history rehearsal

[replayHistory](replay.mjs) converts a bounded private synthetic capture into the existing [holder ranking](../holders.mjs) and [regular whitelist snapshot](../README.md#regular-launch-fixtures). The approved policy remains in [PRODUCT](../../../../PRODUCT.md#access), [D16 and D20](../../../../DECISIONS.md) and [TOKENOMICS](../../../../TOKENOMICS.md). The capture format and rehearsal limits below are local assumptions.

Run from the checkout root with Node 22.

```powershell
node --test --test-concurrency=1 platform/studio/access/history/replay.test.mjs platform/studio/access/holders.test.mjs
```

The [fixture and integration test](replay.test.mjs) use synthetic wallet labels and in-memory SQLite. They preview the complete Card observation and holder snapshot, apply the reviewed digests, replay the receipt and audit the projection. No live wallet discovery, data provider, database migration or scheduled work is involved.

## Capture and review

Call `replayHistory({opening, records, cut}, expected)` with an iterable of transactions. Use UTC integer milliseconds, finalized slots and canonical decimal strings for atomic token amounts.

- **Opening.** Pin the regular launch ID, earliest finalized slot and time, final registration list and every historical meme with decimals and a balance for each registered wallet. Include zero rows. The opening must cover the first possible holding. Balances that arise later start at zero. An incomplete recent balance cannot establish earlier duration. An empty registry requires explicit attestation.
- **Movements.** A dense sequence starts at one. Event IDs are unique and finalized slot and transaction index pairs strictly increase. Skipped unrelated slots and transaction indices are allowed. Times cannot regress. Each slot has one timestamp. Transfer legs debit one wallet and credit another. An explicit null endpoint models aggregate inventory outside the registry. Only the same owner can stake or unstake. A claim moves synthetic unvested inventory into that owner's wallet. No vesting schedule is inferred.
- **Cut.** Require the exact reviewed terminal slot, snapshot time, record count, completeness and finality even after a quiet interval. Retain `expected = {launchId, slot, snapshotMs, openingSha256, transcriptSha256}` separately. The fixture source uses `openingHash(opening)`, one `recordHash(previous, record)` per transaction and `cutHash(previous, cut)`. Deriving both pins from an untrusted submission would defeat their purpose.
- **Output.** Use `ranks` for private review. Spread `snapshot` into the existing regular snapshot command. Its evidence field carries the terminal digest. Keep the source capture and pins separately for audit. Repeat an entire capture to reproduce the result. Repeated records within a capture fail.

The adapter emits one post-transaction balance per affected wallet and meme. Same-time transactions remain distinct. A one-atom dip followed by recovery resets the holding clock when it crosses the floor. A move from wallet into owned stake preserves the total. Late registration receives historical backfill, and transferring tokens never transfers the sender's duration.

Limits are 20,000 wallet and meme pairs, 20,000 movement legs total and 16 per transaction. Working data includes the registered positions, seen event IDs and output histories. Outside inventory is bounded by original supply per meme. The local commitments cannot prove real ownership, eligible stake custody, claim validity, source completeness or finality. Direct whitelist imports still rely on operator-reviewed evidence. No public endpoint or authority is added.
