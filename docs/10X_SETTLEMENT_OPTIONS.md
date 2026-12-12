# Presale settlement options and independent review

**Decision for the rehearsal** · Keep the approved economics. Keep live commitments disabled. Use the existing [studio settlement](../platform/studio/presale.mjs) to propose allocations and the new [independent verifier](../platform/studio/settlement/verify.mjs) to review them offline. Neither moves funds. A manifest that passes review establishes arithmetic relative to one supplied snapshot. It gives no authority to sign, release funds or open trading.

The [escrow investigation](10X_ESCROW_DESIGN.md) now compares all eight cases on the pinned native program and a tested, isolated candidate. The native vault differs on 300 of 379 rows. The separately signed candidate payments match all rows under a test driver. Enforceable custody remains unresolved.

## Which approach preserves the terms?

| Approach | What it enforces | Dependence and failure modes | Conclusion |
| --- | --- | --- | --- |
| Native permissioned Presale | Escrow admission, a fixed personal quote limit, deadline, aggregate minimum, pro rata allocation and refund paths | [Native formulas](https://docs.meteora.ag/helper-products/presale-vault/formulas) use deposited share. In [local program execution](10X_METEORA_REPLAY.md) a sole 40 SOL buyer received 400M tokens. A mixed sale released 400 SOL against an approved 120 SOL. Creator withdrawal and claim timing are independent of pool success. | Fails the 40-wallet rule, dynamic cap, exact dust distribution and launch conditions. |
| Predetermined token maximum or quote cap at admission | Can restrict who enters and how much they commit | A 10M maximum is known in advance. Its SOL value depends on the final accepted raise. At USD 100/SOL the same 10 SOL bid receives 10M tokens among 40 equal bidders, 5M among 80, and a full refund among 39. Withdrawals or curated additions can switch outcomes. Splitting registries cannot ensure a common price. Requiring another deposit after closing adds dropout and repricing risk. | Useful for screening. A fixed admission decision cannot settle the final book. |
| Fixed USD 100 maximum | At a pinned rate, rounding the ceiling down keeps a full bid at or below one fortieth of the minimum successful raise. This bounds an ideal proportional share on success. | Displaces the approved USD 10,000 limit. At USD 100/SOL, 40 full bids reach the minimum and 400 reach the maximum. At USD 101/SOL the corresponding full bids fall short by 37 and 360 lamports, requiring 41 and 401. Minimum balance, eligibility, dust, funding window, custody and launch gates remain. | Economic change requiring owner approval. No fallback applied. |
| Signed allocation list, manual escrow or multisig | Independent parties can review each manifest before authorizing it | An operator quorum can omit wallets, substitute another list, spend elsewhere or disappear. An inclusion proof alone cannot establish completeness, maximum feasible raise or fairness across the rest of the list. | Lowest additional code for a rehearsal. Inadequate as a trustless funding mechanism. |
| Narrow audited escrow and settlement extension, retaining DAMM | Could enforce one frozen book, bounded verification, refund rights and a single allowed funding and lock path | Requires new custody, arithmetic and state-transition logic, a complete input commitment and a timeout with permissionless recovery. [Bounded verification](../platform/studio/escrow/README.md) and timeout refunds work in the model. Actual program costs, control of funds and complete Card history remain unproved. | Smallest **candidate identified** for preserving both economics and enforcement. A preliminary architecture is available. Contract implementation, cost review, authorization and audit remain open. |

The [native instruction list](https://docs.meteora.ag/developer-guides/presale-vault/program/instructions) and [configuration guide](https://docs.meteora.ag/helper-products/presale-vault/configuration-guide) do not establish manual early closure for a year-long pro rata sale. Calling the same vault from an extension would leave its independent withdrawal, refund and vesting rules in effect. The narrow candidate would control the deposits directly, while retaining DAMM for the pool. A protocol-supported upgrade that enforces the same invariants could reduce this scope. Re-run the same fixtures on any proposed revision.

### Admission cannot settle the final book

The [paired Core runs](../platform/studio/meteora/eligibility/README.md) kept all commitment amounts and withdrawals identical. One signed Card transfer changed the approved outcome from exactly 40 SOL accepted to a failed sale with full refunds. The native path paid the original buyer in both cases. Separately, the [one-lamport comparison](../platform/studio/meteora/boundary/README.md) kept eligibility constant and changed only the withdrawal amount. Each factor independently invalidates a settlement decision based on admission alone. Check both at the exact closing cut. The [founding timing control](../platform/studio/meteora/early/README.md) also rules out ordinary early creator withdrawal as a way to freeze the sale.

## Run a review

From the checkout root with Node 22.22.3. There are no package installs, SDKs, RPC calls or credentials. The two file-producing commands create new files exclusively. Keep private snapshots and manifests out of Git.

```powershell
node --test platform/studio/settlement/review.test.mjs

$tool = 'platform/studio/settlement/review.mjs'
$dir = Join-Path 'platform/.local' ('review-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $dir | Out-Null
$source = Join-Path $dir 'ledger.tsv'
$proposal = Join-Path $dir 'result.tsv'
node $tool fixture 12000 $source
$trusted = (Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash
node $tool propose $source $proposal
node --max-old-space-size=32 $tool verify $proposal $trusted
if ($LASTEXITCODE -ne 0) { throw 'Manifest review failed' }
```

The commands generate both halves for the demo. For independent review, obtain the frozen ledger digest separately from the proposer. Review the wallet aggregation, eligibility evidence, cutoff, sale identity, finality and opening price before trusting that digest. Run only the verification command on the submitted manifest with that digest. Record the returned manifest hash and compare it again before any later use. A failed economic sale with full refunds can be a **valid manifest**. Check `success`, `accepted` and `refunds` separately. Every report sets `executable` to false.

### File contract

Use ASCII, one tab per separator, a final LF after every line, and canonical unsigned base-10 integers with no leading zeros. One row per wallet in strict ascending ASCII order. Include fully withdrawn and ineligible wallets. Aggregate deposits and withdrawals before export. Sale, cutoff and wallet identifiers follow the existing studio fixture grammar `[A-Za-z0-9_-]{1,64}`. These labels do not authenticate a chain address. The cutoff label must identify the independently retained finalized eligibility and commitment snapshot.

| Record | Fields in order |
| --- | --- |
| Ledger header | `10x-ledger-v1`, sale ID, cutoff ID, opening reference Unix seconds, USD micros per SOL |
| Ledger row | Wallet ID, committed lamports, eligibility flag (0 or 1) |
| Manifest header | `10x-result-v1`, same four metadata fields, feasible lamports, accepted lamports, strictly saturated count, unsaturated commitment weight in lamports |
| Manifest row | Same three ledger fields, accepted lamports, refunded lamports, sale token atoms |

The verifier reconstructs the ledger header and each three-field row as it reads the proposal. It hashes that stream with SHA-256, compares it to the external digest and separately hashes the complete manifest. An omitted, replaced, reordered or duplicated wallet cannot pass as the same snapshot. An incorrect source ledger can still produce a mathematically valid report.

The development limit is 100,000 rows and 320 bytes per line. The CLI reads 32 KiB chunks. Inputs outside these limits fail the whole review. Never split one sale into independently settled chunks or truncate records. The reference [proposer](../platform/studio/settlement/propose.mjs) materializes and sorts the book. Verification is a single linear scan with fixed-size aggregate state, two hashes, the previous wallet, and four rounding boundary rows. No model or proposer code is loaded during verification. The shared [format parser](../platform/studio/settlement/format.mjs) handles file syntax only.

## Why one pass is sufficient

The verifier independently computes the USD thresholds with upward rounding for minima and downward rounding for maxima. The fixture uses nine decimal token places and one billion original tokens. The sale reserve is `D = 400,000,000 × 10^9` atoms. A wallet may receive at most `D / 40`. All arithmetic uses integers. Invalid nonzero balances fail even for excluded wallets.

1. **Certify maximum feasible funding.** Let `F` be the proposed feasible lamports, `H` the raise ceiling and `q = floor(F / 40)`. For eligible positive commitments `cᵢ`, compute `C(q) = Σ min(cᵢ, q)` and `C(q+1)` in the same scan. Within the current bucket the largest possible amount is `min(H, C(q), 40q+39)`. Require equality to `F`. If the next bucket fits under the ceiling, require `C(q+1) < 40(q+1)`. Every later bucket then fails because each `min(cᵢ / x, 1)` is non-increasing for positive `x`. This works at zero and across gaps between feasible integer raises.
2. **Apply the success rules.** Require at least 40 qualifying funded wallets and the minimum feasible raise to accept funds. On failure the accepted amount, token allocation and both witness values must be zero. Return every lamport.
3. **Check capped proportions without sorting.** On success let `R = F`. The proposer supplies a count `s` of strictly capped wallets and total uncapped commitment weight `W`. Set `P = R − s q` and require `0 < P ≤ W`. A row is strictly capped exactly when `cᵢ P > q W`. It must receive `q` lamports. All other eligible rows have ideal quota `cᵢ P / W`. Recount the capped rows and resummate the remaining commitments to prove both witness values. A quota exactly at the cap stays in the proportional set.
4. **Check largest remainders twice.** For the uncapped quote rows, then for all eligible token quotas `acceptedᵢ D / R`, require the floor or a single extra unit on a positive remainder. Rank by descending remainder then ascending ASCII wallet. The lowest-ranked extra-unit recipient must outrank the highest-ranked nonrecipient. Together with the exact totals this proves the correct number and identity of all extra-unit recipients. There is one ideal clearing price, with integer rounding visible per wallet.
5. **Conserve every unit.** Refunds plus accepted lamports must equal each deposit. Excluded or zero-funded rows receive no tokens or accepted quote. Verify both per-wallet limits and the aggregate accepted, refunded and token totals.

### Measured evidence

[12 tests passed](../platform/studio/settlement/review.test.mjs) including 250 seeded ledgers checked against every candidate raise from 1 to 400 lamports and 300 seeded fractional-rate ledgers. Negative cases include balanced but smaller raises, wrong tie recipients in both stages, changed eligibility, a missing fully withdrawn row, duplicate wallets, invalid widths and malformed encodings. Tests include a 40-saturated-wallet case with 39 residual lamports and aggregate weight above the range of a single unsigned 64-bit value.

| Synthetic input | Qualifying | Manifest bytes | Accepted | Observed local verification |
| --- | ---: | ---: | ---: | ---: |
| 12,000 rows | 11,713 | 676,022 | 400 SOL | 242 ms including CLI startup |
| 100,000 rows | 97,614 | 5,437,090 | 400 SOL | 636 ms including CLI startup with 32 MiB V8 old-space limit |

The 12,000-row manifest SHA-256 is `f7f44ba0bdf0f2f1d8ef8888f20d161bb74578286cbafd353c660a0f10151efd`. The 100,000-row digest is `1ccc52066dcb7528ee6f03a002a5fe33b87a0f00729458b22270a3c5788d70db`. These timings are single local observations. The V8 limit applies only to old space. No validator compute, account rent, chain throughput or production capacity is inferred.

## Gates before any funded path

- **Inputs and closure.** Prove authenticated deposits, withdrawals, exact lower and upper bounds, immutable opening rate and freshness, curated expansion, continuing eligibility, duplicate prevention across all entry routes, and complete frozen membership. Enforce a published early-close rule and hard deadline. Resolve missing eligibility evidence before settlement or refund on timeout.
- **Full verification and progress.** Bind the frozen ledger to actual escrow balances and the same sale, network, mint, version and cutoff. Any paged implementation must bind a single proposal, page sequence, cumulative totals and exact row count. Reject omissions, repeated pages, restarts with changed data and cross-sale reuse. Support independent resumption, bounded failure and permissionless full refunds before irreversible pool funding. Verify checked arithmetic widths, account sizes, cost and liveness at the intended maximum. The offline digest supplies none of those chain guarantees.
- **Launch and recovery.** Enforce one terminal outcome. Either all accepted quote and 400M LP tokens enter the intended equal-price pool with the initial position permanently locked, or the funds remain recoverable for full refunds. No unilateral withdrawal. Prove publicly active trading before 30-day linear vesting starts. Test launch failure, delayed activation and exact retry behavior. The [local combined transaction](10X_METEORA_REPLAY.md) left just 27 bytes of packet headroom and allowed a pre-activation claim.
- **Claims and authorization.** Bind each refund and vested claim to the verified wallet entitlement, reconcile partial and repeated claims and prohibit double payouts. Require independent review of custody, upgrade control, transaction safety and recovery, followed by authorized integration tests and audit. No signing service, deployment or economic change is authorized by this note.

## Raw SOL/USD precision

For [the signed Pyth Solana spot fixture](10X_ORACLE_EVIDENCE.md), replace both header identifiers with `10x-ledger-v2` and `10x-result-v2`. Their fifth field is the exact positive integer SOL/USD price mantissa in units of 10⁻⁸ USD, bounded by signed i64. There is no change to the output quotas or allocation method. The matching source header is included in the input digest, so a scale swap breaks verification. A v1 ledger remains a microdollar fixture and cannot bind an eight-decimal price by rounding. The signed envelope, authorized registry, launch and cutoff still need independent immutable association before any monetary use.

## Private end-to-end review of a regular or founding close

Run `node --test platform/studio/settlement/clearance.test.mjs platform/studio/settlement/funding.test.mjs` from the checkout root. [reviewClose](../platform/studio/settlement/clearance.mjs) takes a pending successful sale and an independently retained set of pins. It replays the access journal, verifies a signed spot observation under the pinned local signer registry, checks the exact sale terms and feeds the proposed payout bytes into the independent streaming verifier. It then compares the digest of every sorted allocation row against the actual sale cut. Aggregate totals alone cannot detect a redirected payout.

The v2 close review also requires a separate `fundingDigest`. Retain the ordered deposit, withdrawal and close commands at observation time. Use [fundingBook](../platform/studio/settlement/funding.mjs) on that original capture with the published sale terms. Each command binds the sale, event ID, time, slot and any recorded admission version, plus the wallet, amount and any Card selected for a transfer. The founding notice digest and exact close are checked separately. The operator replay must match the original order, commitment limits at each step, gross deposits, prior withdrawals, peak, every net balance including zero and the exact cutoff. Identical final balances alone cannot distinguish an omitted withdrawal. Ordinary practice withdrawals remain possible after eligibility loss, including in older examples without slots. A missing slot or legacy review lacking the new pin requires a fresh review from complete evidence. Do not infer missing history from final balances.

The [synthetic scenario](../platform/studio/settlement/fixture.mjs) commits ten lots of 100 SOL and ninety lots of 1 SOL at $100/SOL, retains 120 SOL and earmarks 970 SOL in refunds. The 100 eligible wallets receive exactly 400M tokens collectively. A rewritten file with the same totals, a different sale or a recovery during review cannot pass. The receipt is scoped to one in-memory operator instance. After restart, repeat the full review. Nothing here authenticates the original observations or independently enforces escrow. All pins are generated locally for tests. In a real review they must come from trusted independent sources.

## Failed sales and complete recovery

Run `node --test platform/studio/settlement/refunds.test.mjs`. The [refund reviewer](../platform/studio/settlement/refunds.mjs) reuses the original signed price, access, funding and ledger pins. Retain a separate sequence of recovery and refund observations. Compute `refundDigest(pins.fundingDigest, events)` on that capture and pass it as the fifth argument to `reviewRefunds`. Recheck after each batch. An empty sequence has its own pin. A summary applies to the exact observed prefix only. New payments require a new review.

- Failed sale at the deadline. Verify the original failure, zero accepted quote, zero token entitlements and full net refunds, including buyers who lost eligibility. A fully withdrawn wallet receives nothing more.
- Failed pool creation. Retain the successful close independently of the live refund balances. Require the full accepted amount recovered and the no-pool observation before comparing partial or final refunds against the original commitments. Conditional allocations cannot be activated after recovery.
- Check the paid and remaining balance of **every wallet** and total conservation. A changed payment during asynchronous verification invalidates the review. `complete` means every modeled refund is paid. A valid partial review still has money outstanding. No refund review can authorize activation.

In the [regular case](../platform/studio/settlement/failure.mjs), one buyer withdraws in full, a second loses Card access and withdraws one lamport. Only 39 wallets qualify, although 40 SOL remains. The former Card holder retains the right to their full remaining 1 SOL. Slots cannot go backwards across Card cuts, transfers and close. The regular close slot identifies the deadline cut even when processing occurs later. These observations are local. An enforceable escrow must independently establish ownership, finality, rollback, available balances and an exit without operator discretion.

## Resumable review

[Independent page verification](../platform/studio/settlement/resume/README.md) now shares the uninterrupted arithmetic and preserves all three original digests. An indexing pass authenticates the bytes against both external pins. The reviewer can then advance one 128-row page at a time, persisting the next checkpoint and separately retaining its digest. It can only finish at the pinned end with every rounding and conservation check satisfied. The [private SQLite reviewer](../platform/studio/settlement/resume/README.md#durable-local-review) now persists a batch atomically, supports exact retries after interrupted acknowledgements, and checks all final bytes against the original hash. The offline drill covers a process restart. A supplied digest stored beside an untrusted checkpoint is insufficient. This does not replace the final operator review above or give a contract or service a secure source of truth.

## Successful launch, excess refunds and vesting

The [post-launch review](../platform/studio/settlement/clearance.mjs) closes the gap between a conditional allocation and the last observed payment. Keep the original `reviewClose` digest, signed price evidence, funding pins, access evidence and proposed manifest. Separately retain activation, excess refunds and vested payments in observed order. Never derive this independent record from the operator being reviewed.

1. Compute [distributionDigest](../platform/studio/settlement/distributions.mjs) over the funding pin and those events. Each event includes the sale, time, unique observation ID and all applicable amounts. Preserve the original launch and signature evidence separately. Use one ID per economic event.
2. Call `reviewDistributions(operator, opening, manifest, pins, {closeDigest, distributionDigest, asOf})`. Use the original review digest for `closeDigest` and Unix seconds for `asOf`. Repeat the full review after any new observation. A change during a streamed review invalidates that run. A snapshot with later events cannot be read at an earlier time.
3. Compare the returned summary and retain its digest independently. It binds the exact close to the observed prefix and review time. The verifier rechecks the original source, price, allocation and access. It independently floors vesting per wallet at each claim, then reconciles all balances at the requested time. A claim one second early fails even if the final totals are correct. Outstanding excess and unclaimed tokens remain separate. A completed report has neither obligation left and can never authorize another launch.

Run `node --test platform/studio/settlement/distributions.test.mjs platform/studio/settlement/launched.test.mjs`. The [offline VM bridge](../platform/studio/activation/bridge.mjs) additionally checks the signed regular and founding cycles at launch and after final vesting. Each activated fixture reconciled 120 SOL of liquidity, 970 SOL returned across ten refunds, and 400M tokens across 102 claims. The rollback control returned all 1,090 SOL and released no tokens. These are isolated simulations. The observer must still establish completeness, custody, signatures, chain finality and identity of the relevant mint and pool externally.

## Checking other launch routes · 13 December 2026

**Decision. Keep the existing settlement gate closed.** The most useful additional mechanism found is graduation-relative timing. The reviewed alternatives do not demonstrate the required terms together. This is a documentation and arithmetic comparison only. No Genesis or Alpha Vault program was executed in this pass.

- [Meteora Presale changelog](https://docs.meteora.ag/developer-guides/presale-vault/changelog) describes program 0.1.1. The [instruction reference](https://docs.meteora.ag/developer-guides/presale-vault/program/instructions) does not establish a replacement for the failed [native controls](10X_LAUNCH_GATES.md#gate-2-presale-controls). These sources alone cannot prove a particular cluster's deployed version.
- [Meteora Alpha Vault](https://docs.meteora.ag/helper-products/alpha-vault/what-is-alpha-vault) can link to DAMM v2. It uses pooled funds to buy before public trading. The approved sale requires pairing all accepted quote with the initial token reserve and locking that liquidity. These flows have different economics.
- [Metaplex Genesis Launch Pool](https://www.metaplex.com/docs/smart-contracts/genesis/launch-pool#oversubscription-and-pro-rata-refund-math) can combine a minimum quote threshold and a soft cap. The cap is set before finalization. At oversubscription the quote kept per participant rounds upward. Token weights continue to use the full deposits. A bucket cap alone cannot implement the 10M allocation limit for each participant.
- [Genesis conditions](https://www.metaplex.com/docs/smart-contracts/genesis/conditions) let claim timing reference creation of a Raydium CPMM pool. A late trigger preserves the original time plus offset. The [provider walkthrough](https://www.metaplex.com/docs/smart-contracts/genesis/launch-pool-lifecycle) identifies SDK 0.44.0 and Genesis v0.41.0. This is useful evidence about timing. It does not prove a DAMM launch, first successful tradability or a full unwind after failed pool creation.

### Reproducible counterexamples

Run `node platform/studio/settlement/genesis-comparison.mjs` and `node --test platform/studio/settlement/genesis-comparison.test.mjs`. The [calculation](../platform/studio/settlement/genesis-comparison.mjs) uses US$100 per SOL, one deposit per participant, a 40 SOL threshold, a 400 SOL cap, uniform weights and no fees, bonuses or penalties. It assumes admission on entry and no additional eligibility check at close. Ideal token shares are rational values. The calculation makes no claim about deployed token rounding.

| Synthetic commitments | 10X accepted SOL | Genesis model routed SOL | Difference |
| --- | ---: | ---: | --- |
| 10 × 100 SOL and 90 × 1 SOL | 120 | 400 | Large wallets exceed 10M tokens. 90 lamports remain after refunds and routing. |
| 41 × 10 SOL | 400 | 400 | Genesis refunds one lamport less across all wallets. |
| 39 × 2 SOL | 0 | 78 | Amount alone misses the minimum wallet count. |
| 40 × 1 SOL, one loses eligibility | 0 | 40 | Entry-only checks miss a changed close. |
| 40 × 1 SOL | 40 | 40 | Exact threshold control matches. |
| 39 × 1 SOL | 0 | 0 | Full refund control matches. |
| 39 × 100 SOL, final wallet leaves 1 SOL after withdrawing | 40 | 400 | All 40 quote results differ. Nine lamports remain. |
| Same, final wallet withdraws one more lamport | 0 | 400 | 10X must refund every remaining lamport. Nine lamports remain in the modeled bucket. |

The withdrawal controls use the net deposits after honoring both withdrawals without fees. This isolates settlement math. No claim is made about availability of either withdrawal on Genesis. The [tests](../platform/studio/settlement/genesis-comparison.test.mjs) bind all eight input books and 379 results to the same [verified reference](../platform/studio/settlement/cases.test.mjs). Six books differ on quote alone, affecting 260 wallets. There are 127 ideal token shares above 10M. These counts overlap. The 300 differing rows on [Meteora](../platform/studio/meteora/eight/README.md) include token amounts and come from program execution.

**Could another soft cap fix it?** For wallet deposit `d`, target retained amount `a`, total deposits `T` and effective cap `C`, the [documented ceiling rule](https://www.metaplex.com/docs/smart-contracts/genesis/launch-pool#oversubscription-and-pro-rata-refund-math) requires `(a − 1)T < dC ≤ aT`. Intersecting those integer ranges across wallets leaves no possible cap for the mixed book, equal 41-wallet rounding book or exact post-withdrawal success. Even a cap selected separately for each of those books would fail. This check allows dust, ignores token allocations and asks only whether all wallet refunds could match. The amount threshold has its own contradiction. Two books contain exactly 40 SOL but require opposite outcomes when one wallet loses eligibility. Changing only the floor and cap cannot reproduce the approved rules.

[Metaplex-hosted launch pages](https://www.metaplex.com/docs/dev-tools/cli/genesis/launch) would give users a familiar alternative interface. That changes where a transaction is presented. It leaves the bucket arithmetic in force.

For a new candidate, first demonstrate the differing cases and both matching controls, then the one-lamport withdrawal, transfer, founding date, locked pool, trading-clock and recovery cases. Require the identified program revision, configured rules, exact wallet deltas and independently verified outcomes. No fixed cap or protocol migration has been approved.

### Reusable arithmetic checks for a candidate

Use the [offline comparison](../platform/studio/settlement/cases.mjs) to screen a proposed settlement route before spending time on integration. It uses only synthetic labels and the eight examples above, including [two one-lamport boundaries](../platform/studio/meteora/boundary/README.md). Start from the transition checkout. The tool creates new files only.

```powershell
$tool='platform/studio/settlement/cases.mjs'
$folder=New-Item -ItemType Directory -Path ('platform/.local/cases-'+[guid]::NewGuid().ToString('N'))
$inputs=Join-Path $folder.FullName 'inputs.tsv'
$expected=Join-Path $folder.FullName 'expected.tsv'
node $tool inputs $inputs
node $tool expected $expected
node $tool check $expected
```

The last line is a positive control. A real comparison needs independently generated output in a **different** file. Use `node $tool check $candidate` with that file path. An exact reference match returns 0. Differences return 1 with their wallet-row count and the first differing case, synthetic wallet and column. Malformed or incomplete files return 2. Inspect the exit code after each command.

- Each case starts from zero. Use a 48-hour regular sale, a synthetic US$100/SOL opening rate, no fees or bonuses and a 400M sale reserve. Apply each deposit at opening, then each nonzero withdrawal one second before close. All wallets qualify on entry. A final eligibility of 0 means the qualifying Card transferred away before close. Use the labels as the ASCII tie-break order.
- Output the same 379 case and wallet rows in order. Use the exact tab-separated header from the reference, unsigned decimal integers, LF or CRLF and a final newline. Accepted amounts are net principal retained for the pool. Report the excess or full refund due after earlier withdrawals. Tokens use nine decimals and remain conditional on activation. A failed sale has zero accepted and zero tokens. Separately account for any retained dust. Changing a refund to hide dust invalidates the comparison.
- The reference is checked with the independent streaming verifier. The [tests](../platform/studio/settlement/cases.test.mjs) pin both files, reject a one-lamport redistribution despite equal totals, and substitute the two recorded native outcomes into the otherwise matching reference. All 80 substituted rows differ. This does not test the other six cases against a running native program.

The reference SHA-256 values for the LF files are `e57d69281bad90da08f1c77eda223427a6e61d635737c0e234031086f10aa55b` for inputs and `630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e` for expected results.

A match establishes only the supplied arithmetic. Require the deployed version, configuration, authority model, signed state changes, complete independent observations and failure recovery before relying on a candidate. Early founding close, tradability, vesting, permanent liquidity and actual payments remain separate tests.
