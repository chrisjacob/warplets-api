# One lamport at the 40-wallet boundary

**Gate 2 remains blocked.** Run from the checkout root with the [existing local replay prerequisites](../../../../docs/10X_METEORA_REPLAY.md) already cached. Use the solders 0.29.0 virtual environment. The example uses the local Card lab environment.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I platform/studio/meteora/boundary/compare.py
```

Two `PASS comparison` lines confirm the disagreement. The [harness](../replay/replay.py) verifies the cached [image hashes](../replay/pins.json), transaction signatures and packet sizes. The [shared helper](../replay/packets.mjs) uses the pinned Presale 0.1.1 SDK to serialize one partial withdrawal. The [local model](compare.mjs) replays the same deposits, withdrawal and close through Studio. No network, real funds, durable keys or pool activation. The pure JS binding warning is expected.

All 40 wallets stay eligible in a 48-hour sale at a synthetic US$100/SOL. Each has a 100 SOL deposit cap and pays zero deposit fees. Thirty-nine deposit 100 SOL each. The last deposits 2 SOL and withdraws either 1 SOL or 1 SOL plus one lamport one second before close. Both remaining balances exceed the 0.1 SOL minimum. The test checks every escrow, buyer account, vault and creator proceeds. Refunds below exclude the earlier withdrawal. Quote balances are wSOL in lamports. Token balances are nine-decimal base units.

| Observed or modeled amount | Last net 1 SOL | Last net 0.999999999 SOL |
| --- | ---: | ---: |
| Studio maximum feasible quote | 40,000,000,000 | 39,999,999,960 |
| Studio accepted quote | 40,000,000,000 | 0 |
| Studio refund | 3,861,000,000,000 pending pool | 3,900,999,999,999 immediately refundable |
| Studio eventual tokens per wallet | 10,000,000,000,000,000 conditional | 0 |
| Native creator withdrawal | 400,000,000,000 | 400,000,000,000 |
| Native refund per large wallet | 89,746,218,918 | 89,746,218,918 |
| Native refund to last wallet | 897,462,189 | 897,462,188 |
| Native tokens per large wallet | 10,253,781,081,773,904 | 10,253,781,081,776,532 |
| Native tokens to last wallet | 102,537,810,817,739 | 102,537,810,715,227 |
| Native quote / token vault residual | 9 / 5 | 9 / 25 |

With 40 wallets and a 1% original supply limit, each must take exactly one fortieth of the 400M sale reserve at one price. The smallest commitment therefore limits total acceptance to 40 times its value. One lamport less cuts the feasible raise by 40 lamports below the US$4,000 threshold. Studio releases no tokens without pool activation. Native Presale allows all 40 to claim 30 days after close in both runs, including 39 above the 10M limit. This isolates allocation and threshold behavior even with admission and personal caps in place.
