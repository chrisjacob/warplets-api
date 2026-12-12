# Regular access from replayed ownership

This private synthetic rehearsal connects [RewardBook](../../rewards/book.mjs), [holder backfill](../../access/history/README.md) and the [regular operator](../README.md). It exercises the existing D07 admission rules. The example uses no public wallet, provider, signing key or persistent database.

From the checkout root with Node 22, run the two scenarios and their tests.

```powershell
node platform/studio/operators/replay/demo.mjs
node --test platform/studio/operators/replay/review.test.mjs
```

## Why one transfer changes the result

After two successful launches, a pair of 1X Cards from the first launch is inactive. The opening inventory includes both. Thirty-nine registered holders each acquired 10,000 tokens twenty days before opening and staked 4,000. They registered one day before opening. Their earlier history qualifies them for the fixed snapshot. Each commits 1 SOL.

One holder upgrades the pair. The 2X primary becomes active again and the second Card stays at 1X. The primary transfers unused to a participant with no holder route, who commits 2 SOL. The original owner keeps their static place. Resale removes the new participant's continuing eligibility and the next owner cannot reuse that Card. The participant can still withdraw 1 SOL.

| At the 48-hour deadline | Qualifying | Net commitments | Accepted | Refundable | Local state |
| --- | ---: | ---: | ---: | ---: | --- |
| The Card stays with the next owner | 39 | 40 SOL | 0 | 40 SOL | Refunding |
| The participant reacquires the same Card | 40 | 40 SOL | 40 SOL | 0 | Awaiting pool evidence |

Requalification after reacquiring the same asset follows the existing rehearsal assumption. Substitution is unresolved. The CLI prints amounts in lamports. Neither scenario opens trading or pays anyone.

## Evidence boundary

[The replay](review.mjs) checks the separately retained [fixture commitments](pins.mjs) before creating the in-memory presale. Use `ownershipPins(capture, holderPins)` only on original reviewed synthetic input. Use `replayRegular(capture, expected)` on the later replay. Regenerating expected hashes from a submitted copy defeats the comparison.

- The holder stream is checked against its original opening and terminal hashes. At opening, the two sources must agree on each registered wallet's liquid and staked balance for every historical meme. The holder stream provides the intraday history. The regular operator must reproduce every rank and score.
- Every Card comes from an accepted mint. At each cut, the replay compares the asset count with the collections' minted totals and reads every asset in sorted order. Each commitment covers sale terms, earlier events, the cut's time, slot and order, the reward cursor, launch index, collection, mint and launch times, owner, Level and asset version. The final hash also binds funding, withdrawals and close.
- A later mutation in the same slot invalidates a cut even when the owner changes back. Funding and close require a fresh cut. The regular operator requires a higher slot for that observation. At the deadline it must still have the deadline timestamp. Withdrawals remain available under the ordinary sale rules.
- The fixture stages at most 20,000 events and 100,000 total inventory rows across cuts. The existing whitelist accepts at most 10,000 Cards per observation. Oversized inventories fail in full. No inactive or excess rows are silently discarded.

The source supplies synthetic timestamps, finalized ordering, mint draws, payments, eligibility facts and the opening rate. Local hashes cannot establish whether these observations are authentic or complete on-chain. This test adds no production admission route or independently enforceable escrow condition.
