# 10X transition verification log · Sydney AEDT, 13 December 2026

Read the [current handover](10X_OVERNIGHT_PROGRESS.md) first. This chronological evidence records earlier checkpoints and superseded findings.

## Protection · 00:44

Plan a075b845 pushed and verified. Git's interactive helper selector stalled once, retried with the configured manager noninteractively. No workflow runs or status checks on the first branch push. Nine billing-pause files match 83e6248c exactly (including lockfile and dependency fixes). First Vitest launch from another checkout could not resolve Vite. Installed local frozen offline root/app dependencies without scripts then `pnpm --dir app exec vitest run functions/_lib/stonkletRefreshPause.test.ts` passed 5/5. Site frozen install succeeded. No live D1 calls. Next up are integer settlement and emission vectors, with independent Card, access and SDK checks underway.

## Settlement math · 00:46

Billing checkpoint bd13e627 verified on origin. `node --test platform/studio/economics.test.mjs` 16/16 passed, including 600 exhaustive integer searches and 180 randomized pro-rata cases. node --check passed both modules. Weekly account usage 1%. Local reference only. economics.mjs assumes nine SPL decimals for previews, UTC anniversary clamped to month end, linear elapsed seconds, cumulative floor at each cut. presale.mjs rounds SOL minima up, maxima down, searches whole lamport per-wallet caps before distributing remaining capacity, allocates largest remainders by ASCII wallet ID. External adapters must aggregate finalized deposits and validate wallets, quote and current eligibility. No on-chain enforcement. Investigating sale replay, unlocks and reward claims next. Native vault limits, DAMM scheduler rounding and verified program identity remain blockers.

## Sale and Card replay · 00:48

Math d8635826 verified remotely. Added sale.mjs (synthetic eligibility lookups, withdrawals, peak vs current, deadline, no release until observed lock or full recovery, idempotent claims) and cards/ (launch-only index, lifetime mints, no replacement, paired mutations, ownership/version checks). Founding one-year example is policy simulation only. Excess refunds conservatively wait for launch or confirmed recovery. `pnpm --dir platform/beacon install --frozen-lockfile --ignore-scripts` then `node --test platform/studio/economics.test.mjs platform/studio/sale.test.mjs platform/studio/cards/cards.test.mjs platform/studio/cards/verified-draw.spec.mjs` passed 34/34 including public Quicknet fixture signatures. No irreversible order, payment or production randomness guarantees. `node platform/studio/cards/occupancy.mjs` nine synthetic scenarios. 100 returning wallets minting all inventory over ten launches gave 2,013 active without upgrades or 2,497 after 3,825 disjoint pairs. No occupancy prediction. Next integrate private access, then web and accounting. Devnet program reads only.

## Access · 00:49

Sale and Card checkpoint 784108ce pushed. `node --test platform/studio/access/*.test.mjs` 12/12 passed including over-10K, CLI preview digest, tamper replay, dedup, risk holds, prior Card use/transfer, seeded SQLite concurrency and stale history. See [operator guide](../platform/studio/access/README.md). Command evidence, wallet activity and funding observations are private fixtures, not independently authenticated. Use the dedicated ignored SQLite file. No revocation of funded participants. Anti-Sybil and on-chain continuing eligibility unproved. Account 2% used. Next mount exact lookups, origin-bound session and new studio build only.

## Protocol gate · 00:51

Access 53d8cbc1 pushed. [Meteora evidence](10X_METEORA_EVIDENCE.md) has commands, IDLs, hashes and limitations. Isolated SDK probes passed 11/11 including policy counterexamples. Finalized devnet reads, no signatures. Both deployed binaries differ from SDK fixtures so devnet:inspect correctly failed. Dev audit fails unpatched bigint-buffer high via isolated SDK, scripts disabled and --no-addons. No production SDK dependencies. Native pro-rata lacks the required wallet cap, early close, participant minimum, one-year window, continuous eligibility or launch-conditioned custody. DAMM one-second schedule ends at 1.000008%. Do not substitute alternate economics. Independent math review passed 1,200 seeded cases, identified reentrancy and extreme opening quote checks to harden. Account 3% used.

## API and review fixes · 00:52

Meteora 4f252183 verified remotely. Fixed nested eligibility callback mutation, rejected >24h references and over-u64 ceilings, kept recovery evidence. A validated price feed is still required. server.mjs uses the existing loopback handler and auth, a separate ephemeral identity DB/cookie, read-only whitelist access and allowlisted static assets. `node --test platform/studio/economics.test.mjs platform/studio/sale.test.mjs platform/studio/server.test.mjs` 26/26 passed (including generated Ed25519 message proofs, no transaction). No private labels returned. SQLite experimental warning under Node 22. Next build the isolated site entry, then integrate balances and launch simulations.

## Launch rehearsal · 00:57

API checkpoint 8fc6865a pushed. [Quote and stress evidence](../platform/studio/launch/README.md) covers 9,100 simulated purchases, 540 fills, expiry, slippage, RPC delays, unknown outcomes and reconciliation. `node --test platform/studio/launch/quote.test.mjs platform/studio/launch/attempts.test.mjs platform/transactions/recovery-reads.test.mjs` 15/15 passed. No live latency, RPC guarantee, send path or fee-ceiling enforcement. Added typed client access to presale math. X API compensation policy and Australian paid-partnership exclusions require a hold on X rewards. No paid integration or outreach. Studio web verification next.

## Studio preview · 00:59

Launch rehearsal 3e61e264 pushed. See [runbook](../platform/studio/README.md). Studio build, strict TS and `pnpm --dir platform/site test:studio` passed. Real headless Chrome across six pages at five widths including ephemeral message-only login, reload, sign-out, blank/invalid eligibility, presale, high-fee consent, minimum output and Card explorer. Screens in ignored platform/.local/screens. Legacy `pnpm --dir platform/site build` and `pnpm --dir platform/site test` passed 41/41 with Zod annotation warnings. Copied only the two matching WebPs from the original dirty app-local checkout. No live tokens, submission, wallet balances or claims. Account 5% used. Next checkpoint the local Core program rehearsal, then integrate cumulative rewards.

## Core local program rehearsal · 00:59

UI checkpoint 0c11b68b pushed. [Core register](10X_CORE_EVIDENCE.md) records exact versions, hashes and reproduction. `pnpm --dir platform/studio/cards/probes test` passed 3/3. Independent repeat of `.local/lab/Scripts/python.exe -I replay.py` from probes passed with pinned program images. 1,000 synthetic mints from 100 signers, 1,001st rejected, unchanged ten lifetime limit across groups and transfer, direct payment and two metadata writes rolled back together on error. Metered costs, live marketplace, immutable authority, fair ordering and production claims unverified. No devnet signatures. Next work on Card and Stake reserve replay and Earn integration.

## Card and Stake accounting · 01:03

Core checkpoint 87732c1f verified remotely. `node --test platform/studio/rewards/book.test.mjs` 8/8 passed, including 500 deterministic weight changes compared to exact rational accrual, transfers and retirement, failed index changes, first 12h, founder, partial/full unstake, empty pools, credit replay and reactivation. RewardBook uses checked fixture observations and Q128 accounting per reserve, recording idle amounts owed for burn separately from rounding. It does not authenticate external liquid balances or sign payouts. Latest account 6% used. Next persist and recover events atomically in fresh local SQLite and connect synthetic read models.

## Recovery and credit bounds · 01:05

Rewards ec1d6e8c pushed. [Private journal](../platform/studio/rewards/README.md) implements ordered atomic SQLite batches, immutable receipt hashes, stale-read checks and independent-head recovery. Review found and fixed credits ahead of vesting or emissions and inconsistent closed Card weights. `node --test platform/studio/rewards/*.test.mjs` 14/14 passed including interruption, lost acknowledgement, competing projections and truncation. Independent 12,000-update synthetic stress comparison found no conservation break. Still require trusted finalized payment evidence and protected external checkpoints. Next checkpoint signed synthetic burn evidence and Earn cohorts.

## SPL burn rehearsal · 01:05

Recovery checkpoint 6031587b pushed. [Burn evidence](10X_BURN_EVIDENCE.md). `node --test platform/studio/burn/verify.test.mjs` 5/5, `node --no-addons --test platform/studio/burn/sdk.probe.mjs` 3/3 and isolated Python LiteSVM burn/replay.py passed. Checked 1B synthetic mint, revoked authorities, three matching supply reductions, insufficient, wrong-signer and replay cases. IDs and signatures are disposable simulation evidence only. Real CPI/PDA or multisig custody, finality and durable on-chain receipt uniqueness remain unproved. Next verify Earn cohort evidence.

## Earn · 01:06

Burn evidence 38f6db20 verified remotely. [Earn evidence](10X_EARN_EVIDENCE.md). Local global daily dedup, X/Farcaster fixture identity, raw rubric and image/text requests, deterministic rejection, frozen influence, top 100, factual QA, burn residue, claims and replay. Offline price parsing and cached-price quality checks. `node --test --test-reporter=spec platform/studio/earn/*.test.mjs platform/studio/access/*.test.mjs platform/earn/supported-post.test.mjs platform/ai-review/review.test.mjs` 46/46 passed after correcting matching ID in negative author fixture. `node platform/studio/earn/demo.mjs` two winners and two budgets at 480/10,000 points. No model evaluation, social or signed oracle integration. Hold X real rewards on policy grounds, all others pending authorization and evidence. Account usage 7%. Next cross-component scenario and local review flows.

## Pinned Meteora program execution · 01:07

Earn 75902e0e pushed. [LiteSVM replay](10X_METEORA_REPLAY.md) repeated with the Core lab Python and `-I platform/studio/meteora/replay/replay.py`. Five local scenarios passed their assertions. Native accepted 400 SOL vs approved 120, one participant could take 400M, vesting began before public activation. Full 91-second sample, permanent lock, fee claiming, dilution and 1,205-byte atomic withdrawal + pool + lock and failure rollback tested locally. Composition does not enforce custody. Public devnet binary reads only. Next build a synthetic cross-component review from opening through reward claims and reconciliation.

## Integration · 01:09

Meteora replay b1131d80 pushed. `node platform/studio/example.mjs` carries one deterministic history from fixture Pyth reference and reviewed access through capped settlement, activation, claimed deposits, Card upgrade, transfer, Earn and exit. Whole recovery and three empty-interval burn obligations reconciled. `node --test platform/studio/example.test.mjs platform/studio/server.test.mjs platform/studio/announcements/*.test.mjs` 11/11 passed. `node platform/studio/announcements/demo.mjs` confirmed and unsubscribed a reserved example address with suppression retained. No message sent, no personal data, no live program or production claims. Adding scenario readouts to the preview next.

## Walkthroughs · 01:14

Integration a90b52e3 verified on origin. [Local runbook](../platform/studio/README.md) links the public examples and opt-in. `pnpm --dir platform/site build:studio` and `test:studio` passed with all three examples, five viewport widths and consent gating. Broader regression via `pnpm --dir app exec vitest run functions/_lib/stonkletRefreshPause.test.ts functions/_lib/network/cache.test.ts functions/_lib/network/source.test.ts` passed 7/7. `node --test platform/server/api.test.mjs platform/server/auth.test.mjs platform/server/start.test.mjs platform/security/canonical.test.mjs platform/compatibility/compatibility.test.mjs platform/transactions/recovery-reads.test.mjs` passed 29/29. Weekly usage 8%. Next checkpoint independent settlement verification and current-owner proof.

## Independent settlement review · 01:14

Walkthroughs b3b6c272 verified remotely. [Options and reproduction](10X_SETTLEMENT_OPTIONS.md) covers native, fixed allocation, audited extension and $100 fallback. `node --test platform/studio/settlement/review.test.mjs` passed 12/12 including 550 generated cases, exhaustive small raises, altered balanced results, digest mismatch and 12,000 wallets. The verifier requires independently authenticated input and cannot enforce on-chain custody. No fallback selected. Next current-owner claims.

## Current-owner claim proof · 01:15

Independent verifier 4298db66 verified on origin. [Claim evidence](10X_CLAIM_EVIDENCE.md) records the SDK and pinned Rewards/Core program results. `node --test platform/studio/claims/funded.test.mjs` 4/4 and a repeat with the isolated Python `-I -u platform/studio/claims/replay.py` passed. Seller's partial claim, buyer claiming two funded cuts in reverse order, old owner rejection and full rollback tested locally. Increment each fixed root by earned minus previously funded. One real leaf, ten siblings, 1,192 bytes. Simulator rent alone across ten cuts and 1,000 first claims per cut would tie up 10.1616 SOL. Neither cost, cross-collection scale, lifetime public proof availability nor custody is approved. No live signatures. Next check the isolated devnet boundary, wallet races and launch quote rounding.

## Wallet safety · 01:17

Claims 7520976e pushed. Signed login and revocation now handle stale tabs, user cancellation, expiry and rank lookup races. Cookie isolation and the original auth handler remain intact. `pnpm --dir platform/site build:studio` passed. `node --test platform/studio/server.test.mjs platform/server/auth.test.mjs` 14/14 and `pnpm --dir platform/site test:studio` 3/3 passed with two Chromium sessions. Without BroadcastChannel or Web Locks the UI relies on focus, expiry and server checks. Account 9% used. Next record the actual public devnet result and follow up on cross-week Earn QA findings.

## Devnet attempt · 01:18

Wallet 0821a752 verified on origin. [Probe and evidence](10X_BURN_EVIDENCE.md) includes the initial unexpected empty-payer error and fail-closed adjustment. `node --no-addons platform/studio/burn/devnet.probe.mjs --offline` passed, `node --test platform/studio/burn/verify.test.mjs` 5/5. With the explicit manual flag on verified Devnet the signed empty-payer simulation was rejected at slot 532289919, then the single requestAirdrop returned HTTP 410. No funded simulation, landed transaction or signature. Do not retry automatically. At [Devnet rent](10X_CLAIM_EVIDENCE.md) 10,000 claim accounts would require 3.7595 test SOL. Different schedule from local, neither is a mainnet quote. Next fix QA binding and multi-week recovery.

## Earn follow-up · 01:19

Devnet 722249cb verified remotely. [QA findings and rerun](10X_EARN_EVIDENCE.md) 32/32. Fixed same-approval tie swaps at the 100th position, pre-submission settlement slots, more than a supply staked, stale ownership in the synthetic entry and an unopenable second week. New v2 private fixture checkpoints require fresh review. Claim receipts bind wallet, token and time. Atomic cross-ledger recording and authenticated external snapshots still required. Next launch fee disclosure and sustained browser protection tests.

## Continuous launch review · 01:20

Earn bf5e936c pushed. [Scenario results](../platform/studio/launch-qa/README.md). `node --test platform/studio/launch/*.test.mjs platform/studio/launch-qa/*.test.mjs platform/transactions/recovery-reads.test.mjs` 21/21 passed, both schedules at 91 points, exact minimum boundary, congestion and 16 competing swap preparations. `pnpm --dir platform/site build:studio` and `test:studio` 3/3 passed. Fixed a two-lamport example reporting just 1% when rounding charges 50%. The preview now flags the breach and shows the nominal and effective rates separately. Execution remains disabled. Weekly usage 10%. Next unify local Earn and claimed-token journaling without changing existing private checkpoints.

## Shared reward history · 01:24

Launch protection 27cdded0 pushed. [Combined journal](../platform/studio/rewards/README.md) adds an isolated mode with the same SQLite persistence and rollback checks. It derives active Level from an ownership index, admits actual launches only, reconciles stake evidence and posts each settled Earn credit together with its debit. Updated the two-week scenario. Rejected out-of-range emission ends before mutating a ledger. `node --test platform/studio/rewards/*.test.mjs platform/studio/earn/*.test.mjs platform/studio/economics.test.mjs platform/studio/cards/cards.test.mjs platform/studio/example.test.mjs platform/studio/server.test.mjs platform/studio/claims/funded.test.mjs` 84/84 including forced SQL failure after both postings, a file reopen, lost reply, forged proof, tamper and re-keyed duplicate. No claim of external transfer atomicity. Next regular presale operation and batch proof review.

## Regular launch rehearsal · 01:24

Shared journal 4b715a32 verified on origin. [Private instructions](../platform/studio/operators/README.md). `node platform/studio/operators/demo.mjs` replays 273 synthetic events across three outcomes. `node --test --test-reporter=spec platform/studio/operators/*.test.mjs platform/studio/access/*.test.mjs platform/studio/sale.test.mjs platform/studio/economics.test.mjs` 44/44 passed. First funding persists as a separate spent entitlement. A transferred qualifying Card cannot fund another admission. For that route alone, require continued ownership at increases and close. Allow static alternatives and withdrawals, refund on loss. Reacquiring the original qualifies, other replacement Cards remain a policy question. No protocol enforcement. Next checkpoint batch proofs and scheduler evidence.

## Full collection proofs · 01:24

Operators a09e2a73 verified on origin. [Batch evidence](../platform/studio/claims/batch/README.md). `node --no-addons --test platform/studio/claims/batch/batch.probe.mjs` passed 6/6. Two 1,000-leaf distributions and 2,001 synthetic payouts reconciled to 689,114,278,089 token atoms including old and new owner payments. Fresh distribution counters remain distinct even for identical roots. JS projection with a fixed trusted roster only. Signature testing is limited to the separate single-Card VM experiment. Next fee decisions.

## Fee decision evidence · 01:25

Batch 1f4ec16f verified on origin. [Fee comparison](../platform/studio/meteora/schedule/README.md). `node --no-addons --test platform/studio/meteora/schedule/schedules.probe.mjs` passed 3/3. Repeated `-I platform/studio/meteora/schedule/compare.py` using the isolated Python and pinned VM. 31 configurations and 1,752 local swaps with both directions, locked claims, compounding and dilution. The most frequent exact endpoint solution has ten nine-second intervals and still charges 9.9% at second 89. The closest tested one-second schedule ending at exactly 1% starts at 89.999992%. No change selected. No real trades. Account 10% used. Next make multi-collection reward history and Card choices inspectable in a local scenario.

## Independent journal review · 01:25

Fee evidence 95b90f52 verified on origin. A counterexample allowed a generic credit to consume units that had merely emitted. Split its ceiling from actual sale and Earn receipts. Earn-only events now advance the minimum query time for balance, audit and evaluator jobs. `node --test --test-reporter=spec platform/studio/rewards/*.test.mjs platform/studio/example.test.mjs platform/studio/claims/funded.test.mjs` passed 28/28. Earlier inadmissible synthetic inputs must be rebuilt. Independent presale review also found ambiguous release fields, misleading pending refund state and Card snapshot consistency gaps. Fix those before continuing the catalogue.

## Sale review · 01:27

Journal fix 2d98d65a verified remotely. Rejected contradictory pool and recovery fields, illegal activation horizon, stranded opening snapshot and retroactive gaps in complete Card observations. Balances now use an allocation index and expose pending excess separately. `node --test --test-reporter=spec platform/studio/operators/*.test.mjs platform/studio/sale.test.mjs platform/studio/access/*.test.mjs platform/studio/example.test.mjs` passed 31/31. General admission is distinct from eligibility at the next commitment or close. Account 11% used. Moving to the synthetic collection and token archive.

## Archive read model · 01:28

Sale review 0059172a verified remotely. [Archive fixture](../platform/studio/history.mjs). `node --test --test-reporter=spec platform/studio/history.test.mjs platform/studio/server.test.mjs` 10/10 passed for eleven launch successes, one refund, age and mint timing, ownership and per-token reserve reconciliation. Precomputed at startup. Six selected examples per synthetic collection plus a very late mint, no approved artwork, market inventory or live activity. Next let the browser inspect the underlying balances and archive.

## Browse history · 01:30

Archive ef7563db verified remotely. [Preview links](../platform/studio/README.md) connect the collection browser to the matching token reserve. Typographic samples only. `pnpm --dir platform/site build:studio` and `node --test platform/site/tests/studio.browser.mjs` passed for 320–1440px, including deep links, the transferred Card's partial balance, multi-token switch, paired material, late mint and failed month. Checked screenshots and added narrow screen shortcuts. Next market state handling, launch decision display and integrated verification.

## Secondary data · 01:31

Browse UI 276f88f4 pushed. [Provider evidence](10X_MARKET_EVIDENCE.md) covers Solana Core indexing, program identity, optional Launchpad, conditionally supported collection paths and royalties. `node --test --test-reporter=spec platform/studio/market/*.test.mjs` 7/7 passed. `pnpm --dir platform/site build:studio` and `node --test platform/site/tests/studio.browser.mjs` passed with fresh, stale and absent market evidence. No fixture link, listing, royalties, partnership or live provider access. Market samples are separate from the launch history. Next broad legacy integration checks, protection and protocol register.

## Interactive protection · 01:36

Marketplace ec074b4e verified on origin. Local monotonic playback, fee comparison, expiry, input and stale-output controls in [launch](../platform/studio/launch/README.md). Protected examples use the same guards as stress checks. `node --no-addons --test platform/studio/meteora/schedule/schedules.probe.mjs platform/studio/launch/*.test.mjs platform/studio/launch-qa/*.test.mjs` 22/22 passed, including cross-check of every SDK sample for three candidates. Studio strict build and responsive browser suite passed. Broad reference suite in progress. Account usage 13%. Next verify opening precision and signed evidence.

## Opening-price integrity · 01:40

Launch rehearsal 8d085c95 verified on origin. [Oracle evidence](10X_ORACLE_EVIDENCE.md) and [v2 precision](10X_SETTLEMENT_OPTIONS.md). An official Ed25519 vector and synthetic pinned registry verify envelope signatures. SOL/USD profile 6 at exponent -8. At $100.00000050 using rounded microdollars would shift the maximum raise by −2,000 lamports. The local sale and independent versioned manifest retain the exact numerator and scale, rounding only the final lamport thresholds. Existing v1 microdollar fixtures remain isolated. `node --test --test-reporter=spec platform/studio/economics.test.mjs platform/studio/sale.test.mjs platform/studio/settlement/*.test.mjs platform/studio/example.test.mjs platform/studio/operators/*.test.mjs platform/studio/oracle/*.test.mjs platform/studio/earn/prices.test.mjs` passed 62/62. Optional `node --no-addons --test platform/studio/oracle/addresses.probe.mjs` 1/1. Site strict build passed. Live registry, data rights, sampling time, cost and settlement enforcement remain blocked. Next signed Farcaster evidence.

## Signed social fixture · 01:40

Precision checkpoint af94e618 verified remotely. [Farcaster evidence](10X_FARCASTER_EVIDENCE.md). `pnpm --dir platform/studio/farcaster test` 5/5 passed. Generated session, custody and cast signers are distinct, short-lived and private. Session-bound SIWF, signed protobuf, FID and content checks feed an offline admission. The signer and custody registry, publication and incentives are unverified and the live path stays closed. No paid API, social session, posts or requests. Weekly account use 14%. Next consolidate evidence, broaden local QA and pursue custody integration without economic changes.

## Access revalidation · 01:44

Farcaster ef690743 verified remotely. Follow-up GitHub checks returned no push runs or status entries. Public eligibility and private sale now share one indexed query for current routes, retaining the spent Card receipt and protected place separately. [Screening](../platform/studio/access/README.md) supports private evidence-based group review without granting routes. Common funding alone cannot justify holds. First combined test run during the change reported two old transfer assertions. Integrated the new private admission result and updated the expected public outcome. Full rerun including 10K+ load passed. No production ingestion. Next consolidate local QA and sign-off boundaries.

## Evidence index · 01:44

Access 02c1498d verified on origin. [Protocol evidence register](10X_PROTOCOL_EVIDENCE.md) and [runbook](../platform/studio/README.md) local links checked. `node platform/studio/check.mjs` 182/182 at this cut including two incoming vesting cases. `node platform/studio/check.mjs probes` 35/35 with the isolated SDK lockfiles and frozen beacon. This runner never invokes capture, faucet or VM setup. The separate platform reference suite is still processing large synthetic legacy fixtures. Next link signed opening evidence to an independently reviewed closed sale and vesting allocation.

## Linear vesting · 01:47

Evidence d9f8fc23 verified on origin. [Direct-wallet proof](10X_VESTING_EVIDENCE.md). `node --test platform/studio/vesting/*.test.mjs` 2/2. Repeated `-I -u platform/studio/vesting/replay.py` with and without `--depth-14` using the existing VM. Each reconciled 45 signed claims for 41 synthetic wallets to exactly 400M tokens. Zero released at activation, no cliff, day 365 claims, invalid leaves and rollback. Local packets 741/997 bytes, peak 546,253 compute in these runs. Rewards trusts supplied timestamps. No live distribution or proof of launch consent. Weekly usage 15%. Next bind the private sale review to the exact program observations.

## Activation and custody evidence · 01:53

3aa77fda verified remotely. Ran `node --test platform/studio/activation/evidence.test.mjs` (3 passed) and the isolated solders Python `-I -u platform/studio/activation/replay.py`. Verified actual signed packets, program and poststates, creation, full lock, unchanged early rejection, successful opening buy and eight negative controls. [Reproduction](10X_ACTIVATION_EVIDENCE.md). No submission, network finality or proof of presale custody. The ten-step fee configuration is one candidate only. The ignored one-off synthetic example is private to this worktree. Next bind independent settlement review to a closed sale, then check the activation and vesting handoff. Broader legacy tests still running. Account at 15% weekly.

## From the first activation through the integrated regular sale

## Private settlement review · 01:55

a408fed7 remote verified. [Regular close](10X_SETTLEMENT_OPTIONS.md) now checks every payout row against the closed operator state. An initial fixture extraction dropped test constants, restored before the successful run. `node --test platform/studio/{settlement,oracle,operators}/*.test.mjs platform/studio/sale.test.mjs` with expanded paths passed 42/42. Independent read-only cross-check matched 130 exhaustive small-domain cases, partial payments, replay and recovery. Explicitly attested empty sets need a separate fix. Next verify the integrated activation cut. No public financial route.

## Reviewed activation · 01:57

2b5e90ea verified remotely. `node --test platform/studio/activation/*.test.mjs platform/studio/vesting/*.test.mjs` passed 7/7 and [the offline example](10X_ACTIVATION_EVIDENCE.md) passed with the separately witnessed VM mint and digest. Exactly 100 pending balances, 400M vesting tokens from the activation second, and 970 SOL refundable. Recovery, cross-sale, early, lock, mint and duplicate cases blocked. Synthetic finality assumption only. Next address explicit empty inventories, founding review and Card reward evidence.

## Curated-only rehearsal · 01:58

e202eeab verified on origin. Private regular demonstrations now support genuinely empty prior inventories through explicit complete, empty evidence. An omitted or known asset still stops the cut. `node --test --test-reporter=spec --test-concurrency=1 platform/studio/access/*.test.mjs platform/studio/operators/*.test.mjs` passed 27/27 at this cut including a curated-only success, immutable empty registry, later mint, incomplete cuts, omitted assets and load. Next add a reconciled read-only reward vault and connect the founding operator.

## Reward vault · 02:02

901e87a1 remotely verified. [Local vault](../platform/studio/rewards/README.md) shows unpaid quantities and personal receipts separately. Prices default absent, stale marks disappear, full synthetic history enables the hypothetical high. No liquidation or real wallet valuation. Fixed a missing week in the transfer fixture and TS prop mismatch before final checks. Reward, server and example tests 34/34. `pnpm --dir platform/site build:studio` including strict TypeScript passed, `pnpm --dir platform/site test:studio` 3/3 at five widths. Inspected 390 and 1440 captures. Larger reference suite progressed to private preparation. Weekly usage 17%. Next integrate the founding notice and Card proof branches.

## Card proof to rewards · 02:03

6397490c verified remotely. [Card proof adapter](../platform/studio/cards/integration/README.md) requires the BLS-verified result before the shared journal posts a draw. Checks include in-flight transfer and inventory races, last quota after 999 trusted issues, delayed activation, paired upgrades, Earn eligibility and SQLite rollback. Optional `node platform/studio/check.mjs probes` passed 43/43. The historical round authenticates entropy only. Publication, ordering and payment are unverified. The adapter's pending handles remain volatile. A separate recovery experiment is underway. Next integrate the founding review.

## Founding sale · 02:04

e3dfa58b verified remotely. [Founding operator](../platform/studio/operators/founding.md) binds a prior notice reference, admission versions, grouped screening and recorded reviews. Holds cannot revoke protected funding. Exercise only. `node platform/studio/operators/founding-demo.mjs` produced successful early settlement, deadline failure and full recovery with 250 exact event retries. `node --test --test-concurrency=1 platform/studio/operators/*.test.mjs platform/studio/sale.test.mjs` passed 28/28 including 10,001 distinct curated wallets and a leap anniversary. Notice frozen by opening is a local assumption. Actual publication, safe early settlement, year-long custody and recovery remain unproved. Next bind the notice to the same independent price, manifest and activation checks.

## Founding integration · 02:05

78c34784 verified remotely. `node --test platform/studio/settlement/*.test.mjs platform/studio/activation/*.test.mjs` passed 22/22. Fresh private VM `activation/replay.py --founding --example` and both [review CLIs](10X_ACTIVATION_EVIDENCE.md) passed. The captures have separate mint, pool and proof pins. A regular receipt or missing notice cannot release the founding simulation. The model trusts synthetic publication. Production approval remains blocked. Weekly usage 18%. Next verify principal custody, replay safety and launch protection.

## Draw recovery · 02:07

17b88d09 remotely verified. [Recovery notes](../platform/studio/cards/recovery/README.md). Persist one canonical intent before the reveal, retain independent digests, simulate the sole permitted journal successor and reconcile interrupted commits. Proof, ownership and prefix conflicts fail closed. `node platform/studio/check.mjs probes` passed 50/50 including seven new cases. Other writer, late history, payment authority and fair publication remain outside this offline proof. Next checkpoint Stake and test execution-time purchase limits.

## Principal and reward custody · 02:08

18d9b474 verified remotely. [Stake rehearsal](10X_STAKE_EVIDENCE.md). `node --test platform/studio/stake-lab/scenario.test.mjs` 2/2. Repeated isolated `python -I -u platform/studio/stake-lab/replay.py`. Reconciled 18 signed local movements, 49,506,578.947368420 tokens paid, 493,421.052631579 burned and one atom retained. Four negative transactions, exact duplicate rejection and recovery without resend. In noncommitting simulations an authorized account owner could exceed a participant's principal and send a second signed payout. The model rejected both. No safe custody or independent exit proved. Next verify execution-time launch protections and actual slippage boundaries.

## Signed purchase controls · 02:10

4d591731 verified remotely. Ran the isolated VM `-I -u platform/studio/meteora/buy/replay.py` twice with [expanded final controls](../platform/studio/meteora/buy/README.md). One-atom minimum, competing purchase, expired blockhash and exact replay failed safely. The VM also filled two expired app reviews, two purchases above the approved fee cap and a newly signed repeat. No production execution allowed. The legacy reference run has passed the first large recovery scenario. Weekly usage 18%. Next fix a journal limit that can prevent large Earn reviews, plus independent price and identity checks.

## Earn consistency · 02:15

264e9779 verified remotely. Independent review reproduced a repeated short cast URL, contradictory same-block prices and regressing stake evidence. [New tests](../platform/studio/earn/README.md) now reject them. Earn tests 29/29, full local `node platform/studio/check.mjs` 215/215 including concurrent storage checks, `node platform/studio/check.mjs probes` 50/50. The broader 1,512 reference checks and recovery drill passed. No social posting or model calls. Next commit large-cohort verification and exercise founder review end to end.

## Large Earn cohorts · 02:16

7d3db897 verified on origin, no push workflow runs or status entries for that head. A 2,400-entry review exceeded the prior 1 MiB event limit. [Paged local storage](../platform/studio/rewards/README.md) keeps a single atomic review/settlement decision. Malformed oversized inputs still fail before a journal write. Corrected a duplicate synthetic order in the first volume fixture. Three page tests, default 4,200 and STUDIO_VOLUME=10000 runs of `node --test platform/studio/rewards/cohort-capacity.spec.mjs` passed with interruption, recovery, rejection of altered evidence and 100 winners each. Largest run 30,007 events. Full replay uses memory, production scale remains unverified. Next close the QA-to-report gap.

## Public launch experience · 02:21

69c0ad78 verified remotely. A browser regression first reproduced the 90-second player stopping on its first callback. Corrected time units, verified delayed tick catch-up and full deadline, early cancellation, zero net spends, no age before a valid quote, original and refreshed FDV and output, mobile summary and exact decimal wrapping. The first large-number check exposed a 59% CSS cap at 320 px. Removed it for stacked rows. `pnpm --dir platform/site build:studio` and `test:studio` passed 4/4 at the new cut. [Launch checks](../platform/studio/launch/README.md) 18/18. Usage 20%. Next exercise full founder review, factual correction and aggregate reporting.

## Founder QA and reporting · 02:26

6e601bcf verified remotely. [Evidence reader and correction](10X_EARN_EVIDENCE.md). `node platform/studio/earn/qa.mjs` reconciled four entries to two winners and 102 points after an exclusion, a complete rerun and a withdrawal. All responses, observations and approvals synthetic. No benchmark or network scoring. Earn and server checks 40/40. Strict studio build and four Chromium cases passed including the new public technical-correction example. Next improve launch disclosures, cost-aware private assessment admission and recovery measurements.

## Seven days of Earn load · 02:32

91f692f3 verified on origin. Repeated [cohort-capacity.spec.mjs](../platform/studio/rewards/README.md) at 4,200 entries and STUDIO_VOLUME=70000 with a 3,456 MiB Node heap limit. Both passed interruption, complete replay and tamper checks. The full week had 10,000 repeat wallets, 90,007 events and 100 winners, 159 seconds and peak 2,586,852 KiB RSS. Local in-memory synthetic data only. Keep this off request paths. Usage 21%. Next exercise withdrawals, pending activation and claim timing in the local launch preview.

## Interrupted private presale review · 02:33

ebdc7f99 verified on origin. [Resumable verifier](../platform/studio/settlement/resume/README.md) independently pins source, proposal, page sequence and trusted checkpoint. Reviewed changes to the shared arithmetic and repeated both sets of settlement tests, 25/25. The 100,000-wallet synthetic run retained original digests through 782 pages, largest checkpoint 1,324 bytes. Requires a trusted tip across processes. This makes no claim about contract feasibility. Next connect the same sale model to the local UI.

## Private review limits · 02:34

070297f8 verified remotely. [Offline dispatch](../platform/studio/earn/dispatch/README.md) defaults to zero allowance and keeps uncertain outcomes pending. Reviewed the module and repeated `node --test platform/studio/earn/*.test.mjs platform/studio/earn/dispatch/*.test.mjs`, 40/40. A test initially tried to advance before reconciliation. Corrected the test. All costs and ceilings are illustrative, no provider or production queue. Next integrate the presale disclosure UI and check consent and lookup boundaries.

## Auth, consent and holder scope · 02:39

b1e28485 remotely verified. A reissued confirmation could disable the earlier unsubscribe. Revocation now covers all pending reissues for the alias. [Local operator guide](../platform/studio/README.md) separates the regular ranking from founding access. Indexed expired-auth cleanup runs only on local auth reads and writes. Server and consent tests 15/15. Two browser cases initially matched both a heading and new disclosure. Narrowed the selector and repeated the session suite 2/2, including first-ranked wallet without founding access. No live signup, outreach or scheduled work. Next commit the reviewed presale preview.

## Interactive close and launch · 02:39

af260d1b remotely verified. [Presale disclosure](../platform/studio/launch/README.md) now runs the operator state machine in the browser. Tested a one-lamport threshold change at forty wallets, pending and failed activation, concentration, refunds, original vesting clock and exact accepted SOL feeding the opening quote. Inspected 390 and 1,440 px captures. `node platform/studio/check.mjs` 242/242. Strict `build:studio` passed and `test:studio` repeated 4/4 at five widths. Usage 21%. Next make individual Earn calculations auditable without releasing private content, and exercise registered history inputs.

## Registered holdings and backfill · 02:45

4e7a2b7b verified remotely. [History reconstruction](../platform/studio/access/history/README.md) covers claimed stake, vesting exclusion, partial sales, late registration and replay into a reviewed regular snapshot. A one-atom sale and recovery in the same second breaks eligibility. A stake move inside a transaction preserves it. Independent pins cannot establish provider coverage. No indexer running. Reviewed this and the separate similarity work. `node --test platform/studio/access/history/*.test.mjs platform/studio/access/*.test.mjs platform/studio/earn/integrity/*.test.mjs` 29/29. Next checkpoint Earn and exercise one synthetic mint from commitments to claims.

## Reviewed Earn arithmetic · 02:45

fa2f9115 verified on origin. [Ranked examples](../platform/studio/earn/README.md) show only numeric winners, final policy and per-token awards. Aggregate draft rejects this extra detail. Earn, dispatch, example, server and reward tests 82/82. Strict studio build, Chromium 4/4, inspected 390 px. Repeated the 70,000-post drill with breakdown validation and restoration of every displayed award, 176 seconds and peak 2,413,160 KiB. Usage 23%. Next commit private review and connect the VM rehearsals on one mint.

## Pre-scoring evidence · 02:46

46745562 remotely verified. [Integrity exercise](../platform/studio/earn/integrity/README.md) requires explicit review of flagged items. Six cases passed with the 29 access and screening checks, including 512 shared templates with zero pair enumerations. Bounded synthetic evidence only. It does not automatically exclude a wallet. Next use a single isolated mint and synthetic escrow signer to measure whether approved payout amounts, initial liquidity and signed claims can reconcile on one VM. The signer remains a custody counterexample, never a production design.

## Existing-mint vesting · 02:48

061b214a remotely verified. [Shared distribution runner](../platform/studio/vesting/README.md) validates each payload, expected supply and exact tree before funding. Replayed the 41-wallet CLI before and after refactoring at depths 6 and 14. Rechecked depth 14 again, 45 signed local payments and zero remaining. Clearance, activation and vesting tests 11/11. Standalone compatibility run at 100 beneficiaries preserved the other 400M tokens. Next test pinned DAMM and Rewards images together, including last-instruction rollback. No live authority or funding.

## Integrated presale VM · 02:52

f228e21b verified on origin. [Single-mint cycle](10X_ACTIVATION_EVIDENCE.md#single-mint-payment-lock-and-release) joins actual local wallet transfers, operator review, atomic 1,133-byte treasury transfer, wrapping, pool and lock. Failed last instruction returned all 1,090 simulated SOL to 100 recipients. Regular and founding successes each returned 970 SOL, reconciled 102 signed vesting claims and all 1B tokens including reserved balances. Independent review found a day-30 cutoff in the bridge. Fixed it, proved day 365, bound the original escrow packet and strengthened rollback. Corrected a Python indentation regression before rerunning `-I -u platform/studio/activation/replay.py` and `cycle.py` successfully. Probes 52/52. Local only. Ordinary signer retains arbitrary custody. Next test versioned settlement and actual lookup-table availability in the isolated VM.

## Versioned transactions · 02:55

f51bb30f verified on origin. [V0 exercise](10X_METEORA_REPLAY.md#versioned-withdrawal-initialization-and-lock) repeated the native 40-wallet path twice. Missing, newly extended and altered-pin checks refused lookup. One-lamport shortfall rolled back. At equal budget settings 1,257 legacy bytes became 642 with a signed 21-address frozen table in memory. Vesting still paid before trading. Usage 24%. Next investigate whether funding the vesting distribution can fit in the same VM transaction, and how timing can still diverge.

## All five reserves · 02:59

35d9cbd6 remotely verified with no push workflow or status entries. [Four-signature VM transaction](10X_ACTIVATION_EVIDENCE.md#can-the-transaction-allocate-the-whole-supply) allocated every reserve and locked liquidity in 1,046 bytes. Last-instruction shortfall rolled it all back. Delaying DAMM by 60 seconds still allowed early claims. Repeated `meteora/versioned/reserves.py` with matching and mismatched clocks, `activation/cycle.py` all three branches and `vesting/replay.py` 45 claims. No external transfers, funded devnet deployment or production guarantees. Next correct Card receipt order in same-slot transfer cases, seller history and integrate interactive Stake.

## Card draw preflight · 03:02

440951f4 verified remotely. A low-weight invalid trait could strand a request after commitment. The journal now rejects the entire catalog first, along with reused event IDs, invalid options and impossible reveal dates. The Card, verified draw, journal, recovery, book and history suites passed 44/44 including a corrected retry. Keep any pre-existing malformed commitments on hold. Weekly usage 25% at 03:01. Next check same-slot claims and Vault disclosures.

## Ordered claims · 03:04

752befed verified remotely. Signed offline `claims/replay.py` reconciled the partial payment and transfer in one slot, then two claims in another. Both adapters check wallet balances, order and timestamp consistency. `node --no-addons --test platform/studio/claims/funded.test.mjs platform/studio/claims/batch/batch.probe.mjs platform/studio/rewards/*.test.mjs` passed 41/41 after reopening the intentionally invalidated journal on a rejected write. One instruction group per signature, trusted observations only. Weekly usage 26%. Next correct per-token Card history, integrate Stake practice and review the regular registration cut.

## Card archive and Earn context · 03:06

6a643ee9 verified remotely. Captured prior claims by asset and token instead of inferring them from version changes. The example shows the original 2X and next 1X submission after the sale. `node --test platform/studio/history.test.mjs platform/studio/example.test.mjs` passed 6/6. `pnpm --dir platform/site build:studio` and `test:studio` passed 4/4, including the currency switch at five widths. Next run the new Stake session through the same checks.

## Stake practice · 03:08

fe2f5997 verified remotely. [Interactive Stake](http://127.0.0.1:4198/stake#stake-practice) covers founder and empty pools, exact nine-decimal entry, partial and full exit, vested principal and separate reward claims. Two synthetic participants only. Session, book and economics passed 35/35 including 360 mixed steps checked against RewardBook. Strict studio build and browser 4/4 passed including one-atom actions at five widths. Reviewed 390 and 1440 screenshots. Next document the vesting clock veto and its remaining on-chain gap.

## Activation timestamp · 03:08

22c62ef4 verified remotely. [Clock review](../platform/studio/activation/VESTING_CLOCK.md) includes commands and results. Activation tests 7/7. Signed local VM passed both 102-claim lifecycles and the full refund branch. Versioned VM stopped one-second and sixty-second discrepancies before signing, then reproduced the early payout in its negative control. A client cannot enforce public activation. Weekly usage 26%. Next cross-check encoded beneficiaries and funding amounts in the private tree, then consolidate this log.

## Vesting payload integrity · 03:10

c4247831 verified remotely. Tree construction now checks payload bytes against the exact sorted wallet, amount and interval. The private rehearsal also rejects incomplete or substituted forecasts before activation. Allocation, tree and rehearsal tests 7/7, including isolated single-byte changes. Reran `activation/cycle.py` offline. Full failed-lock recovery and both signed 400M distributions passed. Next update launch latency and retry guidance, then register the signed batch evidence.

## Signed bulk Card payouts · 03:11

482e9888 verified remotely. [VM replay](../platform/studio/claims/batch/vm/README.md) passed in three-Card and 1,000-Card modes. Full rerun matched all 689,114,278,089 base units in 2,001 claims across 101 wallets. Wrong proof, prior owner, overclaim, replay and exhausted root rejected. At depth ten the legacy packet fits only with prior recipient account setup. Account creation exceeded the limit by two bytes. Maximum observed on rerun 497,717 CU. No throughput or mainnet conclusions. Weekly usage 27%. Check a shared lookup table, launch safeguards and the 39-holder case next.

## Manual launch safeguards · 03:12

2db5e455 verified remotely. Local quote lifetime no longer substitutes for post-wallet evidence. UI distinguishes pre-send expiry from unresolved submission, shows the fee ceiling, large rounding and net price impact. Updated the old recovery fixture to use a fresh read. `node --test platform/studio/launch/*.test.mjs platform/studio/launch-qa/*.test.mjs` passed 24/24 including 9,100 attempts. Strict build and five-width browser suite passed 4/4. Real submission remains disabled. Next checkpoint the ownership replay and condense progress.

## Holder and Card eligibility · 03:12

7630db17 verified remotely. [Regular replay](../platform/studio/operators/replay/README.md) derives five complete inventory cuts from accepted book events. Reconciles 39 holder histories. The 40th qualifies only via a reactivated Card. Resale requires 40 SOL refunded. Reacquisition restores 40 qualifiers pending pool evidence under the existing local assumption. Demo and 47/47 tests across access history, operator replay, regular, book and Cards passed. Synthetic, 10K observation limit, deadline evidence and external trust remain constraints. Next run integrated verification and write gate report.

## Launch evidence · 03:15

d2d0850f verified remotely. Condensed prior entries into the [log](10X_OVERNIGHT_LOG.md). [Gate report](10X_LAUNCH_GATES.md) covers all six gates, source pins, Devnet limitations and rollback. Checked 250 relative file links across 10X documents, no missing targets. Next verify versioned multi-Card payouts and the proof-to-attribute path. Earn media validation and a connected Card lifecycle demonstration remain local work.

## First-time Card claims · 03:16

d8ddab92 verified remotely. [Versioned claims](../platform/studio/claims/batch/vm/README.md) passed all four VM modes. Repeated full signed v0 run, 1,198 bytes with recipient creation and compute settings, 101 accounts created and 1,900 reused. Invalid proof rolled back account creation. Keep claim rent, permanent proof availability, wallet support and independently pinned table state open. Next connect post-upgrade balances to the Card archive.

## Earn image evidence · 03:19

41a2365b verified remotely. The [offline builder](../platform/studio/earn/README.md#private-image-evidence) now rejects a signature alone, metadata, animation, trailing data, overexpansion and malformed fixtures before dispatch. Targeted Earn, dispatch and integrity suites passed 55/55. Only synthetic bounded RGB8 PNG supported. Provider images, independent processing, privacy, moderation, permission and pricing remain open. Zero model calls. Weekly usage 29%. Next check paired histories and new funding across roster changes.

## Pair histories · 03:20

6445a72a verified remotely. [Two completed outcomes](http://127.0.0.1:4198/cards#pair-history) run on independent copies of the archive. The same 2X Level can be active or inactive at different launch ages. Both examples preserve existing amounts and settle two currencies to the buyer. Synthetic, read-only. `node --test platform/studio/history.test.mjs platform/studio/server.test.mjs` passed 14/14. Studio build and browser tests 4/4 passed, checked 390 and 1440 captures and rebuilt after a caption clarification. Next verify the private upgrade packet and new roster funding hold.

## Draw and payment evidence · 03:22

6383b613 verified remotely. [Paid mint and pair](../platform/studio/cards/probes/README.md) signed VM runs, original 1,000 mints and 35 targeted tests passed. Repeated proof-bound updates used 445 and 706 bytes. A forced journal failure recovered against the same paid observation. Rejected reveal still leaves a paid mint. Upgrade conversion, live entropy, authority and durable receipt retention remain unresolved. Next extend the successful founding lifecycle into Stake, Earn and unused reserve reconciliation on that same local mint.

## Full-term book · 03:24

ac518d73 verified remotely. [Founding campaign](../platform/studio/activation/community/README.md) recovers the combined journal and reconciles the entire issue including empty Card and Stake intervals and all Earn weeks. Three reference tests pass with a one-second settlement boundary and tampered history failures. No price, model or platform calls. Weekly usage 30%. Next project actual signed VM checks from the same issuer and verify the recovery and rollover changes.

## Shared token verification · 03:27

c75631d6 verified remotely. Signed SPL transfer verification now independently checks payer, program and account permissions, mint state and exact debit/credit. Stake tests 7/7. Existing stake VM reconciled 18 observations, with one rounding atom and interrupted-write recovery. Neither local verification nor successful signature validation establishes custody. Next validate the ten-collection funding reference and the full campaign.

## Changing Card inventory · 03:27

2cd40f52 verified remotely. [Roster projection](../platform/studio/claims/batch/roster/README.md) prevents a fresh fixed ledger from being used to reissue historical funding. Fixed and variable batch tests passed 11/11 including 10,000 historical positions across ten roots, delayed admission and recovery of a partially registered cut. Signed single-collection v0 compatibility passed 2,001 payouts. The variable ledger is in memory. Trust pins and funding are external. Next checkpoint the successful same-mint campaign and review the main integration risks.

## Signed full-term campaign · 03:29

7fbaac29 verified remotely. [Same mint](../platform/studio/activation/community/README.md) passed `activation/cycle.py --community` and all three ordinary cases. 44 weeks, 100 paid wallets, Stake and Earn transfers, two exits and three aggregate burns. Final supply 802,152,473,057,073,466 atoms. Independently computed exact awards and early exit values pinned. Campaign and activation tests 10/10. Empty Card pool, synthetic price and score, ordinary signers and no real finality. Weekly usage 31%. Next isolate the repeated VM setup and run integrated offline verification.

## Individual vested balances and named reserves · 03:36

66352922 verified remotely. Independent arithmetic confirmed both early and late Earn outcomes. Bound the three distinct authorities in both the initial close and vested history. Reject relabeling equal Stake and Earn accounts. The signed campaign checks all other 99 wallets individually against the latest vesting receipt before and after each step. Activation and community tests passed 11/11. Both ordinary `cycle.py` sale types, rollback and `cycle.py --community` passed locally with the same final totals. Weekly usage 31%. Next complete the unified offline verification, improve holder recovery and preserve Card funding through interrupted local sessions.

## Repeatable VM verification · 03:38

fb57e1cd verified remotely. [Offline runner](../platform/studio/VM_CHECKS.md) checks installed pins before executing a fixed list of local cases. Removed unrelated scenario execution at import. `node platform/studio/vm-check.mjs --check` passed, unrecognized flags rejected. `node platform/studio/vm-check.mjs --full` passed all 19 local exercises in 179.1 s, including the explicit original baseline, signed sale, award and burn cycles, both 1,000-Card paths, schedule and vesting depth 14. No RPC, funding or publishing. Weekly use 32%. Next connect the recovering Card journal to the VM receipts.

## Holder access and onboarding · 03:42

379a5f7d verified remotely. Added [eligibility](http://127.0.0.1:4198/eligibility) rules, score tiers and a manual retry with private rank clearing, plus separate proposed founding mint and failed regular sale disclosures. `pnpm --dir platform/site build:studio` passed. `pnpm --dir platform/site test:studio` passed 6/6 across five widths, including an unavailable first load, throttled next page, revoked session and unranked wallet. No quota changes, subscriber delivery, polling or real list. Weekly usage 32%. Next complete the journal verification and review remaining delivery gaps.

## Card journal and payout recovery · 03:44

292973e9 verified remotely. [Card journal](../platform/studio/claims/batch/roster/README.md) restores the exact remaining distribution after two file closes, a transfer and a buyer payout. Conflicting batches roll back. A lost reply requires independently checked rows beyond the prior pin. Batch tests passed 14/14 and recovery rerun 3/3. Signed legacy and v0 VM runs each rebuilt 3,008 observations and reconciled 2,001 payouts, 689,114,278,089 base units, 101 recipients, zero unpaid. The stricter lost-acknowledgement path passed the three-Card and full legacy reruns, full suite still running. Single-collection signed evidence, synthetic multi-collection inputs, no live proof service. Next test explicit member consent for principal and reward withdrawals while retaining the custody blocker.

## Beneficiary consent · 03:46

f864f2f3 verified remotely. Full VM suite with lost acknowledgement recovery passed 19/19 (215.5 s). [Stake](10X_STAKE_EVIDENCE.md) and the [founding continuation](../platform/studio/activation/community/README.md) now require both signatures on local principal and reward exits. Twelve targeted tests passed. Repeated both affected VMs, ten 375-byte exits and claims plus four on the original founding mint. Unilateral excess transfers and both unilateral and cosigned duplicate payouts still simulated successfully outside the book. Consent alone cannot provide custody or business replay protection. Weekly use 32%. Next verify all integrated suites and review the evidence for remaining safe work.

## Next price verification · 03:49

The presale arithmetic review found no discrepancy at one-lamport boundaries. The six canonical blobs match their pin. The only whitespace findings in the full base diff are three lines in the preserved DECISIONS and FUTURE_IDEAS originals. The current Earn fixtures trust a corroboration flag. Next calculate that check using signed synthetic SOL/USD, pinned pool observations and current or outage-only Jupiter inputs. Keep limits local and prices unauthorised for real use. No jobs or provider calls.

Consolidated recent milestones into the log without removing earlier verification evidence. The next entry will record the private price checks and their limitations.

## Earn price evidence · 03:53

45ee1a92 verified remotely. [Corroboration](10X_EARN_EVIDENCE.md#offline-corroboration-at-each-stake-checkpoint) checks a pinned synthetic SOL/USD signature, pool history, two-way depth, original Jupiter decimals and cache age. Independent review found a prior valid block could reopen a later quality hold and fractional metadata could round to an integer. Both fixed. Targeted commands in the evidence document passed 26/26. The five-minute window and 100/200 bps depth and price limits are local assumptions. No network or refresh jobs. Next bind these checks to the original founding pool during the signed campaign.

## Same-pool price windows · 03:56

a49233f3 verified remotely. The [campaign](../platform/studio/activation/community/README.md#two-checked-price-windows) now binds the active reserves after the buy and rechecks the original VM market and vaults at 11 positions per checkpoint. Targeted activation, community and reference tests passed 19/19. `cycle.py --community` passed with the independently calculated Q128 ratio at both stake checks, same rewards and supply. The standard sale rollback and both successful vesting cycles also passed. All SOL and Jupiter source data remain synthetic. Weekly use 33%. Next finish the full checks and handover review.
