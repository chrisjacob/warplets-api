# 10X overnight handover · 13 December 2026 Sydney

- Branch `work/10x-monthly-meme-studio` at `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`, attached to the task. Use this checkout only.
- Base `origin/work/10x-prd-foundation` at `0ca1850fa78018b28e21b81b57499392bd0d543f`. Original at `C:\Users\ichri\Documents\Codex\10x` has 32 tracked modifications and many untracked QA files, artwork and local databases. Left intact. No active app-local Node host or connector found. Latest local QA instructions point to port 4182. No tunnel changes.
- Canonical `origin/docs/10x-meme-2026-12-10` at `7b76a36145f30e968559d2161c154c3665d8603a`. Read all six documents. Staged exact blobs only, verified with git diff against pin. D24–D37 govern conflicts.
- GitHub deploy.yml runs on main, deploy-web on main/dev with paths, Tabs on version tags, platform push checks only on old foundation, other jobs scoped or manual. Production runbook assigns Pages to Actions. No local push hook, branch deployment configuration or status check on documentation head found. Explicit branch-only pushes, no tags, PR, merge, deployment or service changes. Verify via `git ls-remote origin refs/heads/work/10x-monthly-meme-studio`.
- Account tool get_usage_limits reported weekly 0% used at 00:40 AEDT, secondary unavailable. Check at milestones, keep 5% completion and 2% stop reserves. No reset, purchases or paid calls. Finish before 08:45 AEDT.
- [Transition plan](10X_TRANSITION_PLAN.md) preceded implementation. [Verification log through 01:53](10X_OVERNIGHT_LOG.md) includes commands, results, limitations, corrections and checkpoint trail. Earlier checkpoints are historical. Run `git log -1 --oneline` and compare the remote before resuming.
- **Current cut** after 264e9779. Both rehearsal paths now bind signed synthetic price, admission cut, payout manifest, distinct signed VM activation and 30-day vesting records. The reward vault, draw recovery, signed buy limits and stake custody experiments are integrated locally. See subsequent checks below for latest implementation and next task. Weekly account reading 19% at 02:14.
- **Reference regression** completed. From platform, `node scripts/test-reference.mjs` passed 1,512 tests, no skips, 2,466 s (suite discovered around 01:32). `node contracts/generate.mjs --check` and `node earn/recovery-drill.mjs` exited 0. The synthetic outage drill held, restored private history, reproduced pending work and preserved public claims without private posts. Later studio additions run separately.
- **Delivered locally** — [studio and commands](../platform/studio/README.md), [access](../platform/studio/access/README.md), [operator](../platform/studio/operators/README.md), [fee lab](../platform/studio/launch/README.md). Reuses original artwork and authentication in an isolated build. Private fixtures, application models and VM observations cannot move funds. Superseded release paths remain separate. Network / Stonklets stay paused.
- **Decisions and blockers** — [protocol register](10X_PROTOCOL_EVIDENCE.md). Keep approved economics. Native Meteora cannot enforce them as tested. No distribution partner or provider agreement. No live acquisition. No funded devnet transaction. No production authority. Independent security and Australian regulatory review plus owner approval still required.

## Subsequent checks

### Private settlement review · 01:55

a408fed7 remote verified. [Regular close](10X_SETTLEMENT_OPTIONS.md) now checks every payout row against the closed operator state. An initial fixture extraction dropped test constants, restored before the successful run. `node --test platform/studio/{settlement,oracle,operators}/*.test.mjs platform/studio/sale.test.mjs` with expanded paths passed 42/42. Independent read-only cross-check matched 130 exhaustive small-domain cases, partial payments, replay and recovery. Explicitly attested empty sets need a separate fix. Next verify the integrated activation cut. No public financial route.

### Reviewed activation · 01:57

2b5e90ea verified remotely. `node --test platform/studio/activation/*.test.mjs platform/studio/vesting/*.test.mjs` passed 7/7 and [the offline example](10X_ACTIVATION_EVIDENCE.md) passed with the separately witnessed VM mint and digest. Exactly 100 pending balances, 400M vesting tokens from the activation second, and 970 SOL refundable. Recovery, cross-sale, early, lock, mint and duplicate cases blocked. Synthetic finality assumption only. Next address explicit empty inventories, founding review and Card reward evidence.

### Curated-only rehearsal · 01:58

e202eeab verified on origin. Private regular demonstrations now support genuinely empty prior inventories through explicit complete, empty evidence. An omitted or known asset still stops the cut. `node --test --test-reporter=spec --test-concurrency=1 platform/studio/access/*.test.mjs platform/studio/operators/*.test.mjs` passed 27/27 at this cut including a curated-only success, immutable empty registry, later mint, incomplete cuts, omitted assets and load. Next add a reconciled read-only reward vault and connect the founding operator.

### Reward vault · 02:02

901e87a1 remotely verified. [Local vault](../platform/studio/rewards/README.md) shows unpaid quantities and personal receipts separately. Prices default absent, stale marks disappear, full synthetic history enables the hypothetical high. No liquidation or real wallet valuation. Fixed a missing week in the transfer fixture and TS prop mismatch before final checks. Reward, server and example tests 34/34. `pnpm --dir platform/site build:studio` including strict TypeScript passed, `pnpm --dir platform/site test:studio` 3/3 at five widths. Inspected 390 and 1440 captures. Larger reference suite progressed to private preparation. Weekly usage 17%. Next integrate the founding notice and Card proof branches.

### Card proof to rewards · 02:03

6397490c verified remotely. [Card proof adapter](../platform/studio/cards/integration/README.md) requires the BLS-verified result before the shared journal posts a draw. Checks include in-flight transfer and inventory races, last quota after 999 trusted issues, delayed activation, paired upgrades, Earn eligibility and SQLite rollback. Optional `node platform/studio/check.mjs probes` passed 43/43. The historical round authenticates entropy only. Publication, ordering and payment are unverified. The adapter's pending handles remain volatile. A separate recovery experiment is underway. Next integrate the founding review.

### Founding sale · 02:04

e3dfa58b verified remotely. [Founding operator](../platform/studio/operators/founding.md) binds a prior notice reference, admission versions, grouped screening and recorded reviews. Holds cannot revoke protected funding. Exercise only. `node platform/studio/operators/founding-demo.mjs` produced successful early settlement, deadline failure and full recovery with 250 exact event retries. `node --test --test-concurrency=1 platform/studio/operators/*.test.mjs platform/studio/sale.test.mjs` passed 28/28 including 10,001 distinct curated wallets and a leap anniversary. Notice frozen by opening is a local assumption. Actual publication, safe early settlement, year-long custody and recovery remain unproved. Next bind the notice to the same independent price, manifest and activation checks.

### Founding integration · 02:05

78c34784 verified remotely. `node --test platform/studio/settlement/*.test.mjs platform/studio/activation/*.test.mjs` passed 22/22. Fresh private VM `activation/replay.py --founding --example` and both [review CLIs](10X_ACTIVATION_EVIDENCE.md) passed. The captures have separate mint, pool and proof pins. A regular receipt or missing notice cannot release the founding simulation. The model trusts synthetic publication. Production approval remains blocked. Weekly usage 18%. Next verify principal custody, replay safety and launch protection.

### Draw recovery · 02:07

17b88d09 remotely verified. [Recovery notes](../platform/studio/cards/recovery/README.md). Persist one canonical intent before the reveal, retain independent digests, simulate the sole permitted journal successor and reconcile interrupted commits. Proof, ownership and prefix conflicts fail closed. `node platform/studio/check.mjs probes` passed 50/50 including seven new cases. Other writer, late history, payment authority and fair publication remain outside this offline proof. Next checkpoint Stake and test execution-time purchase limits.

### Principal and reward custody · 02:08

18d9b474 verified remotely. [Stake rehearsal](10X_STAKE_EVIDENCE.md). `node --test platform/studio/stake-lab/scenario.test.mjs` 2/2. Repeated isolated `python -I -u platform/studio/stake-lab/replay.py`. Reconciled 18 signed local movements, 49,506,578.947368420 tokens paid, 493,421.052631579 burned and one atom retained. Four negative transactions, exact duplicate rejection and recovery without resend. In noncommitting simulations an authorized account owner could exceed a participant's principal and send a second signed payout. The model rejected both. No safe custody or independent exit proved. Next verify execution-time launch protections and actual slippage boundaries.

### Signed purchase controls · 02:10

4d591731 verified remotely. Ran the isolated VM `-I -u platform/studio/meteora/buy/replay.py` twice with [expanded final controls](../platform/studio/meteora/buy/README.md). One-atom minimum, competing purchase, expired blockhash and exact replay failed safely. The VM also filled two expired app reviews, two purchases above the approved fee cap and a newly signed repeat. No production execution allowed. The legacy reference run has passed the first large recovery scenario. Weekly usage 18%. Next fix a journal limit that can prevent large Earn reviews, plus independent price and identity checks.

### Earn consistency · 02:15

264e9779 verified remotely. Independent review reproduced a repeated short cast URL, contradictory same-block prices and regressing stake evidence. [New tests](../platform/studio/earn/README.md) now reject them. Earn tests 29/29, full local `node platform/studio/check.mjs` 215/215 including concurrent storage checks, `node platform/studio/check.mjs probes` 50/50. The broader 1,512 reference checks and recovery drill passed. No social posting or model calls. Next commit large-cohort verification and exercise founder review end to end.

### Large Earn cohorts · 02:16

7d3db897 verified on origin, no push workflow runs or status entries for that head. A 2,400-entry review exceeded the prior 1 MiB event limit. [Paged local storage](../platform/studio/rewards/README.md) keeps a single atomic review/settlement decision. Malformed oversized inputs still fail before a journal write. Corrected a duplicate synthetic order in the first volume fixture. Three page tests, default 4,200 and STUDIO_VOLUME=10000 runs of `node --test platform/studio/rewards/cohort-capacity.spec.mjs` passed with interruption, recovery, rejection of altered evidence and 100 winners each. Largest run 30,007 events. Full replay uses memory, production scale remains unverified. Next close the QA-to-report gap.

### Public launch experience · 02:21

69c0ad78 verified remotely. A browser regression first reproduced the 90-second player stopping on its first callback. Corrected time units, verified delayed tick catch-up and full deadline, early cancellation, zero net spends, no age before a valid quote, original and refreshed FDV and output, mobile summary and exact decimal wrapping. The first large-number check exposed a 59% CSS cap at 320 px. Removed it for stacked rows. `pnpm --dir platform/site build:studio` and `test:studio` passed 4/4 at the new cut. [Launch checks](../platform/studio/launch/README.md) 18/18. Usage 20%. Next exercise full founder review, factual correction and aggregate reporting.

### Founder QA and reporting · 02:26

6e601bcf verified remotely. [Evidence reader and correction](10X_EARN_EVIDENCE.md). `node platform/studio/earn/qa.mjs` reconciled four entries to two winners and 102 points after an exclusion, a complete rerun and a withdrawal. All responses, observations and approvals synthetic. No benchmark or network scoring. Earn and server checks 40/40. Strict studio build and four Chromium cases passed including the new public technical-correction example. Next improve launch disclosures, cost-aware private assessment admission and recovery measurements.

### Seven days of Earn load · 02:32

91f692f3 verified on origin. Repeated [cohort-capacity.spec.mjs](../platform/studio/rewards/README.md) at 4,200 entries and STUDIO_VOLUME=70000 with a 3,456 MiB Node heap limit. Both passed interruption, complete replay and tamper checks. The full week had 10,000 repeat wallets, 90,007 events and 100 winners, 159 seconds and peak 2,586,852 KiB RSS. Local in-memory synthetic data only. Keep this off request paths. Usage 21%. Next exercise withdrawals, pending activation and claim timing in the local launch preview.

### Interrupted private presale review · 02:33

ebdc7f99 verified on origin. [Resumable verifier](../platform/studio/settlement/resume/README.md) independently pins source, proposal, page sequence and trusted checkpoint. Reviewed changes to the shared arithmetic and repeated both sets of settlement tests, 25/25. The 100,000-wallet synthetic run retained original digests through 782 pages, largest checkpoint 1,324 bytes. Requires a trusted tip across processes. This makes no claim about contract feasibility. Next connect the same sale model to the local UI.

### Private review limits · 02:34

070297f8 verified remotely. [Offline dispatch](../platform/studio/earn/dispatch/README.md) defaults to zero allowance and keeps uncertain outcomes pending. Reviewed the module and repeated `node --test platform/studio/earn/*.test.mjs platform/studio/earn/dispatch/*.test.mjs`, 40/40. A test initially tried to advance before reconciliation. Corrected the test. All costs and ceilings are illustrative, no provider or production queue. Next integrate the presale disclosure UI and check consent and lookup boundaries.

### Auth, consent and holder scope · 02:39

b1e28485 remotely verified. A reissued confirmation could disable the earlier unsubscribe. Revocation now covers all pending reissues for the alias. [Local operator guide](../platform/studio/README.md) separates the regular ranking from founding access. Indexed expired-auth cleanup runs only on local auth reads and writes. Server and consent tests 15/15. Two browser cases initially matched both a heading and new disclosure. Narrowed the selector and repeated the session suite 2/2, including first-ranked wallet without founding access. No live signup, outreach or scheduled work. Next commit the reviewed presale preview.

### Interactive close and launch · 02:39

af260d1b remotely verified. [Presale disclosure](../platform/studio/launch/README.md) now runs the operator state machine in the browser. Tested a one-lamport threshold change at forty wallets, pending and failed activation, concentration, refunds, original vesting clock and exact accepted SOL feeding the opening quote. Inspected 390 and 1,440 px captures. `node platform/studio/check.mjs` 242/242. Strict `build:studio` passed and `test:studio` repeated 4/4 at five widths. Usage 21%. Next make individual Earn calculations auditable without releasing private content, and exercise registered history inputs.

### Registered holdings and backfill · 02:45

4e7a2b7b verified remotely. [History reconstruction](../platform/studio/access/history/README.md) covers claimed stake, vesting exclusion, partial sales, late registration and replay into a reviewed regular snapshot. A one-atom sale and recovery in the same second breaks eligibility. A stake move inside a transaction preserves it. Independent pins cannot establish provider coverage. No indexer running. Reviewed this and the separate similarity work. `node --test platform/studio/access/history/*.test.mjs platform/studio/access/*.test.mjs platform/studio/earn/integrity/*.test.mjs` 29/29. Next checkpoint Earn and exercise one synthetic mint from commitments to claims.

### Reviewed Earn arithmetic · 02:45

fa2f9115 verified on origin. [Ranked examples](../platform/studio/earn/README.md) show only numeric winners, final policy and per-token awards. Aggregate draft rejects this extra detail. Earn, dispatch, example, server and reward tests 82/82. Strict studio build, Chromium 4/4, inspected 390 px. Repeated the 70,000-post drill with breakdown validation and restoration of every displayed award, 176 seconds and peak 2,413,160 KiB. Usage 23%. Next commit private review and connect the VM rehearsals on one mint.

### Pre-scoring evidence · 02:46

46745562 remotely verified. [Integrity exercise](../platform/studio/earn/integrity/README.md) requires explicit review of flagged items. Six cases passed with the 29 access and screening checks, including 512 shared templates with zero pair enumerations. Bounded synthetic evidence only. It does not automatically exclude a wallet. Next use a single isolated mint and synthetic escrow signer to measure whether approved payout amounts, initial liquidity and signed claims can reconcile on one VM. The signer remains a custody counterexample, never a production design.

### Existing-mint vesting · 02:48

061b214a remotely verified. [Shared distribution runner](../platform/studio/vesting/README.md) validates each payload, expected supply and exact tree before funding. Replayed the 41-wallet CLI before and after refactoring at depths 6 and 14. Rechecked depth 14 again, 45 signed local payments and zero remaining. Clearance, activation and vesting tests 11/11. Standalone compatibility run at 100 beneficiaries preserved the other 400M tokens. Next test pinned DAMM and Rewards images together, including last-instruction rollback. No live authority or funding.

### Integrated presale VM · 02:52

f228e21b verified on origin. [Single-mint cycle](10X_ACTIVATION_EVIDENCE.md#single-mint-payment-lock-and-release) joins actual local wallet transfers, operator review, atomic 1,133-byte treasury transfer, wrapping, pool and lock. Failed last instruction returned all 1,090 simulated SOL to 100 recipients. Regular and founding successes each returned 970 SOL, reconciled 102 signed vesting claims and all 1B tokens including reserved balances. Independent review found a day-30 cutoff in the bridge. Fixed it, proved day 365, bound the original escrow packet and strengthened rollback. Corrected a Python indentation regression before rerunning `-I -u platform/studio/activation/replay.py` and `cycle.py` successfully. Probes 52/52. Local only. Ordinary signer retains arbitrary custody. Next test versioned settlement and actual lookup-table availability in the isolated VM.

### Versioned transactions · 02:55

f51bb30f verified on origin. [V0 exercise](10X_METEORA_REPLAY.md#versioned-withdrawal-initialization-and-lock) repeated the native 40-wallet path twice. Missing, newly extended and altered-pin checks refused lookup. One-lamport shortfall rolled back. At equal budget settings 1,257 legacy bytes became 642 with a signed 21-address frozen table in memory. Vesting still paid before trading. Usage 24%. Next investigate whether funding the vesting distribution can fit in the same VM transaction, and how timing can still diverge.

### All five reserves · 02:59

35d9cbd6 remotely verified with no push workflow or status entries. [Four-signature VM transaction](10X_ACTIVATION_EVIDENCE.md#can-the-transaction-allocate-the-whole-supply) allocated every reserve and locked liquidity in 1,046 bytes. Last-instruction shortfall rolled it all back. Delaying DAMM by 60 seconds still allowed early claims. Repeated `meteora/versioned/reserves.py` with matching and mismatched clocks, `activation/cycle.py` all three branches and `vesting/replay.py` 45 claims. No external transfers, funded devnet deployment or production guarantees. Next correct Card receipt order in same-slot transfer cases, seller history and integrate interactive Stake.

### Card draw preflight · 03:02

440951f4 verified remotely. A low-weight invalid trait could strand a request after commitment. The journal now rejects the entire catalog first, along with reused event IDs, invalid options and impossible reveal dates. The Card, verified draw, journal, recovery, book and history suites passed 44/44 including a corrected retry. Keep any pre-existing malformed commitments on hold. Weekly usage 25% at 03:01. Next check same-slot claims and Vault disclosures.

### Ordered claims · 03:04

752befed verified remotely. Signed offline `claims/replay.py` reconciled the partial payment and transfer in one slot, then two claims in another. Both adapters check wallet balances, order and timestamp consistency. `node --no-addons --test platform/studio/claims/funded.test.mjs platform/studio/claims/batch/batch.probe.mjs platform/studio/rewards/*.test.mjs` passed 41/41 after reopening the intentionally invalidated journal on a rejected write. One instruction group per signature, trusted observations only. Weekly usage 26%. Next correct per-token Card history, integrate Stake practice and review the regular registration cut.

### Card archive and Earn context · 03:06

6a643ee9 verified remotely. Captured prior claims by asset and token instead of inferring them from version changes. The example shows the original 2X and next 1X submission after the sale. `node --test platform/studio/history.test.mjs platform/studio/example.test.mjs` passed 6/6. `pnpm --dir platform/site build:studio` and `test:studio` passed 4/4, including the currency switch at five widths. Next run the new Stake session through the same checks.

### Stake practice · 03:08

fe2f5997 verified remotely. [Interactive Stake](http://127.0.0.1:4198/stake#stake-practice) covers founder and empty pools, exact nine-decimal entry, partial and full exit, vested principal and separate reward claims. Two synthetic participants only. Session, book and economics passed 35/35 including 360 mixed steps checked against RewardBook. Strict studio build and browser 4/4 passed including one-atom actions at five widths. Reviewed 390 and 1440 screenshots. Next document the vesting clock veto and its remaining on-chain gap.

### Activation timestamp · 03:08

22c62ef4 verified remotely. [Clock review](../platform/studio/activation/VESTING_CLOCK.md) includes commands and results. Activation tests 7/7. Signed local VM passed both 102-claim lifecycles and the full refund branch. Versioned VM stopped one-second and sixty-second discrepancies before signing, then reproduced the early payout in its negative control. A client cannot enforce public activation. Weekly usage 26%. Next cross-check encoded beneficiaries and funding amounts in the private tree, then consolidate this log.

### Vesting payload integrity · 03:10

c4247831 verified remotely. Tree construction now checks payload bytes against the exact sorted wallet, amount and interval. The private rehearsal also rejects incomplete or substituted forecasts before activation. Allocation, tree and rehearsal tests 7/7, including isolated single-byte changes. Reran `activation/cycle.py` offline. Full failed-lock recovery and both signed 400M distributions passed. Next update launch latency and retry guidance, then register the signed batch evidence.

### Signed bulk Card payouts · 03:11

482e9888 verified remotely. [VM replay](../platform/studio/claims/batch/vm/README.md) passed in three-Card and 1,000-Card modes. Full rerun matched all 689,114,278,089 base units in 2,001 claims across 101 wallets. Wrong proof, prior owner, overclaim, replay and exhausted root rejected. At depth ten the legacy packet fits only with prior recipient account setup. Account creation exceeded the limit by two bytes. Maximum observed on rerun 497,717 CU. No throughput or mainnet conclusions. Weekly usage 27%. Check a shared lookup table, launch safeguards and the 39-holder case next.

### Manual launch safeguards · 03:12

2db5e455 verified remotely. Local quote lifetime no longer substitutes for post-wallet evidence. UI distinguishes pre-send expiry from unresolved submission, shows the fee ceiling, large rounding and net price impact. Updated the old recovery fixture to use a fresh read. `node --test platform/studio/launch/*.test.mjs platform/studio/launch-qa/*.test.mjs` passed 24/24 including 9,100 attempts. Strict build and five-width browser suite passed 4/4. Real submission remains disabled. Next checkpoint the ownership replay and condense progress.

### Holder and Card eligibility · 03:12

7630db17 verified remotely. [Regular replay](../platform/studio/operators/replay/README.md) derives five complete inventory cuts from accepted book events. Reconciles 39 holder histories. The 40th qualifies only via a reactivated Card. Resale requires 40 SOL refunded. Reacquisition restores 40 qualifiers pending pool evidence under the existing local assumption. Demo and 47/47 tests across access history, operator replay, regular, book and Cards passed. Synthetic, 10K observation limit, deadline evidence and external trust remain constraints. Next run integrated verification and write gate report.
