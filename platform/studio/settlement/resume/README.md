# Resuming a private allocation review

Use [the one-pass verifier](../verify.mjs) for an uninterrupted review. [PagedReview](pages.mjs) trades a preparation pass and a small index for the ability to resume at the next complete page. Both use the same integer arithmetic and produce the same report, including the original ledger, manifest and allocation SHA-256 digests. Every report has `executable: false`. A valid failed sale shows full refunds and `success: false`.

## Run locally

From the checkout root with Node 22.22.3, run the existing and paged tests. The second command uses the local synthetic proposal and trusted ledger digest from [the settlement rehearsal](../../../../docs/10X_SETTLEMENT_OPTIONS.md#run-a-review). Freeze the exact proposal digest before indexing.

```powershell
node --test --test-concurrency=1 platform/studio/settlement/*.test.mjs platform/studio/settlement/resume/*.test.mjs
$manifest = (Get-FileHash -Algorithm SHA256 -LiteralPath $proposal).Hash
node --max-old-space-size=32 platform/studio/settlement/resume/measure.mjs $proposal $trusted $manifest
```

The read-only measurement tool creates a fresh reviewer in memory at every boundary. A separate [test](pages.test.mjs) starts a second Node process with only the trusted pins, serialized checkpoint and last page. It compares the complete report with the original verifier. Other tests cover a one-lamport minimum shortfall at eight-decimal precision, ties spanning pages, incomplete or altered evidence, cross-sale substitution, simultaneous progress and final conservation.

## How to resume

1. Obtain the frozen source digest independently from the proposer. Pin the exact manifest digest too. Call `indexManifest(buffers, {ledgerSha256, manifestSha256})` locally. The indexer streams the header and rows, checks both pins, hashes the allocation bytes and builds a backward chain of page digests. This avoids serializing Node's native SHA-256 state. A matching index establishes byte identity only.
2. Keep the returned `pins` in an independent trusted record. Save the private `checkpoint` string exactly as returned. The `pages` list contains zero-based sequence numbers, byte offsets, lengths and the digest of the remaining suffix. Read exactly the indicated manifest range into a Buffer.
3. Start or resume with `const review = new PagedReview(latestPins)`. Call `const saved = await review.advance(checkpoint, {...page, bytes})`. Save the new checkpoint and retain `review.pins` as its trusted tip. Each step verifies the exact order and bytes against the remaining chain. It restores cumulative amounts, proportional witnesses, previous wallet and four rounding boundaries. Earlier rows are never replayed during resumption.
4. Call `review.finish(saved)` only when all pages have passed. A header-only empty ledger uses the initial checkpoint. Completion requires the terminal digest, byte position, row count, maximal feasible funding, quotas and conservation. An invalid page leaves the last trusted boundary intact. A global arithmetic failure invalidates the proposal.

A review instance rejects stale checkpoints and concurrent forks. **Keep one trusted writer.** If persisted, publish the new tip only after durably saving its checkpoint and only if the prior tip still matches. This rehearsal provides no durable compare-and-swap service. Anyone who controls both a saved checkpoint and its trusted tip can substitute or roll back state. Never take the tip from a submitted packet. If the current tip cannot be trusted, restart from independent pins. Keep checkpoints private because they contain wallet labels. These hashes establish no escrow, chain finality, authority to transfer funds or recovery guarantee.

## Bounded local evidence

The index uses one descriptor per 128 rows, at most 782 for the existing 100,000-row limit. Each review step accepts at most 41,088 bytes of TSV and a 4,096-byte checkpoint. The CLI reads 32 KiB chunks for preparation. A fresh process measured each synthetic file with a 32 MiB V8 old-space limit. Timings exclude fixture generation and process startup.

| Rows | Pages | Index JSON bytes | Largest page bytes | Largest checkpoint bytes | Index ms | Review ms | Peak RSS KiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12,000 | 94 | 11,441 | 7,315 | 1,313 | 69 | 105 | 44,772 |
| 100,000 | 782 | 96,696 | 7,065 | 1,324 | 436 | 685 | 48,940 |

Both manifests matched the published fixture hashes and accepted 400 SOL in simulation. RSS includes the runtime and native memory. These single Windows runs give no estimate of on-chain costs or throughput.
