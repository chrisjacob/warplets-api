# Launch quote and protection rehearsal

The studio UI imports the deterministic [quote](quote.mjs), [review scenarios](rehearse.mjs) and [presale examples](disclosure.mjs). These calculations use no SDK, RPC, storage or signing. The browser clock advances the illustration only. The [Meteora evidence](../../../docs/10X_METEORA_EVIDENCE.md) covers the separate opt-in SDK workspace, deployment drift and remaining blockers.

## Presale examples

Open [the local presale](http://127.0.0.1:4198/memes#presale) with the [studio server](../README.md). The browser runs the same [Sale](../sale.mjs) transitions as the local operator. Sample commitments use US$100 per SOL. Choose 39 large wallets, add 2 SOL and withdraw 1 SOL. Forty wallets can fund exactly the minimum. Withdraw one more lamport and the feasible raise falls to 39.99999996 SOL. No tokens can be allocated. Already withdrawn funds are excluded from every refund.

Under **What can change the result?**, compare the two exact withdrawals, or choose **A qualifying Card transfer**. The latter is a regular 48-hour sale. One participant exits in full. A second leaves 1 SOL after withdrawing one lamport. Transferring their only qualifying Card from a prior collection drops the close from 40 qualifying wallets to 39 with the same 40 SOL balance. The example distinguishes all withdrawals from that wallet’s withdrawal and refunds it the 1 SOL still held. Switching cases resets the simulated pool decision. Use the arrow keys in each comparison. On smaller screens the links below the controls and result move focus between them.

The model illustrates the intended rules. The [native comparison](../meteora/eligibility/README.md) found that the transfer did not stop the original buyer from receiving tokens. Deposits remain disabled.

A successful close holds refunds while the pool outcome is uncertain. Only the full no-pool recovery example returns the accepted amount. The successful launch example assumes proof of activation one day after close. Its accepted SOL feeds the initial trading quote. Other states show a separately labelled example. Vesting is continuous, the slider samples complete days, no prior claims. Concentration is the largest one and ten allocations divided by original supply, rounded up to a basis point. These fixed fictional wallets supply no evidence of demand or distinct people.

Run `node --test platform/studio/launch/disclosure.test.mjs platform/studio/sale.test.mjs`. The browser suite also checks these transitions at five widths.

## Quoting assumptions

The preview spends SOL against a hypothetical full-range, constant-product pool with the meme as token A, SOL as B, and no dynamic fees or transfer taxes. Use positive BigInt lamports and 9-decimal SPL units. Defaults are 400M tokens, elapsed second 90 and 1% slippage. Spend and quote reserve must be supplied.

- **target** uses (8100 − 89t) / 9000 for whole seconds t from zero to 90 inclusive. **sdk** uses (900000000 − 9888888t) / 1000000000. The latter stops at 1.000008% and fails an exact 1% ceiling.
- Round fees up in lamports. For net input x, token reserve A and SOL reserve B, expected output is floor(Ax / (B + x)). Round the original slippage floor up to the nearest token atom. Price impact measures the output shortfall against spot on the net amount, excluding the fee.
- Market FDV uses B/A times original supply. Entry FDV uses gross spend divided by expected units times original supply. Both round up to whole lamports. Neither includes network fees, rent or wallet costs. Only display percentages use floating point.

[reviewBuy](protection.mjs) is an offline check on synthetic snapshots. It rejects preactivation, excessive nominal or rounded fees, missing high-fee acknowledgement, missing simulated consent, unsupported settings, stale or regressing evidence, conflicting slots, expired blockhashes and fills below the original minimum. The last valid block height is inclusive. The default fee ceiling is 1%. The rehearsal retains the previous 5% maximum slippage control and a conservative quote expiry at the next fee step or 15 seconds during normal trading. These are local assumptions. Refresh always needs a new review. A recheck requires evidence timestamped at the simulated checkpoint and newer than the preceding observation by time or slot. Real capture would need independent freshness and finality verification.

The [browser rehearsal](rehearse.mjs) separates a 16-second pre-send delay from lack of confirmation 16 seconds after quoting. In the second case the simulated pre-send check takes 500 ms. The trade remains unresolved after the local timeout. Check the original signature before any new signature because both may fill. The [signed offline counterexample](../meteora/buy/README.md) demonstrates this distinction. The UI shows the local fee ceiling, separates net price impact from fees and calls attention to rounding of at least one basis point even when the ceiling holds.

A wallet prompt, RPC response or client clock cannot constrain a later on-chain fill. The inspected [DAMM swap2](https://docs.meteora.ag/developer-guides/damm-v2/program/instructions) exact-input payload binds spend and minimum output. A fee ceiling and explicit expiry require additional verified enforcement. The preview never grants execution authority.

## Reproduction and results

Run from the repository root with Node 22.22.3.

```powershell
node --test platform/studio/launch/quote.test.mjs platform/studio/launch/attempts.test.mjs platform/transactions/recovery-reads.test.mjs
```

13 December 2026, 15/15 passed. The test-only SQLite bridge binds an inert limits digest to one existing local swap intent, races 20 identical preparations, then checks replacement eligibility and expiry. A separate retained receipt fixture exercises owner-only recovery, failed and successful outcomes, conflicting receipts and late reconciliation. No keys or signatures are created. No live or historical database is touched.

The deterministic [stress run](stress.mjs) simulated 100 overlapping 0.2 SOL requests per second in 91 separate bursts. Each burst starts from 120 SOL and 400M tokens. The virtual event queue serializes wallet, RPC and inclusion checks against shared reserves. Successful fills add net SOL plus half the fee after the 20% protocol share. No minimum-output failures change reserves. Each successful fill checks the constant-product lower bound. Simulated slots order updates independently of the block-height fixture.

| Outcome | Attempts |
| --- | ---: |
| Simulated fill | 540 |
| Below original minimum | 5,540 |
| Stale quote | 2,020 |
| Expired blockhash | 397 |
| No consent | 364 |
| RPC unavailable | 177 |
| Simulated transaction failure | 62 |

Of 9,100 attempts, 42 filled attempts reconciled after delayed responses and 66 duplicate fill observations were ignored. Virtual wallet p50/p95/p99 delays were 421/1896/2018 ms, RPC delays 106/1186/1231 ms and total scheduled delays 813/2310/3080 ms. These are chosen fixtures. One local run measured 15,540 synchronous checks at 12.1/18.8/30.0 µs p50/p95/p99, 228 ms overall. Timings vary by host. No chain latency, market demand, validator concurrency, execution reliability or devnet performance can be inferred from these samples.

## Interactive decision rehearsal

The [local simulator](http://127.0.0.1:4198/memes#trading) keeps the original target as the example default. In addition to the SDK endpoint mismatch, it can compare nine-second steps with exact endpoints and a one-second candidate starting at 89.999992%. See the [pinned program comparison](../meteora/schedule/README.md). No candidate is approved for deployment. The optional 90-second playback uses monotonic elapsed time, has no network dependency and stops when the user withdraws acknowledgement. It never prompts a wallet.

[Rehearsal](rehearse.mjs) exercises the same non-executable protection checks as the stress suite. A 500 ms observation, 3 s wallet delay, competing 6 SOL buy, declined prompt, blockhash expiry, 16 s delay and lost response are synthetic scenarios. No actual user approval or network simulation is inferred. Expiry uses the next fee step, or 15 seconds after the end. A delayed response cannot grant permission to reissue the order.

Run `node --test platform/studio/launch/*.test.mjs platform/studio/launch-qa/*.test.mjs` and optionally `node --no-addons --test platform/studio/meteora/schedule/schedules.probe.mjs`. Each sample from all three native comparisons is cross-checked against the SDK, including the late time points.

### Browser clock and edge cases

Run `pnpm --dir platform/site build:studio` and `pnpm --dir platform/site test:studio`. The 90-second clock test uses Chromium's controlled page clock at 0, 2.5, 9, 89.999 and 90 seconds, including a simulated missed-timer interval. It also checks explicit stop, replay and acknowledgement withdrawal. It originally exposed a milliseconds-versus-seconds bug. Playback now tests the whole elapsed seconds and schedules against the same monotonic baseline.

Scenario latency is separate from quote age. A refused review has no valid quote age. The sample starts at the beginning of the displayed second. The original estimates stay visible. A competing buy that still meets the original minimum shows the refreshed output and fee-inclusive entry FDV separately. Whole-lamport rounding can consume a positive spend completely. The simulator blocks that case, shows a 100% effective fee and retains the schedule and timer. At mobile widths the slider has a nearby live fee summary. Large values were inspected at 320 px. The [signed local program exercises](../meteora/buy/README.md) demonstrate why a successful preview cannot authorize a purchase.
