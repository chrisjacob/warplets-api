# Local Earn checkpoint format

The private in-memory simulation now uses `studio.earn.v2`. A checkpoint contains `format`, `count` and `head`. Its event bodies retain their original shape. The hash domain, journal digests, QA review digests and settlement digests changed. The review binds each admission's evidence digest and the canonical post identity hash used to resolve equal rankings. The evaluator still sees only the blinded job.

V1 checkpoints omitted the format and did not bind the full admission to QA. Replay rejects them. Generate fresh synthetic observations, review and approval with `node platform/studio/earn/demo.mjs`. Keep any earlier evidence separate. Relabeling an old checkpoint cannot upgrade an approval. No production records or migrations are involved.

At settlement the common finalized slot must follow every submission in that week. Across submissions and settlements the ledger rejects an earlier slot or a second timestamp for the same slot. Each slot has one price observation per meme and one stake balance per wallet and meme. Even across overlapping weeks a repeated wallet position counts once toward that meme’s supply ceiling. The same source, meme and price block must retain its exact USD value across slots. Conflicting evidence stops admission or settlement before consuming a day or crediting a balance.

Farcaster captures keep the full cast hash as the tie key. When supplied a short link, the ledger also reserves its canonical URL and verified author plus prefix to avoid ambiguous reuse. The signed capture adapter already presents full links. These are consistency checks on trusted local evidence. They cannot verify a live identity, mint, finalized balance, price block or custody. Existing valid checkpoints keep their v2 encoding. Histories with conflicting evidence now fail replay.

Run `node --test platform/studio/earn/*.test.mjs` from repository root. The 29 passing tests include an X edit-chain tie for the last winning position, short Farcaster links, price conflicts, stale slots, overlapping weeks, overcommitted balances and replay. All fixtures are synthetic.
