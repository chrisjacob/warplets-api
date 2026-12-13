# 10X overnight handover · 13 December 2026 Sydney

**Starting a new chat?** Use the [concise handover](10X_HANDOVER.md) first. It includes the active checkout, offline receipt checks and current scope. The entries below preserve the chronology.

- Branch `work/10x-monthly-meme-studio` at `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`, attached to the task. Use this checkout only.
- Base `origin/work/10x-prd-foundation` at `0ca1850fa78018b28e21b81b57499392bd0d543f`. Original at `C:\Users\ichri\Documents\Codex\10x` has 32 tracked modifications and many untracked QA files, artwork and local databases. Left intact. No active app-local Node host or connector found. Latest local QA instructions point to port 4182. No tunnel changes.
- Canonical `origin/docs/10x-meme-2026-12-10` at `7b76a36145f30e968559d2161c154c3665d8603a`. Read all six documents. Staged exact blobs only, verified with git diff against pin. D24–D37 govern conflicts.
- GitHub deploy.yml runs on main, deploy-web on main/dev with paths, Tabs on version tags, platform push checks only on old foundation, other jobs scoped or manual. Production runbook assigns Pages to Actions. No local push hook, branch deployment configuration or status check on documentation head found. Explicit branch-only pushes, no tags, PR, merge, deployment or service changes. Verify via `git ls-remote origin refs/heads/work/10x-monthly-meme-studio`.
- After the owner requested continuation, the usage tool showed a fresh weekly reading of 0% at 09:21 and 2% at 09:44 AEDT. No secondary limit was reported. The historical 09:20 stopping point applied to the prior session. No reset operation, purchase or paid call by the agent.
- [Transition plan](10X_TRANSITION_PLAN.md) preceded implementation. [Verification log through 03:56](10X_OVERNIGHT_LOG.md) includes commands, results, limitations, corrections and checkpoint trail. Earlier checkpoints are historical. Run `git log -1 --oneline` and compare the remote before resuming.
- **Latest tested code** [8da1f3186672bf08843a84f14f36667715c8f3b7](https://github.com/chrisjacob/warplets-api/commit/8da1f3186672bf08843a84f14f36667715c8f3b7), 150 commits from the base. The [Devnet archive](../platform/studio/devnet/README.md) extends the [earlier tests](10X_HARDENING.md) and [escrow investigation](10X_ESCROW_DESIGN.md). Compare local HEAD with the [remote branch](https://github.com/chrisjacob/warplets-api/tree/work/10x-monthly-meme-studio). GitHub reported no push workflow runs or statuses on this code commit.
- **Funded Devnet result.** One free grant, 49 finalized transactions including that grant, 107 verified signatures, two native pools, one complete failed-sale principal recovery and one cooperative 40-position opening. The first buyer received 54.012345679 tokens earlier than a clock starting at activation would allow. The [archive checks](../platform/studio/devnet/evidence.py) need no wallet. The owner authorized free isolated Devnet tests. Keep real funds, production and paid services disabled.
- **[Production decision and owner actions](10X_PRODUCTION_READINESS.md) · Hold.** The [native Presale program](../platform/studio/meteora/eight/README.md) differed in six of eight cases. The [allocation model and payment rehearsal](../platform/studio/escrow/README.md#signed-wallet-payments) matched every wallet using disposable signers. The [new Rust program](../platform/studio/escrow/recovery/README.md) independently returned all principal after no opening in a VM. It does not release funds for a launch. No deployed escrow, authenticated historical ownership cutoff or production authority exists.

## Start here

The earlier preview processes on 4198 and 4199 have ended. Use the [runbook](../platform/studio/README.md) for dependencies and builds. From the transition checkout, run the command below to start a [local preview](http://127.0.0.1:4199/) without an access list. Prior UI checks covered all six pages and three samples.

```powershell
node --input-type=module -e "import {createStudio} from './platform/studio/server.mjs'; createStudio({accessFile:null}).listen(4199,'127.0.0.1')"
```

An earlier cookie will not restore this sign-in. Use a disposable test profile. Cookie names include the port. Browsers can still send same-host cookies to other local services. After a failed sign-out, use the retry control to confirm revocation.

1. [Eligibility](http://127.0.0.1:4199/eligibility) checks a public address without wallet discovery, login or signature. This no-list demo deliberately returns unknown. **My holder rank** is available only with a ranking. **Show wallets** requests discovery. Use a disposable test profile only. [Private import](../platform/studio/access/README.md) includes reviewed expansion, cohort labels, deduplication, evidence and exclusions. Founding can exceed 10,000. Regular launches still target 10,000 combined. Eligibility is separate from acquisition. Announcement consent and unsubscribe use synthetic inputs, with no delivery. Neither Meteora nor any marketplace partnership is assumed.
2. [Memes](http://127.0.0.1:4199/memes#presale) compares a one-lamport withdrawal and a qualifying Card transfer. Select **One extra lamport** or **A qualifying Card transfer** in the example list. [Trading](http://127.0.0.1:4199/memes#trading) starts at 1%. The mobile slider shows the effective fee and whether review stopped or confirmation is uncertain. Only the [private operator](../platform/studio/operators/README.md) and [founding rehearsal](../platform/studio/operators/founding.md) use the private access journal here.
3. [Cards](http://127.0.0.1:4199/cards#pair-history) shows two upgrade outcomes, launch-index ageing and current-owner claims. [Stake](http://127.0.0.1:4199/stake#stake-practice) exercises vested claims, partial and full exits and idle intervals. [Earn](http://127.0.0.1:4199/earn#example) shows cross-token awards, a technical correction and exclusions. No real contribution, valuation or payout is implied.
4. Read the [gate report](10X_LAUNCH_GATES.md) before making release decisions. The [evidence register](10X_PROTOCOL_EVIDENCE.md) links provider sources, program versions, adverse cases and recovery limits. The full [same-mint campaign](../platform/studio/activation/community/README.md) and [Card claim VM](../platform/studio/claims/batch/vm/README.md) are separate. Never attach keys or point the local tools at production.

## Verification through the Gate 2 investigation

| Scope | Command and result |
| --- | --- |
| Studio | `node platform/studio/check.mjs core` 409/409. `node platform/studio/check.mjs probes` 67/67. Zero skipped. `node platform/contracts/generate.mjs --check` passed. The four [receipt tests](../platform/studio/settlement/receipts/check_python.py) and the [379-row reference check](../platform/studio/settlement/receipts/check_examples.py) passed in both normal and optimized Python. |
| Pinned program exercises | `node platform/studio/vm-check.mjs --full` 31/31 in 288.4 s on the [offline lab](../platform/studio/VM_CHECKS.md). Includes the [native refund preview](../platform/studio/meteora/eight/README.md#read-only-refund-preview), [DAMM events](../platform/studio/meteora/liquidity-proof/README.md), [Core cutoff](../platform/studio/escrow/README.md#ownership-at-the-exact-cutoff) and [listener checks](../platform/studio/escrow/README.md#core-listener-availability). No network transactions. Several tests confirm known program limitations. |
| Separate Rust exercise | `node --no-addons platform/studio/escrow/recovery/verify.mjs` compiled the [expired fixture](../platform/studio/escrow/recovery/README.md) twice offline. Both images matched. The buyer and sponsor passes each returned 379 original balances. Seven of eight minimum decisions matched. The regular lostAccess decision differs as expected in this founding-only program. |
| Earlier UI checks | `pnpm --dir platform/site build:studio` passed TypeScript and Vite. `pnpm --dir platform/site test:studio` 20/20, 320–1440 px, no skips. The site typecheck and existing 41 tests passed. The `measure:studio` check passed six routes. Home and Eligibility transferred 477,048 and 122,228 static bytes at 390 px. Transaction signing and execution stay disabled. Synthetic sign-in messages were tested separately. |
| Earlier regression cuts | From platform, `node scripts/test-reference.mjs` passed 1,512/1,512 without skips in 2,466 s. `node contracts/generate.mjs --check` and `node earn/recovery-drill.mjs` exited 0. The earlier site build and 41 tests passed. Auth/API/compatibility 29/29 and refresh-pause suites 7/7. Later studio changes were verified separately. The suites overlap. |
| Scale and recovery | All three settlement verifiers agreed across 100,000 wallets, 782 pages and a retried SQLite save. [Reproducible timings](10X_HARDENING.md#exact-raise-calculation). Earlier exercises used 9,100 launch attempts, 70,000 synthetic Earn entries and 10,000 historical Card positions. No production throughput or cost estimate. |
| Deployment and preservation | No deployments, merges, mainnet actions, paid services, outreach or jobs. All nine pause files match `83e6248c129de727068ad51a445e15531054cb74`. Keep Network and Stonklets refresh paused on every path. Keep app-local out of production. No 10X hosting changes. Maintain the account-wide monthly total below US$10 including fixed fees. |
| Repository checks | Six canonical files byte-identical. The only base diff whitespace findings are original trailing spaces at DECISIONS lines 42 and 51 and FUTURE_IDEAS line 25. Excluding those two pinned files, diff check passes. The relative file link check across Studio and the 10X reference documents passed. No tracked local program binaries, key files, local databases or build output. Original checkout still has its 32 tracked edits and 12 untracked groups. |

## Remaining work in priority order

1. **Presale enforcement.** Retain the approved economics. See [the design and test results](10X_ESCROW_DESIGN.md). Bind a verifiable founding notice and the general integer minimum to the frozen book in the local test. Authenticate regular Card status at the cutoff including ordinary transfers. Decide reacquisition, replacement, clock boundaries and the recovery window. Require bounded verification, irreversible pool lock and independent refunds under the same program controls. Recheck all 379 published rows against that implementation.
2. **Custody and tradability.** Resolve the [fee schedule](../platform/studio/meteora/schedule/README.md), vesting start and delayed execution limits. Require safe recovery and a holder-controlled exit path. The earlier discretionary payment rehearsal cannot prevent duplicate payment. The new recovery-only program rejects a duplicate and still has no successful launch path. Require independent root and proof availability, funding and rent analysis. Resolve draw commitment, reveal failure and paired upgrade payment before launch.
3. **[Funded Devnet replay](../platform/studio/devnet/README.md).** Verify the archived messages offline, then separately confirm finality and current program identities. The free faucet grant covered the native rehearsals. Any new enforcement candidate needs fresh tests against every book, including failure, retry, recovery and signer independence. Avoid automatic faucet retries.
4. **Provider and approval gates.** Keep X incentives off. Verify permitted Farcaster use, marketplace support and royalties, live oracle provenance and price quality, blind scoring with approved model budget, retention and privacy. The local price limits, illustrative upgrade conversion, assumed schedule, holder substitution rules and synthetic scores are not approved production terms. Independent security and Australian regulatory review plus explicit owner approval are mandatory before accepting funds or public launch.

## Resume instructions

> Read [the handover](10X_HANDOVER.md), verify the current GitHub branch and preserve user edits. Use the owner’s new goal to set priorities. For continued presale work, follow the [escrow investigation](10X_ESCROW_DESIGN.md) and [production decision](10X_PRODUCTION_READINESS.md). Use the existing public receipts to reproduce results without sending transactions.

The original overnight handover at 04:02 AEDT was verified at `a67c1a30`. The manual continuation follows.

## Resumed Gate 2 work · 06:44 AEDT

Verified the clean checkout and remote at `a67c1a301a0fa8de612370a24b3494e6522daba5`. Six canonical files and nine pause controls match their pins. Reviewed branch filters, existing gates and current presale documentation. Targeted baseline passed 68/68. Weekly usage reported 34%, secondary unavailable. No reset.

1. Test the exact withdrawal boundary against the same pinned native programs offline. Record the native outcome and any residual balances.
2. Bind an independently held, ordered transfer and close history to successful private reviews. The access journal alone cannot distinguish a direct deposit from a larger deposit and later withdrawal that reach the same total.
3. Independently review failed and recovered sales through partial and final refunds. Preserve the original eligibility cut and check whether a local signed transfer rehearsal can demonstrate the evidence required after losing Card access.

Keep the approved economics and launch blocks. Work uses synthetic inputs, isolated local checks and branch-only checkpoints. No deployment, paid service, network transaction, production change or custom program.

### Native withdrawal boundary · 06:45 AEDT

`node platform/studio/vm-check.mjs --check` passed prerequisites for 20 exercises. Ran the [new comparison](../platform/studio/meteora/boundary/README.md) twice locally, including the final per-escrow checks. The native creator took 400 SOL on both sides of the threshold. The approved calculation accepts 40 SOL in one case and refunds the entire 3,900.999999999 SOL in the other. In both executions 39 buyers exceeded 10M tokens. These signed VM results confirm the native failure. No live signatures or economic changes. Weekly usage 35%. Next, verify the ordered book before any local release review.

### Ordered funding and cutoff · 06:46 AEDT

Native checkpoint `a7074cdd` verified against the remote. The [v2 private review](10X_SETTLEMENT_OPTIONS.md) now requires original funding observations and rejects an identical final ledger with a substituted withdrawal, close second or slot. Every intermediate wallet limit, peak, net amount and fully withdrawn row is checked. Missing evidence requires re-review, with no change to withdrawal rights. Targeted Node suites including economics, sale, operators, ownership replay, settlement, resume and activation passed 89/89. Synthetic sources still require independent authentication. Next, verify the original close and every payment after failure or rollback.

### Refund review and founding timing plan · 06:47 AEDT

Funding checkpoint `70f3245b` verified on GitHub. Retain original eligibility on a rollback, compare all partial and final refund observations with the reviewed book, and check the result against signed offline transfers. Separately test creator withdrawal at a planned early target and at the actual native deadline. A failed withdrawal alone cannot exclude every possible future closure mechanism.

### Founding deadline · 06:49 AEDT

The [offline timing check](../platform/studio/meteora/early/README.md) passed both initial and repeat runs. Initialization rejected 365 and 366 days. Day three failed to release creator proceeds on a 30-day native sale both above and exactly at the 400 SOL cap. Buyer withdrawal remained available. The same instruction succeeded at the configured deadline and the new duplicate failed. The VM preflight passed for 21 cases. This excludes the tested creator withdrawal as a manual close mechanism. The separate refund review is undergoing checks.

### Failed and recovered books · 06:50 AEDT

Timing checkpoint `51af0b86` verified remotely. [Refund review](10X_SETTLEMENT_OPTIONS.md#failed-sales-and-complete-recovery) preserves the original close on rollback and checks payment order, prior withdrawals, per-wallet totals, partial payments and all remaining obligations. A payment during review invalidates the result. Found and fixed an additional chronology gap between Card cuts and withdrawals. Exits still work after lost eligibility. Targeted Node suites passed 96/96. Weekly usage 36%. Next, validate signed movements and complete rollback against these reviews, keeping chain and custody flags false.

### Signed withdrawals and refunds · 06:53 AEDT

Verified `0a1e900d` remotely. In the [failed-sale replay](../platform/studio/settlement/transfers/README.md), 41 deposits and two withdrawals left 40 simulated SOL, 39 qualifiers and 40 creditors. The 41 refund payments returned all principal, including the lost-Card wallet's partial and final refunds. All fees reconciled separately. Initial slot 10 preceded the fresh VM's clock. Moved both fixtures to a later range and verified two clean runs. Passed 96 targeted tests, four signed transfer probes and preflight for 22 offline exercises. These prove local reconciliation only. Next, apply the same ordered signature evidence to the existing launch and rollback cycle, then run broad regression checks.

### Verified launch and rollback transfers · 06:56 AEDT

Verified `f326f6f5` on GitHub. The [same-mint runner](10X_ACTIVATION_EVIDENCE.md#single-mint-payment-lock-and-release) now fixes its roster before deposits, verifies both signed batches and independently checks the proposed refund list before any simulated return. The regular rollback review reconciled 100 refunds of 1,090 SOL total with zero outstanding. Both successful sales still sent 120 SOL to locked liquidity, paid 970 SOL in refunds and vested 400M tokens. Core 314/314, offline probes 67/67 and strict studio build passed. Standalone three-case cycle and the community continuation both passed. Full VM and browser suites in progress. Next, test actual Core ownership change against native settlement on one offline clock with the same 41-wallet book as the failed-sale control.

### Continuing eligibility at close · 07:01 AEDT

Verified `9d0a84eb` remotely. [Two signed Core and Presale comparisons](../platform/studio/meteora/eligibility/README.md) reproduced the change from 40 qualifying wallets to 39 with the same net book. The original Card buyer still received 10M tokens and the native creator 40 SOL. A separate simulated top-up also succeeded after transfer. Studio requires full refunds. The holder snapshot, Card level and price remain synthetic. Rechecked the one-lamport scenarios after sharing the SDK withdrawal builder. Browser 6/6, core 315/315, SDK 67/67, prior full VM 22/22 and both new scenarios passed individually. Started the expanded 23-case VM suite and final preservation checks. No economic change or funded release authorized.

### Resumed handover · 07:04 AEDT

Verified the implementation at `c5275cec428a6761f2f31ab70b8dd6949d5217d0` against GitHub. No push workflow or status reported. The final core suite passed 315/315 and probes 67/67. The final offline VM suite passed 23/23 in 239.2 seconds, including explicit assertions of native failure. Strict build and browser checks passed with no UI changes. The remote test checkpoints, canonical specifications, billing controls, links and original checkout were checked again. The only subsequent edits are this handover and the gate report.

Weekly usage was observable at 37%, with no secondary limit reported. No banked reset, funded Devnet signature, production change, paid request, ingestion, external outreach or deployment. Stopped after completing the available local Gate 2 evidence and review work. Independent enforcement still needs a suitable protocol version or approval for a separate escrow design, independent review, an authorized isolated funding source and the remaining launch approvals. Keep the existing economics and all live releases disabled. Use the resume instructions above.

## Additional local improvement pass · 07:17 AEDT

The owner requested continued product improvements before reset. Verified clean HEAD and origin at `2575ad50`, deployment branch filters, six canonical files and all nine billing-pause paths. The [hardening plan](10X_HARDENING.md) records the sequence, scope, test criteria and rollback. Weekly consumption 37%. Keep the prior 08:45 AEDT and usage reserves. No changes to economics, deployments, budgets or authorization. Initial work covers duplicate economic effects and durable private settlement progress.

### Reward payment identity · 07:20 AEDT

Plan verified at `9ff84f76`. Reproduced a Card claim credited again under a different event ID, and repeated Earn credits under aliases after SQLite replay. [Reward accounting](../platform/studio/rewards/README.md) now rejects identifier reuse across inbound credits, Card and Stake payouts, unstaking and the original or derived Earn payment references in either order. Intact histories retain existing hashes and exact retries. Review any conflicting history from original receipts. Unrelated fresh IDs still require trusted reconciliation. Ran 56 focused accounting, custody and community tests and 31 offline Card and claims probes, all passed. No reward formula or historic root changed.

### Local session and access safeguards · 07:20 AEDT

Verified reward checkpoint `23d9a091`. Studio cookies now use the API path and port-specific names. Separate previews retained the correct personal ranks through reloads and independent sign-out. Cookies can still be sent across ports on a shared host. Older Studio sessions require a new sign-in. The whitelist reader now fails promptly with a generic 503 and retry advice for unavailable evidence. Missing or empty lists remain unknown. Request limits and legacy auth are unchanged. Server and access tests 24/24, browser session cases 5/5 on synthetic data. Next, finish durable settlement checkpoints and baseline the existing browser load.

### Durable private settlement review · 07:22 AEDT

Verified `e8fd122e` remotely. [Local review CLI](../platform/studio/settlement/resume/README.md#durable-local-review) protects progress using independently retained hashes and atomic SQLite writes. A fresh process can safely retry an acknowledged page range. Final review checks every file byte. Added explicit lost-initial-reply and empty-witness tests after review. Passed 42/42 settlement tests. The 100,000-wallet drill, including a retry, took 2.84 s across five processes and matched both reference verifiers. The 77,824-byte journal remains local and private. No network activity or release authority. Weekly consumption 39%. Next, optimize the presale calculation and site loads against controlled baselines.

### Exact raise calculation · 07:26 AEDT

Previous checkpoint `01e29294` verified remotely. Passed 95 focused tests, including 800 seeded comparisons, all 40 residues, very large integers and 100,000 bids. Local medians for the calculation alone improved by 10.5–70.3× across the three 100,000-bid distributions. Reproduced the same 782-page fixture manifest and identical full reports through three separate verification paths. See [measurements](10X_HARDENING.md). No changes to allocation policy or enforcement assumptions. Next, cut avoidable downloads and exercise the mobile journeys.

### Wallet privacy and mobile load · 07:30 AEDT

Previous checkpoint `e7515bf7` verified remotely. Hide wallet and personal ranks immediately during sign-out. Keep an opaque retry revision in tab storage when available. Confirmed that retrying a failed cancellation cannot revoke a different sign-in. A hidden session is still valid until revoked or expired. Build individual example modules and precompress immutable public scripts, fonts and styles. Verified GET and HEAD against the build, explicit opt-outs, deep links and recovery after a missing module. Strict build and all 13 asset and browser tests passed. In fresh Chrome 158 mobile contexts, Home went from 777,159 to 477,100 static asset bytes and eligibility from 422,339 to 122,280. No timing inference. Next, surface the two Gate 2 boundaries and reconcile successful-launch payments in the private lab.

### Compare the two close boundaries · 07:32 AEDT

Previous checkpoint `7a0461bb` verified remotely. The presale simulator now compares two exact withdrawals and two regular-sale Card outcomes. The latter keeps 40 SOL deposited but can lose quorum. Separate all withdrawals and the selected wallet’s withdrawal. The revised preview explains that the pinned protocol does not enforce these results. Passed the strict build, 15 focused sale and disclosure tests, compressed asset checks and three browser scenarios covering five widths, keyboard selection, mobile focus links and module recovery. Next, bind successful launch, refunds and vesting observations to the independently reviewed close.

### Successful distribution review · 07:35 AEDT

Previous checkpoint `fa8189b7` verified remotely. Recheck original close digest, exact funding and allocation evidence, observed activation, each excess refund and the cumulative vested amount at each claim. Private aggregate output only. The regular and founding VM cycles each reconciled 970 SOL excess through 10 refunds and 400M tokens through 102 claims. A separate rollback returned 1,090 SOL. Passed 343 core and 67 SDK tests. The full offline VM sweep continues. See [successful distribution review](10X_SETTLEMENT_OPTIONS.md#successful-launch-excess-refunds-and-vesting). Next, improve mobile fee warnings and trim unnecessary sample data on the launch page.

### Mobile fee and data checks · 07:39 AEDT

Previous checkpoint `a5680844` verified remotely. The full VM suite passed 23/23 in 196.1 s. Show fee amount and stopped, unknown or high-fee status beside the mobile control. Reset fee controls and preserve spend and slippage. Confirmed overprecision cannot be truncated into an accepted spend. The new fixed public history response omits 63,226 unnecessary bytes on Memes. Strict build, 12 server tests, all 13 browser and asset checks, plus [six cold Chrome page measurements](10X_HARDENING.md#mobile-load-and-launch-controls) passed. A separate 4199 loopback demonstration uses no eligibility file. The older 4198 process remains untouched. Next, add a browser bundle guard and complete repository checks.

### Review the Studio bundle · 07:42 AEDT

Previous checkpoint `107cf199` verified remotely. The [build guard](10X_HARDENING.md#browser-build-checks) disables automatic client environment values and checks shared and dynamic dependencies, output types and artwork. Normal strict build passed. In-memory tests rejected a private operator module, an optional SDK and unexpected output. A synthetic environment marker was absent. Build asset comparisons passed. Core 344/344, optional SDK 67/67, generated contract consistency passed. The full browser rerun and final preservation checks follow. No release settings changed.

### Hardening handover · 07:43 AEDT

Tested implementation `840d39c8c945074a41652af12758f87d1b803af1` verified on the transition branch, with no push workflow runs or statuses reported. This handover contains documentation only. Core 344/344, SDK 67/67, offline VM 23/23, Studio build and 14/14 asset and browser checks passed. Verified all 502 relative file references, six canonical files and nine billing controls. The original 32 tracked edits and 12 untracked groups remain untouched. The new demonstration on 4199 is loopback only and uses no private list.

The planned hardening pass is complete. Weekly use was 42% at 07:43 AEDT. No reset, paid services, public launch, funding, deployment, ingestion, outreach or merge. The next release work requires new evidence or explicit decisions described above. Keep all release gates closed. On resume check the branch ref and local HEAD again, preserve external evidence and follow the remaining work in priority order.

### Pre-reset work plan · 08:54 AEDT

The owner requested a new improvement pass and production-readiness summary before a planned 09:20 AEDT reset. Start at verified `6128d283873102b5932c7b48f95d1007a4b50ae8`, clean transition tree, 42% weekly usage at 08:52. Finish before 09:20 or the existing consumption thresholds, whichever comes first. Preserve all previous operating and release limits. No reset, paid service, new authority, public endpoint for private data, deployment or network transaction.

1. Recheck official public protocol material for a supported route past Gate 2. Distinguish documentation from executed tests. Preserve approved terms.
2. Let an individual privately check a proposed allocation against a separately retained review root without receiving the full funding ledger. Require complete arithmetic and file verification before generating a receipt, then test precise rates, refunds, withdrawal, odd tree sizes, alteration, recovery and scale. Keep this offline and non-executable.
3. Review stale eligibility and ranking behavior across snapshot changes and tab transitions. Fix demonstrated issues without polling. Verify in the local browser if changed.
4. Recheck combined tests, repository and pause controls. Write a concise production-readiness assessment, ordered decisions and evidence still needed. Push only on the transition branch and verify each checkpoint against GitHub.

### Protocol alternatives · 08:57 AEDT

Plan `aee73e01` verified remotely. Reviewed official Meteora and Metaplex materials. Five tests passed across six [Genesis calculations](10X_SETTLEMENT_OPTIONS.md#reproducible-counterexamples). Four differ, including one lamport of unreimbursed excess with equal bids and 400 SOL routed where only 120 is acceptable. Graduation-relative claims are documented for a Raydium route. No verified replacement for the approved settlement. These comparisons did not execute a new program. Next, verify the private receipts and eligibility transition behavior.

### Single-wallet receipts · 08:59 AEDT

Verified `b5aa278b` against the remote. [Private receipt guide](../platform/studio/settlement/receipts/README.md) covers the reviewer, independent pin and local verifier. Passed all 60 settlement tests. The original 100,000-row manifest hash reproduced with a 32 MiB V8 old-space limit. Separate processes generated and rechecked the root, then issued and verified four receipts of 1,074–1,543 bytes. Issuance took 1.62–1.75 s each and verification 117–135 ms including startup. Root, wallet and exact ordered path must agree. No signing capability, public endpoint or claim authority. Next, exercise bounded batch issuance, independent verification and eligibility transitions.

### Eligibility and ranking continuity · 09:01 AEDT

Verified `20196f9f` remotely. A version change during ranking navigation now invalidates a stale address result without automatically submitting that wallet. Changed snapshots reject old cursors without returning personal ranks. Strict build, 15 asset and browser cases and 13 server tests passed, including a subsequent same-time reconnection control. The local checker only observes changes on an explicit request. Older clients without the optional snapshot key do not receive this protection. No ingestion, polling or hosted service. Next, finish batch and standalone receipt verification and the final integrated checks.

### Independent receipt verification · 09:02 AEDT

Verified `55139fb4` on the remote. The [batch and standalone checks](../platform/studio/settlement/receipts/README.md#batch-issuance) passed 7/7 Node cases and 4/4 Python interoperability cases in each of normal and optimized mode. On 100,000 rows, one review issued 128 individual receipts in 1.844 s. Python checked all 128 against the independent root and compared them to the original amounts. Inputs and outputs remain private. Next, cross-check receipt entitlements against the existing signed local cycle, failed-sale and rollback exercises and document release priorities.

### Candidate protocol checks · 09:08 AEDT

The first payment comparison reproduced a limitation. With otherwise identical funding and amounts, a refund report for a different token mint could be paired with the first sale. Two focused regressions failed before the fix. They now pass after requiring the same original close and in-process reports. A complete VM rerun is in progress.

Next, make the six protocol examples and the two withdrawal boundaries reusable as synthetic inputs for a future provider or escrow review. Export only invented labels, require exact per-wallet outcomes, check the expected data independently, and show that equal totals can conceal incorrect repayments. This is an offline arithmetic screen. Do not approach a provider or authorize transactions.

### Payment reconciliation · 09:11 AEDT

Verified `f5900b99` on the remote. All 360 then-current core tests, 67 SDK tests and the full 23 offline VM exercises passed after the mint fix. Latest VM duration 212.3 s. Three [reconciliation tests](../platform/studio/settlement/receipts/reconcile.test.mjs) include changed recipients, shifted amounts, missing evidence and mismatched mints. The signed failed close, rollback, regular and founding activation compared 341 receipt rows with 365 post-close payments. This excludes the repeated Community continuation. All were synthetic, without custody or finality claims. The [guide](../platform/studio/settlement/receipts/README.md#compare-private-receipts-with-signed-local-payments) explains counts and trust assumptions. Next, checkpoint the candidate comparison separately and finish the release assessment.

### Portable settlement cases · 09:12 AEDT

Verified `ecc787ae` remotely. [Eight cases and the exact file contract](10X_SETTLEMENT_OPTIONS.md#reusable-arithmetic-checks-for-a-candidate) cover 379 wallet rows. The reference check returned zero differences. Replacing only the last two cases with the most recent native VM balances changed all 80 substituted rows and returned exit 1. All six comparison tests, the expanded 366 core tests, 67 SDK tests, the contract generation check and four Python tests in both interpreter modes passed. Browser and asset checks passed 15/15. Six separate cold-load checks passed. No successful candidate, release authorization, new dependency, program deployment, external submission or real payment. Next, complete the production summary and verify branch preservation.

### Independent results and production decision · 09:15 AEDT

The latest application code `d50c536b` was verified against the remote. GitHub reported no associated push workflows or statuses. Added a final test of [all eight books](../platform/studio/settlement/receipts/README.md#check-all-eight-synthetic-books-independently) after the suite run. Python independently calculated the per-wallet amounts, including integer remainders, and checked 379 proofs in both interpreter modes. All matched. Both a fresh local server and the existing 4199 preview returned all pages and samples with execution and signing disabled. File destinations and local heading links were checked. The six canonical and nine pause files are unchanged. The original checkout retains its 32 tracked changes and 12 untracked groups.

**Stop before the owner's 09:20 reset.** The planned local work is complete. Weekly usage was 45% at 09:13 with no secondary value. No banked reset consumed. No deployment, production access change, real funds, outreach, automatic refresh or paid service. [Production remains on hold](10X_PRODUCTION_READINESS.md). First require a candidate capable of enforcing the approved presale. Use the resume prompt above after verifying the final remote branch head.

## Gate 2 investigation · 09:24 AEDT

Owner requested a further pass after reset, preserving approved terms and investigating minimum escrow architecture. Confirmed clean attached checkout and remote head `9222cd1c30c86a0633b9bcd8ae62a55e45d5b413`. Rechecked workflow branch filters, six canonical files and nine billing pauses. The original case suite passed 6/6. Usage tool reported 0% weekly at 09:21 AEDT. Earlier handover times refer to the prior session.

1. Check supported routes against primary sources. Replay all eight cases on the existing pinned native program, separately recording buyer balances, creator receipts and dust.
2. Investigate only the missing controls in an isolated, non-deployable model. Test a compact allocation certificate verified from the escrow's own unique positions in bounded pages. Require exact close-time admission, withdrawability, milestone timing and refund access without an operator-supplied claim list.
3. Exercise invalid proposals, stalled settlement, deadlines, activation, payout conservation and replay. Compare independently generated results with every published wallet and the existing reference across generated books. Quantify scaling and remaining trust assumptions.
4. Update the release decision with reproducible evidence. No deployment, paid service, new keys for live use, external outreach, changes to economics, customer funds, ingestion or authority changes. Keep the production gate closed.

### Compact settlement arithmetic · 09:27 AEDT

Plan `dcf9f0a0` verified remotely. The isolated [proposer](../platform/studio/escrow/propose.mjs) uses an independent binary search and supplies five fields. The [verifier](../platform/studio/escrow/certificate.mjs) checks maximality and exact rounding against the escrow's own positions. Two running sums can determine whether a manual close would clear the minimum. No access, custody or production guarantee. Passed 12 new tests plus nine published and native comparison controls. All 379 published amounts matched. A further 1,024 generated books with exact opening rates matched the Studio reference across 75,720 positions, with 791 successful books and 233 failures. Next, verify native VM evidence and restrict the certificate to a complete frozen position set with holder recovery.

### Native result across every example · 09:31 AEDT

Verified `a2365bba` on GitHub. The [eight native replays](../platform/studio/meteora/eight/README.md) executed 1,392 signed local transactions. The native results differ on 300 of 379 wallet rows in six cases, with 127 claims above 10M. Retained quote includes dust. Entry-only admission in the lost-access case is complemented by the separate signed Core transfer. Independent reruns produced identical bytes. No network submission. The expanded VM suite passed 24/24 in 240.9 s, including the expected mismatches. Next, test recovery and activation in the isolated candidate and verify an additional rounding boundary found during independent review.

### Escrow lifecycle and size rehearsal · 09:36 AEDT

Verified `2220c71a` with the remote. The [isolated model](../platform/studio/escrow/README.md) matched all 379 rows through funding, withdrawal, eligibility, close, excess refunds and 15/30-day claims. The 25 arithmetic and lifecycle tests passed. Independent review found two concrete issues. A valid partial bucket could saturate 40 bids. The old upper bound rejected it, and a focused test reproduced the error before the correction. A transferred unused Card now releases the prior owner's route without permitting a second use of a funded Card. Conflicting, abandoned and expired proposals cannot release principal. Reacquisition and the one-hour example recovery window require policy decisions.

The 100,000-position scale run used 6,250 pages. A hypothetical signed 16-position legacy packet used 776 bytes. The separate-account rent illustration is 18.5136 SOL at 10,000 funded wallets under local defaults, excluding additional accounts and fees. No actual escrow bytecode, paid balance or deployment. Next, verify same-transaction opening, reserve splits and observed payments without changing the approved economics.

### Atomic opening experiment · 09:37 AEDT

Confirmed `d281257e` remotely. [Nine fresh VM fixtures](../platform/studio/meteora/atomic-open/README.md) test a v0 transfer, pool creation, permanent lock and a separate trader's synthetic purchase. An explicit timestamp worked at the named second but failed one second early or late. Null activation used the execution clock at all tested offsets. The 968-byte immediate packet worked at 40, 120 and 400 SOL. A one-unit stricter swap bound rolled back the complete opening except for the transaction fee. Seven successful openings, nine rejected attempts, seven rejected duplicate transactions. No switch to that fee profile or trading policy. Null permits early execution, so the candidate must enforce its own earliest time. Next, verify amounts on signed payments from all eight modeled books.

### Independent VM balance readback · 09:39 AEDT

Verified `b858724f` with the remote. The [signed comparison](../platform/studio/escrow/README.md#signed-wallet-payments) produced the exact published 379 rows in eight fresh VMs. The 629 signed SOL movements and 442 token payments reconcile. All four successful books used a 1,040-byte v0 immediate opening with the four additional reserves segregated. The stricter minimum reverted all four openings except for payer fees. The test driver still chooses the payments. These are local observations, with no on-chain escrow or enforced vesting. The 394 core and 67 SDK cases passed along with generated contract validation, four Python receipt tests and independent example calculations. The offline preflight passed for 26 entries. Next, assess a native vesting alternative and rerun the complete integration suite.

### Native vesting in the opening packet · 09:41 AEDT

Remote `d65efbfd` confirmed. The [fixed-time VM control](../platform/studio/meteora/atomic-vesting/README.md) measured 1,235 bytes originally and 1,225 after verifying and omitting only the already funded creator account's redundant idempotent creation. Five signatures and 22 frozen lookup entries. The exact scheduled second worked. One second early, one second late, short vesting funding and one extra required output unit all restored writable state except payer fees. Claim at launch failed. After one second the beneficiary received 3,858,024,691 base units. Separate exercise with forecast beneficiaries, no assurance of landing at that exact instant or prevention of another authorized packet. The laboratory suite now includes 27 invocations. Next, finish integrated verification and update the production decision.

### Ownership-cut evidence · 09:43 AEDT

Verified `e5c2d77d` remotely. The [additional Core timing control](../platform/studio/escrow/README.md#ownership-at-the-exact-cutoff) signed one transfer, simulated execution one second before the deadline and executed the same bytes one second after it. Both post-accounts were equal. The approved model gives a 40 SOL refund for the first history and a conditional 40 SOL acceptance for the second. This is a standalone control alongside the standard suite. Historical order must be enforced or authenticated. No live asset moved. Next, publish the updated gate findings after final checks.

### Gate 2 handover · 09:45 AEDT

Confirmed tested head `dfd5a9f4` on the remote. The final code includes the 27-case offline lab and the separate signed Card timing exercise. All 27 completed in 290.6 seconds. Core 394/394, SDK 67/67, strict Studio build, 15 asset and browser cases, generated contract check, Python receipt checks and the 379-row independent calculation passed. No failed or skipped suite. The native mismatches, timing failures and rollback results are expected observations inside passing tests. All changed guide headings and relative file targets resolved.

The requested model investigation and local evidence are complete. The approved economics and the original working files are preserved. No deployment, paid services, live funds, outreach, reset or resumption of paused ingestion. Continue with cutoff authenticity and a program-owned prototype under the release constraints in the decision above. Before any funded action require the outstanding independent reviews and explicit authorization.

### Wallet trust plan · 09:59 AEDT

Resumed at verified `c0d1496452e27cd1a34f3a317db3facc33fdc32d`. The owner prioritizes familiar infrastructure and fewer signature requests. Keep the approved economics and the closed execution gate. First keep discovery out of ordinary browsing, explain private sign-in separately, limit address submission and verify the complete reviewed message before wallet handoff. Test cancellation, changed or expired text, public requests and both wallet interfaces on loopback. Then audit the actual signer and fee roles in all eight offline settlement cases. Check documented provider and wallet options against the remaining custody and cutoff requirements. Record trust assumptions, verification limits and the production decision. No real wallet, deployment, funding, paid service, ingestion or new program authority.

### Signed payment audit · 10:01 AEDT

Verified branch plan at `9dc6d9cf`. Reran the [escrow replay](../platform/studio/escrow/README.md#which-wallets-had-to-sign) on the pinned, isolated local VM. 379 rows matched all eight cases. Verified the exact signers, messages and fees of 1,071 wallet transfers. Two buyers also withdrew. No recipient signature or charge on 248 refunds and 442 deliveries. All four unnecessary recipient co-signature variants failed the audit despite successful simulation. A treasury signature is still essential for exits and payouts. No production authorization or custody proof.

### Hosted alternative · 10:11 AEDT

Verified signer checkpoint `be338b10`. Extended the [Genesis comparison](10X_SETTLEMENT_OPTIONS.md#reproducible-counterexamples) to the two withdrawal cases. All 14 focused tests passed, including published hashes, every reference row and exhaustive small inverse-rounding checks. Under the documented assumptions six books differ on SOL alone, covering 260 wallets. Three successful books cannot be matched by any choice of a uniform bucket cap. Even the minimum threshold cannot distinguish the two 40 SOL books. These are mathematical checks, with no Genesis deployment or transaction. No cap, fee or economic rule changed.

### Wallet choice and message review · 10:16 AEDT

After verified `58bd3286`, the Studio now loads wallet adapters only after **My holder rank** and **Show wallets**. The first control requires a ranking. Typed address checks validate locally and omit cookies, including during an existing session. The shared adapter checks the exact five-minute message and the selected account. Tests cover both wallet interfaces using disposable keys and synthetic providers, modified bytes and times, cancellation, expiry, extra results, a changed wallet, and signed-in public lookups. Build checks reject ordinary transaction API references and eager wallet discovery. These checks catch regressions, with no claim of protection against a compromised deployment.

The first local run hit a reserved-word assertion in the warning copy and two new multi-step tests exceeded 30 seconds. Reworded the warning and adjusted their overall test budgets. The final Studio build, 20/20 browser and asset tests, 41/41 existing site tests, site typecheck, generated contract check and all six load budgets passed. Home and Eligibility each loaded one script, 228,127 decoded bytes. The preview uses the existing message format. No real wallet, live endorsement, native SIWS validation or deposit signing was tested.

### Core cutoff and recovery · 10:17 AEDT

Verified site checkpoint `0e06cba1`. The [pinned Core lab](../platform/studio/escrow/README.md#core-listener-availability) refused each valid-scope listener registration. The supported Oracle control allowed transfer and burn with an additional read-only account. It recorded no history. The model now requires a separate cutoff observation per Card route with remaining principal. A conflict, missing observation or burn cannot authorize payout. Incomplete evidence leads to full refunds at expiry. The lab supplies the observations and cannot authenticate them. The 400 core tests, 67 SDK checks and expanded 29-case offline VM run passed. Next check continuing utility even when a Card stays in the same wallet.

### Continuing Card activity · 10:20 AEDT

After verified `8753524d`, a review identified same-owner loss of utility. Bound the local Card evidence to collection, immutable anchors, Level and the current launch index. [Coverage](../platform/studio/escrow/README.md#missing-cutoff-evidence) includes stale mixed indices, changed utility, lost top-ups, retained exits and unresolved reinstatement. Replayed all three escrow VM exercises after the change. All eight wallet results remain exact, identical later Core accounts still imply different settlements, and the Oracle still leaves no journal. The new evidence fields do not authenticate themselves. Verified 403 core tests, 67 SDK checks, synthetic scaling through 100,000 positions with no unpaid balance, and Python receipt and eight-book checks in both modes.

### Handover after wallet review · 10:21 AEDT

Tested code `3e7d00c1068f194bf2247b2631eccd88bad02d3a` verified on the remote branch. No GitHub push run or commit status appeared. The documentation now separates user approval, provider identity, signer authority and enforceable recovery. Production remains on hold. The least dependent path for another local custody exercise is the curated founding book, with no requirement for Card-based entry. It still needs all original settlement rules, verifiable close conditions, a buyer-controlled exit and a safe launch or unwind. No economic change or program deployment approved.

Confirmed six pages, three samples and closed transaction flags on 4199 and a fresh isolated server. Checked 633 file references and 40 local heading links in the changed guides. The six canonical files and all nine pause paths still match their pins. The earlier foundation checkout retains 32 tracked changes and 12 untracked groups. No deployment, real wallet, paid service, live funds, contact, ingestion, hosting or authority change.

### Meteora first, minimal customization · 15:25 AEDT

Resumed the clean verified branch at `b60227fb22df5b28cc96091f9a7cb4a103e9e4c2`. The owner favors established infrastructure where possible and selective differentiation where justified. Test documented multi-registry refund rules against all eight books. Rehearse the direct buyer path without the creator, including missed opening and refund boundaries. If necessary, limit the custom experiment to a disposable, local-only proof of buyer recovery and the founding cutoff, using a verified isolated build toolchain if available. Compare the benefits and new trust assumptions with the native controls before proposing further work.

Retain approved caps, pricing, liquidity, admission and refunds. Keep the wallet-free public path. No production program, outside deployment, operational authority changes, real assets, paid services, outreach, hosted jobs or new client signing capability. Audit any candidate separately before considering use.

### Native custody boundary · 15:30 AEDT

Verified plan at `b39f04c6`. The [registry comparison](../platform/studio/meteora/eight/README.md#can-multiple-registries-solve-the-mismatch) and earlier controls passed 14 focused tests. Splitting deposits cannot supply the 50 missing refunds even with ideal per-book targets on the four approved successes. [Direct buyer replay](../platform/studio/meteora/eight/README.md#exit-with-no-operator) verified 753 buyer-only attempts across all 379 rows. No pool was required for token release. 119 diagnostic refund calls succeeded for zero value. The SDK and preset program still disagree with six approved books. Keep the shared liquidity layer and investigate a narrowly scoped local recovery experiment.

### Verify the native liquidity layer · 15:37 AEDT

Started from verified `42335b9061096352ac1fbc3480cdfc6e67cdf569`. All 31 cases in `node platform/studio/vm-check.mjs --full` passed offline, including buyer-only Presale exits and [DAMM v2 event reconciliation](../platform/studio/meteora/liquidity-proof/README.md). In a separate cooperative 120 SOL simulation, six decoded events matched signed transactions and measured state, eight altered examples failed and the LP collected 360,120,531 lamports with one remaining in the vault. This supports reusing the native pool, lock and fee machinery. It cannot compel the creator to use the intended path or establish a deployed identity. Keep the fee endpoint and integration unapproved.

### Recovery without an operator · 15:42 AEDT

Verified `04b86ce032f7ffa76e5fdde7b4cdb611c4ef3a4d` before this checkpoint. The [custom Rust experiment](../platform/studio/escrow/recovery/README.md) now exists as local-only smart contract code. Two fresh, path-remapped offline builds produced identical bytes. No installation outside ignored local storage. Signature-verified LiteSVM returned 9,498,999,999,999 lamports of simulated principal to 379 buyers in each of two no-opening runs, once with buyer signatures and once with sponsor signatures. Each buyer can recover without an operator, including a year late. No custom program has been deployed or linked to Studio.

The fixed founding test makes seven of eight minimum decisions correctly. It lacks Card history for the regular lostAccess case. It implements no successful settlement or release. Preserve the independent full-settlement controls, including exact cap and deadline behavior. Next test a read-only native refund preview against the observed balance changes before proposing any signing flow. No launch terms changed.

### Read-only refund checks · 15:46 AEDT

Started at verified `afe4e50c00f51677e1d67a2a0cba5772dcf84158`. The [offline preview](../platform/studio/meteora/eight/README.md#read-only-refund-preview) reads the native sale and one position before a diagnostic transaction. It matched 379 amounts and associated costs using this VM's fee. Of 119 zero payments, 79 wallets were owed 118 SOL of simulated principal under the approved rules. Among positive payments, 40 correct refunds had incorrect token units. Preserve both checks. Suppress zero-value requests and expose discrepancies separately. This is a lab diagnostic with no wallet integration. Core 409/409, SDK 67/67, generation check and both Python receipt suites passed in normal and optimized modes. Full offline replay in progress.

### Handover after native liquidity and recovery checks · 15:49 AEDT

Tested code `ae93d53cce757c819a18a133772166f3ce212676` matches the remote branch before this documentation checkpoint. No push workflow runs or commit statuses were reported for the tested code. The final 31/31 offline exercises passed in 288.4 seconds. The recovery runner separately rejected an unrecognized image, optimized Python and alternative command-line options. Checked 681 relative links, including 83 sections, in 59 guides. All six approved documents and the nine billing-pause paths match their pins. The original checkout still has 32 tracked edits and 12 untracked groups.

Prefer the native liquidity layer and keep all buyer transaction flows disabled. Next prove a verifiable founding close and exact allocation against a frozen book, retain independent refunds and resolve regular Card eligibility. Before release require a single constrained route to the locked pool, all eight settlements and independent review. No deployment, live user transaction, paid service, hosting change, refresh job, outreach, authority change or economic change.

### Devnet scope and plan · 16:25 AEDT

Resumed verified `fe3ca4abcb6e065d0a8b44c6b7f22ec1adefbbd9`. The owner now explicitly authorizes a separate agent-created Devnet wallet, free faucet funds and end-to-end Devnet tests. Keep every operation pinned to Devnet. No real funds, existing wallets, production activation, paid endpoints, credential sharing or unrelated operational changes. Use only disposable test assets. Keep the expired Rust experiment isolated and avoid exposing any public deposit path.

First verify official cluster identity and free funding availability. Isolate test keys locally and retain only public evidence. Reconcile each signature, finality, accounts, exact costs and failures before advancing. Exercise supported native token, refund and liquidity paths, retaining the original eight reference settlements separately from any scaled mechanical rehearsal. Extend the independent recovery tests with randomized transaction histories and interleaved refunds. Require evidence at each layer, document gaps honestly and keep every real-money gate closed.

### Expanded independent recovery proof · 16:29 AEDT

Verified `7dc2e0f7bf3c4920c6c784048a0dad035765bdd3`. The integrated [property checks](../platform/studio/escrow/recovery/PROPERTIES.md) passed against two byte-identical builds. Across 38 book runs, 216 ordered triples and a zero-balance recipient, 11,748 synthetic transactions succeeded and 2,485 rejections preserved accounted principal. 1,117 positive positions recovered in each fee-payer mode. These are deterministic LiteSVM observations of expired code only. They establish neither an audit nor safe real-money custody.

An isolated agent-created test wallet received 0.1 Devnet SOL through an address-only faucet, verified at finalized slot 532517599. No real funds or existing account used. Next record funded transactions independently from these VM results.

### First landed Devnet lifecycle · 16:38 AEDT

Resumed from `a4a0c25f3f08492855e61adca9735fdd00558e8c`. [Public receipts](../platform/studio/devnet/proof.json) verified independently using [audit.py](../platform/studio/devnet/audit.py) for the first nine finalized transactions including the free 0.1 Devnet SOL faucet receipt. One fixed-supply mint was fully burned and its account closed. Additional issuance and overburn were rejected in signed simulations. A second test mint opened a scaled native DAMM v2 pool. Initialization and permanent lock shared a transaction at 532519152. A separate synthetic trader bought and sold. The creator claimed 410 of 411 lamports of LP fees at 532519733. The 5,000 lamport claim cost exceeds the earnings. Use it as a diagnostic only. The clock used an unapproved ten-step fee hypothesis. No custom deployment, presale enforcement or production authority is implied.

### Native failed sale and public verification · 16:49 AEDT

Verified `b9759d63666d264cd5e8708c925cd26e86c507ef`. [The buyer](../platform/studio/meteora/devnet-refund/AUDIT.md) signed its own deposit, a 50,000-lamport withdrawal and the remaining 200,000-lamport refund. The buyer held 250,000 backed wSOL lamports and the vault held zero. Fees and account funding were separate. Early and duplicate refund attempts failed in simulation only. Rechecked the seven historical messages and the finalized state at slot 532522493. [The independent DAMM reader](../platform/studio/meteora/devnet-pool/AUDIT.md) also reconstructs the earlier pool opening, lock, swaps and claim. Two expendable test identities returned unused native fee funds to the sponsor without touching recovered wSOL. All 18 receipts reconciled to 69,467,060 remaining payer lamports. Added bounded backoff for rate-limited read-only history checks. No automated sends or deposits were enabled in the application.

Next exercise the native exact-floor profile on Devnet under a single sponsor with 40 synthetic signers. Continue to distinguish that cooperative example from the eight approved books and independent custody enforcement.

### Native success control and rollback · 16:49 AEDT

Verified `1e2c845df78520f47079fe94813d506ea5baaf7a`. The [success fixture](../platform/studio/meteora/devnet-success/README.md) passed 157 signed local transactions including both failure controls. A one-unit lock mismatch rolled back the whole opening. Delaying activation by seven seconds left vesting anchored to the deadline. All 40 buyers received full simulated allocations at day 30. A separate book one lamport below the threshold returned every principal, including a delayed recovery without the creator. The actual 26-step controller passed [its local rehearsal](../platform/studio/devnet/dryrun.py) twice without replaying a completed step. A single sponsor provided all test value. The scaled public Devnet run is under way. This control depends on a cooperative creator.

### Independent arithmetic model · 16:51 AEDT

Verified `47cea4a796b4658686a1dc21a2d3a9a41aea81dd`. The [source-pinned Z3 model](../platform/studio/escrow/recovery/ARITHMETIC.md) passed 29 conditional claims with satisfiable premises and seven witness controls. A one-lamport underpayment breaks conservation. The proof assumes uniquely bound valid state, checked atomic transfers, an advancing clock, independent fee funding and sufficient recipient headroom. The model and the two-build signed VM tests provide different evidence. Neither establishes Rust or compiled equivalence, successful launch settlement or safe custody. The expired recovery-only program remains local.

### Same-mint continuation · 16:55 AEDT

Verified `a653188c30f5dbc173168641e0884cd484f36b73`. [The controller](../platform/studio/devnet/dryrun.py) passed 31 synthetic transactions in LiteSVM, including restarts before and after the five added steps. Three fresh accounts received 100 million tokens for Cards, 50 million for Stake and 50 million for Earn in one 564-byte transaction. The issuer retained zero. A one-base-unit shortfall on the final leg rolled back all three transfers, as did a repeated allocation. The generated reserve accounts demonstrate funding only. No distribution schedule, recipient control or enforceable beneficiary rights follow from this example.

All 40 sponsored commitments have now finalized on Devnet in 14 transactions, through slot 532523616. [The fixed additional profile](../platform/studio/devnet/finish.py) will operate only after a verified opening and a vested claim. No payments use real assets. Core, SDK and the separate custom recovery checks passed again.

### Public native opening and clock failure · 17:04 AEDT

Verified `a0e5a7f26e46c3905d440277a05165d5ccd7f4c7`. [All 26 signed messages](../platform/studio/meteora/devnet-success/AUDIT.md) passed independent reconstruction. The 44 public receipts through the first claim include the earlier faucet, supply, pool and failed sale. The 40 synthetic buyers committed 0.01 Devnet SOL total. A single 1,197-byte withdrawal, pool initialization and permanent lock finalized at 532525858. The [first vested claim](10X_ESCROW_DESIGN.md#real-devnet-timing-observation) proved 14 seconds of early vesting, despite correct routing into the pool. Verified all 40 escrows and the locked position at 532526323. The sponsor had 9,011,335 lamports before the separate continuation. No changes to approved economics or production controls.

### Public receipts through same-mint trading · 17:06 AEDT

Verified `ff2d63deac3078beb5dc7c711b6a1e576cdcb926`. The [49-transaction evidence pack](../platform/studio/devnet/README.md) covers 107 signatures and 535,000 lamports of fees including the faucet receipt. The issuer allocated the remaining 200 million tokens into three distinct lab accounts, leaving zero. The new trader bought and sold on the original sale pool. The LP earned 410 lamports on collection, less than the network fee. Final sponsor balance reconciled to 5,487,795 lamports. All eight [archive tests](../platform/studio/devnet/test_evidence.py) passed, including alterations of every secondary signature on the 26-step linked book. A fresh public RPC read matched every archived message and selected metadata. The original lock persisted and the new pool balances still matched at slot 532526997.

The signature archive can be checked without a wallet or network. Historical execution, account state and finality depend on public RPC data. The earlier adverse simulations have no transaction IDs. These isolated runs did not authorize production activity or prove security of a custom program.

### Devnet handover · 17:08 AEDT

Verified `8da1f3186672bf08843a84f14f36667715c8f3b7` against GitHub. GitHub returned no workflow runs or combined statuses for this push. Local checks passed for generated contracts, 409 core tests, 67 SDK probes, 31 offline VM exercises, the isolated recovery rebuild and properties, the arithmetic model, both new native success controls, the reserve rollback test and the public archive suite. The fresh public response matched 49 archived records and all four current account checks. No sender, waiting controller or automated task remains active. The six approved source paths and nine Cloudflare billing-pause paths matched the earlier pins.

Keep existing user wallets and the site disconnected from these experiments. The next acceptance test is zero refund and token discrepancies across the eight approved books under enforced custody, activation and recovery. A cooperative opening alone cannot meet it. The test wallet has 5,487,795 native Devnet lamports left. The example Core Candy Machine alone previously required 46,138,850 lamports for account funding. Public Card minting, the full vesting period and beneficiary distributions remain outside this funded proof. No automatic faucet retries or paid infrastructure.

### New-chat handover · 17:24 AEDT

Verified local and remote `afb87501b3296e2ce979abc6e6f81fb96118b7d8` before this documentation update. The [new-chat starting point](10X_HANDOVER.md) separates the completed native Devnet rehearsal from the unresolved custody and timing requirements. It identifies the active worktree and the original planning snapshot. Rechecked all six approved source paths and nine pause files, ran 41 focused settlement tests and verified the 49 archived transactions plus eight evidence tests offline. No application changes, wallet access or new transactions.
