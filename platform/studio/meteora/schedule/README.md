# DAMM v2 launch fee decision · 13 December 2026 Sydney

**Ten reductions at nine-second intervals are the most frequent native linear schedule tested that reaches both 90% and 1% exactly over 90 seconds.** Each reduction is 8.9 percentage points. The fee stays at 90% through second 8, drops to 81.1% at second 9 and is still 9.9% at second 89. This materially changes late protection-period pricing. No schedule has been selected or applied to the studio.

## Measured rates

Each percentage uses the stored integer numerator divided by one billion. Each row ran on a fresh 400M token / 120 SOL pool with compounding, timestamp activation and no dynamic fees, referral or alpha vault.

| Schedule | Start | Second 45 | Second 89 | Second 90 and later samples |
| --- | ---: | ---: | ---: | ---: |
| 1 × 90s | 90% | 90% | 90% | 1% |
| 2 × 45s | 90% | 45.5% | 45.5% | 1% |
| 5 × 18s | 90% | 54.4% | 18.8% | 1% |
| **10 × 9s** | **90%** | **45.5%** | **9.9%** | **1%** |
| SDK linear, 90 × 1s | 90% | 45.500004% | 1.9888968% | 1.000008% |
| Nearest finish keeping exact opening, 90 × 1s | 90% | 45.4999995% | 1.9888879% | 0.999999% |
| Exact finish keeping opening ≤90%, 90 × 1s | 89.999992% | 45.499996% | 1.9888888% | 1% |
| SDK exponential, 90 × 1s | 90% | 9.5176529% | 1.0580342% | 1.0065079% |

The [native time scheduler](https://docs.meteora.ag/core-products/damm-v2/fees/time-scheduler) uses fixed integer periods. A linear schedule with both endpoints exact needs a period count dividing both 90 seconds and the 890,000,000 numerator difference. Their greatest common divisor is 10. The four exact rows exhaust the possibilities. The normal SDK helper truncates the per-second decrement to 9,888,888. A raw decrement of 9,888,889 ends ten units below target. For the same decrement to finish exactly at 1%, the opening would have to exceed 90%. Lowering the opening by 80 numerator units with the original decrement gives the closest exact-finish linear variant under the 90% ceiling.

For each of the twelve possible integer period counts, the two adjacent exponential decay factors bracketed 1% without hitting it. For 90 one-second periods the factors were 487 and 488 basis points, ending at 1.0065079% and 0.99703%. Price-based and slot-based schedules cannot guarantee a fixed timestamp duration.

**Review gate.** If exact endpoints take precedence, consider the ten-step option and quote its actual staircase. If one-second changes are required, evaluate the slightly lower opening separately. Either needs approval and synchronized UI, quotation and execution checks. Retain the normal 1% ceiling. Even a nominal 1% rate can exceed that ceiling after rounding a small debit to whole lamports. The current studio target curve, wallet consent and minimum output cannot guarantee the realized fee or a transaction expiry.

## Accounting evidence

The [local replay](compare.py) checked wallet and vault deltas, pool reserves, protocol accrual, locked liquidity and LP claim amounts using the [pinned devnet executable](../replay/pins.json). The program charges the fee on gross SOL input for buys or gross SOL output for sells. Gross fee rounds up. The protocol share is 20% rounded down. Half the rest compounds, rounded down. The remainder accrues to LPs. Each swap checked that the wrapped SOL vault change less reserve and protocol changes equals the LP share. Position claims use the accumulated, floored fee per unit of liquidity at 128 fractional bits.

For the ten-step fixture at second 90, all amounts below are lamports. The sell follows the buy in the same changing pool.

| Direction | Gross SOL side | Fee | Protocol | Compounded | LP share |
| --- | ---: | ---: | ---: | ---: | ---: |
| Buy for 1 SOL | 1,000,000,000 | 10,000,000 | 2,000,000 | 4,000,000 | 4,000,000 |
| Sell 100,000 tokens | 59,500,535 | 595,006 | 119,001 | 238,002 | 238,003 |

Across 95 buy/sell pairs, the original locked position collected 18,666,908,564 of 18,666,908,565 claimable lamports. After adding one tenth of original pool liquidity, the next 1 SOL buy generated 4,000,000 claimable lamports. The locked and additional positions collected 3,636,363 and 363,636 respectively. One lamport remained. The additional position exited with the initial liquidity still locked. The same dilution outcome held for the exact-finish one-second variant. These fixtures exclude transaction fees from the trade fee.

## Reproduce locally

Follow the [existing isolated SDK, Python and image setup](../../../../docs/10X_METEORA_REPLAY.md). With the cached pinned binaries, run from the checkout root.

```powershell
node --no-addons --test platform/studio/meteora/schedule/schedules.probe.mjs
& $python -I platform/studio/meteora/schedule/compare.py
```

Three SDK comparisons passed. The Python command reruns the earlier baseline scenarios when loading their self-testing harness. [Schedules](schedules.mjs) round-trips its original initializer using the pinned SDK IDL and replaces only the time scheduler. The additional comparison covered 31 configurations and 1,752 in-memory swaps. The eight table rows each used 95 buy/sell pairs at seconds 0–90 inclusive, 91, one hour, one day and 30 days. The other 23 exponential configurations used five pairs each at seconds 0, 89, 90, 91 and day 30. Two more buys checked dilution.

The comparison uses disposable VM accounts and controlled timestamps. No transaction left the machine. The result is limited to the pinned program image and unmodified pool settings. It provides no evidence of mainnet equivalence, clock precision at inclusion, immutable fee settings or execution safety.
