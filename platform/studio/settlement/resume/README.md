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

A review instance rejects stale checkpoints and concurrent forks. The private SQLite tool below coordinates local writers. Retain each returned tip independently after the transaction completes. Anyone who controls both a saved checkpoint and its trusted tip can substitute or roll back state. Never take the tip from a submitted packet. If the current tip cannot be trusted, restart from independent pins. Keep checkpoints private because they contain wallet labels. These hashes establish no escrow, chain finality, authority to transfer funds or recovery guarantee.

## Durable local review

Use a trusted local directory and the [private command](review.mjs) with the two original input hashes. These hashes must come from the independent review process. The example uses the synthetic 12,000-row file and variables above. Each invocation starts a new process.

```powershell
$review = 'platform/studio/settlement/resume/review.mjs'
$name = 'demo-' + [guid]::NewGuid().ToString('N')
$first = node $review begin $name $proposal $trusted $manifest | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Index failed' }
$partial = node $review advance $name $proposal $first.headSha256 20 | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Review stopped' }
$last = node $review advance $name $proposal $partial.headSha256 $first.pages | ConvertFrom-Json
if ($LASTEXITCODE) { throw 'Review stopped' }
node $review finish $name $proposal $last.headSha256
if ($LASTEXITCODE) { throw 'Final verification failed' }
```

- `begin` verifies both original hashes and exclusively creates `platform/.local/reviews/review-<name>.sqlite`. Keep this file private. It holds indexed page offsets and digests plus two small checkpoints that can contain wallet labels. The CLI outputs page counts and digests only before the final aggregate report. Empty files are invalid. A valid zero-wallet proposal has a header and still needs `finish`.
- Keep the latest returned `headSha256` separately from the journal. Never use an untrusted value from the database. Each `advance` target is the **absolute count of verified pages**, up to the reported `pages`. Page reads and arithmetic happen outside the write lock. One transaction publishes the entire batch only if its original checkpoint still matches. A concurrent writer cannot overwrite the winner.
- For a lost response, retry the exact last command with the previous independently held tip and the same target. The tool recalculates that batch and returns the same tip only if the stored result matches byte for byte. Repeating `begin` checks both original hashes and the unadvanced initial state. On a failed initialization, a conflicting tip, a corrupted file or lost trust, preserve the original and use a fresh name with independently verified inputs. Do not edit the stored state to make it pass.
- `arithmeticComplete` covers the original page chain. Only `finish` rereads **all** submitted bytes, including any earlier ranges skipped on resume, and checks the original manifest digest. Preserve the reviewed bytes and check the digest again before any later use. No command can release funds.

The 100,000-wallet local drill used 782 pages. Five fresh Node processes indexed, advanced to page 200, recovered the same acknowledged progress, advanced to the end and finished in 2.84 s total with 32 MiB V8 old-space limits. The journal occupied 77,824 bytes. Both reference verifiers matched the complete report. This is a single local measurement including process startup. [Recovery tests](journal.test.mjs) also interrupt an uncommitted transaction, race two writers and alter an already reviewed prefix.

## Bounded local evidence

The index uses one descriptor per 128 rows, at most 782 for the existing 100,000-row limit. Each review step accepts at most 41,088 bytes of TSV and a 4,096-byte checkpoint. The CLI reads 32 KiB chunks for preparation. A fresh process measured each synthetic file with a 32 MiB V8 old-space limit. Timings exclude fixture generation and process startup.

| Rows | Pages | Index JSON bytes | Largest page bytes | Largest checkpoint bytes | Index ms | Review ms | Peak RSS KiB |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 12,000 | 94 | 11,441 | 7,315 | 1,313 | 69 | 105 | 44,772 |
| 100,000 | 782 | 96,696 | 7,065 | 1,324 | 436 | 685 | 48,940 |

Both manifests matched the published fixture hashes and accepted 400 SOL in simulation. RSS includes the runtime and native memory. These single Windows runs give no estimate of on-chain costs or throughput.
