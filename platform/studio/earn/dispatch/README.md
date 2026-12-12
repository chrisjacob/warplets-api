# Offline Earn dispatch rehearsal

Run `node --test platform/studio/earn/dispatch/rehearsal.test.mjs` from the repository root. The test file includes a complete synthetic example.

`openDispatchRehearsal(ledger, plan, options, blobs)` reads the complete local Earn review through `ledger.jobs(plan)`. Use the trusted Earn ledger or combined journal. Ordinary integrity exclusions run before batching. The rehearsal never calls a provider, loads credentials, records a review, approves a result or settles a reward.

Supply `limits` for requests, bytes and tokens per batch plus attempts per batch, a `rerunModel`, and `rates` keyed by both applicable pinned models. Each rate supplies a positive integer input token ceiling for the whole request including images, plus positive BigInt `inputUnits` and `outputUnits` per token. The BigInt `allowance` defaults to zero. All units are fictional.

Each request reserves `inputTokens × inputUnits + 600 × outputUnits` for every allowed attempt. Planning reserves the current eligible jobs and a rerun of **all admissions**, including currently excluded entries. A shortfall or oversized request blocks the entire plan. Bytes count canonical UTF-8 lines of `{jobId, request}` including the newline and embedded media. The changed rerun is checked again before exposing its first batch.

- `next()` returns an opaque attempt ID and a range in the ordered blinded jobs. Repeated reads return the same attempt. Only `unsent(attemptId)` permits a bounded retry.
- `unknown(attemptId)` holds the queue. Reconcile with `accept(attemptId, rows, independentlyRetainedBatchDigest)`. Duplicate identical results count once. Mismatched captures, reused response IDs or excess reported usage block progress.
- `finish(independentlyRetainedCohortDigest)` checks the entire ordered transcript. Treat its results as private. After a separate ledger review, `rerun(revisedPlan, blobs)` can use the one reserved round for the same roster.

The fixture computes its own pins for reproducibility. Real evidence would need independent capture and provenance. This in-memory exercise assumes honest ceilings and unsent declarations. It has no durable leases, rate clock, real tokenizer or account-wide enforcement. It makes no throughput or production cost prediction.
