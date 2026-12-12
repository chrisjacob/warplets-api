# Local Earn checkpoint format

The private in-memory simulation now uses `studio.earn.v2`. A checkpoint contains `format`, `count` and `head`. Its event bodies retain their original shape. The hash domain, journal digests, QA review digests and settlement digests changed. The review binds each admission's evidence digest and the canonical post identity hash used to resolve equal rankings. The evaluator still sees only the blinded job.

V1 checkpoints omitted the format and did not bind the full admission to QA. Replay rejects them. Generate fresh synthetic observations, review and approval with `node platform/studio/earn/demo.mjs`. Keep any earlier evidence separate. Relabeling an old checkpoint cannot upgrade an approval. No production records or migrations are involved.

At settlement the common finalized slot must follow every submission in that week. Across submissions and settlements the ledger rejects an earlier slot or a second timestamp for the same slot. Each slot has one price observation per meme and one stake balance per wallet and meme. Even across overlapping weeks a repeated wallet position counts once toward that meme’s supply ceiling. The same source, meme and price block must retain its exact USD value across slots. Conflicting evidence stops admission or settlement before consuming a day or crediting a balance.

Farcaster captures keep the full cast hash as the tie key. When supplied a short link, the ledger also reserves its canonical URL and verified author plus prefix to avoid ambiguous reuse. The signed capture adapter already presents full links. These are consistency checks on trusted local evidence. They cannot verify a live identity, mint, finalized balance, price block or custody. Existing valid checkpoints keep their v2 encoding. Histories with conflicting evidence now fail replay.

Run `node --test --test-concurrency=1 platform/studio/earn/*.test.mjs platform/studio/earn/dispatch/*.test.mjs platform/studio/earn/integrity/*.test.mjs` from the repository root. All fixtures are synthetic.

## Private image evidence

The [offline request builder](review.mjs) accepts up to four distinct SHA-256 digests. Each must match the exact [synthetic RGB8 PNG](image.mjs) supplied in memory. For a fixture, pass already sanitized, tightly packed RGB pixels to `fixturePng(width, height, pixels)`, then hash the resulting bytes. Keep the original pin. Never substitute newly encoded bytes under an existing source hash.

Each side is limited to 1,024 pixels, the area to 262,144 pixels and the file to 1 MiB. Only one IHDR, one IDAT and an empty IEND are accepted in order. Every checksum, unfiltered row and output length is checked. Inflation is bounded to the declared rows, at most 787,456 bytes. The compressed stream must match the local Node 22 zlib level-zero encoding exactly.

JPEG, unnormalized PNG, metadata, animation, extra chunks and trailing data hold the request. [Capture replay](captures.mjs) and [dispatch planning](dispatch/rehearsal.mjs) use the same checks. A bad image blocks the entire plan. The default allowance remains zero. No provider is called.

Admission records only image hashes. A signed embed or matching digest cannot establish moderation, privacy or safe pixel content. External media needs a separately reviewed processor and provenance before use. This rehearsal never retrieves or edits it.

## Showing the final arithmetic

Call `explainedReport(start)` on the local Earn ledger or current combined journal after settlement. The synthetic examples include one numeric row per ranked winner and an award per budget in that budget's order. The four validated components come from the final approved answer, keyed by entry before ranking. `rankScaled` is the ranking score multiplied by 10,000. Reward points always use full entry Level. An award is the integer floor of accrued atomic units times points divided by the global denominator. Subsequent claims do not rewrite a report.

Use `report(start)` for aggregates. The model draft builder rejects individual rows, private extensions and unbalanced budgets. No winner story, submitted quote or reason is model-generated for display. Only the fixed synthetic site examples include a breakdown. Public release of actual individual data would require separate privacy, policy and owner review. Run `node --test platform/studio/earn/explained.test.mjs`.
