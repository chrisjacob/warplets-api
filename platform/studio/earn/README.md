# Local Earn checkpoint format

The private in-memory simulation now uses `studio.earn.v2`. A checkpoint contains `format`, `count` and `head`. Its event bodies retain their original shape. The hash domain, journal digests, QA review digests and settlement digests changed. The review binds each admission's evidence digest and the canonical post identity hash used to resolve equal rankings. The evaluator still sees only the blinded job.

V1 checkpoints omitted the format and did not bind the full admission to QA. Replay rejects them. Generate fresh synthetic observations, review and approval with `node platform/studio/earn/demo.mjs`. Keep any earlier evidence separate. Relabeling an old checkpoint cannot upgrade an approval. No production records or migrations are involved.

At settlement the common finalized slot must follow every submission in that week. Distinct wallet observations for one meme cannot total more than its original supply. This is a consistency check on already trusted evidence. A live adapter would also need verified mint identity, finality, a stake ledger reconciled to actual token custody and a protected checkpoint outside the journal.

Run `node --test platform/studio/earn/*.test.mjs` from repository root. The checks include an X edit chain that changes the outcome of a tie for the last winning position, stale slots, overcommitted balances and version mismatch. All fixtures are synthetic.
