# 10X overnight handover · 13 December 2026 Sydney

- Branch `work/10x-monthly-meme-studio` at `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`, attached to the task. Use this checkout only.
- Base `origin/work/10x-prd-foundation` at `0ca1850fa78018b28e21b81b57499392bd0d543f`. Original at `C:\Users\ichri\Documents\Codex\10x` has 32 tracked modifications and many untracked QA files, artwork and local databases. Left intact. No active app-local Node host or connector found. Latest local QA instructions point to port 4182. No tunnel changes.
- Canonical `origin/docs/10x-meme-2026-12-10` at `7b76a36145f30e968559d2161c154c3665d8603a`. Read all six documents. Staged exact blobs only, verified with git diff against pin. D24–D37 govern conflicts.
- GitHub deploy.yml runs on main, deploy-web on main/dev with paths, Tabs on version tags, platform push checks only on old foundation, other jobs scoped or manual. Production runbook assigns Pages to Actions. No local push hook, branch deployment configuration or status check on documentation head found. Explicit branch-only pushes, no tags, PR, merge, deployment or service changes. Verify via `git ls-remote origin refs/heads/work/10x-monthly-meme-studio`.
- Account tool get_usage_limits reported weekly 0% used at 00:40 AEDT, secondary unavailable. Check at milestones, keep 5% completion and 2% stop reserves. No reset, purchases or paid calls. Finish before 08:45 AEDT.
- Initial checkpoint covers base selection and plan. See [transition plan](10X_TRANSITION_PLAN.md). Latest implementation at start is the base. First restore the exact 83e6248c billing pause, then exercise pure math, Cards, eligibility and protocol evidence independently. No devnet evidence or release authority. Security and Australian regulatory reviews outstanding.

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
