# 10X overnight handover · 13 December 2026 Sydney

- Branch `work/10x-monthly-meme-studio` at `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`, attached to the task. Use this checkout only.
- Base `origin/work/10x-prd-foundation` at `0ca1850fa78018b28e21b81b57499392bd0d543f`. Original at `C:\Users\ichri\Documents\Codex\10x` has 32 tracked modifications and many untracked QA files, artwork and local databases. Left intact. No active app-local Node host or connector found. Latest local QA instructions point to port 4182. No tunnel changes.
- Canonical `origin/docs/10x-meme-2026-12-10` at `7b76a36145f30e968559d2161c154c3665d8603a`. Read all six documents. Staged exact blobs only, verified with git diff against pin. D24–D37 govern conflicts.
- GitHub deploy.yml runs on main, deploy-web on main/dev with paths, Tabs on version tags, platform push checks only on old foundation, other jobs scoped or manual. Production runbook assigns Pages to Actions. No local push hook, branch deployment configuration or status check on documentation head found. Explicit branch-only pushes, no tags, PR, merge, deployment or service changes. Verify via `git ls-remote origin refs/heads/work/10x-monthly-meme-studio`.
- Account tool get_usage_limits reported weekly 0% used at 00:40 AEDT, secondary unavailable. Check at milestones, keep 5% completion and 2% stop reserves. No reset, purchases or paid calls. Finish before 08:45 AEDT.
- [Transition plan](10X_TRANSITION_PLAN.md) preceded implementation. [Verification log through 03:56](10X_OVERNIGHT_LOG.md) includes commands, results, limitations, corrections and checkpoint trail. Earlier checkpoints are historical. Run `git log -1 --oneline` and compare the remote before resuming.
- **Latest tested code** [51c54c3e6c668043a8afa63f296986dafa749282](https://github.com/chrisjacob/warplets-api/commit/51c54c3e6c668043a8afa63f296986dafa749282), 91 commits from the base. The following handover is documentation only. [Remote branch](https://github.com/chrisjacob/warplets-api/tree/work/10x-monthly-meme-studio). The GitHub connector reported no push workflow runs or statuses for the tested code. At handover `git rev-parse HEAD` and the remote branch ref must agree.
- **Stopped after the safe overnight scope.** Weekly consumption 34% at 04:01 AEDT, no second limit reported. No reset. The remaining release work needs funded network evidence, economic and custody decisions, permissions or independent review. Do not extend local test results to a claim of production readiness.

## Start here

The [studio](http://127.0.0.1:4198/) uses a loopback-only process. The machine may close it when this session ends. The [runbook](../platform/studio/README.md) covers installation and testing. If the preview has stopped, start it from this checkout with `node platform/studio/server.mjs 4198`. Stop only that process. The separate historical preview and Cloudflare tunnel were left alone.

1. [Eligibility](http://127.0.0.1:4198/eligibility) supports an optional signed login and a public exact-address check. No real list attached. Unknown is deliberate. [Private import](../platform/studio/access/README.md) includes reviewed expansion, cohort labels, deduplication, evidence and exclusions. Founding can exceed 10,000. Regular launches still target 10,000 combined. Eligibility is separate from acquisition. Announcement consent and unsubscribe use synthetic inputs, with no delivery. Neither Meteora nor any marketplace partnership is assumed.
2. [Memes](http://127.0.0.1:4198/memes#presale) exposes current and peak demand, caps, refunds and activation-timed vesting. Try the 39 large wallets plus a 2 SOL commitment and 1 SOL withdrawal. Compare a one-lamport larger withdrawal. [Trading](http://127.0.0.1:4198/memes#trading) defaults to normal 1% mode. Manual high-fee review, expiry, minimum output and late confirmations are simulations. [Private operator](../platform/studio/operators/README.md) and [founding flow](../platform/studio/operators/founding.md) use isolated journals.
3. [Cards](http://127.0.0.1:4198/cards#pair-history) shows two upgrade outcomes, launch-index ageing and current-owner claims. [Stake](http://127.0.0.1:4198/stake#stake-practice) exercises vested claims, partial and full exits and idle intervals. [Earn](http://127.0.0.1:4198/earn#example) shows cross-token awards, a technical correction and exclusions. No real contribution, valuation or payout is implied.
4. Read the [gate report](10X_LAUNCH_GATES.md) before making release decisions. The [evidence register](10X_PROTOCOL_EVIDENCE.md) links provider sources, program versions, adverse cases and recovery limits. The full [same-mint campaign](../platform/studio/activation/community/README.md) and [Card claim VM](../platform/studio/claims/batch/vm/README.md) are separate. Never attach keys or point the local tools at production.

## Verification at handover

| Scope | Command and result |
| --- | --- |
| Studio | `node platform/studio/check.mjs core` 304/304. `node platform/studio/check.mjs probes` 65/65. Zero skipped. |
| Pinned program exercises | `node platform/studio/vm-check.mjs --check` ready. `node platform/studio/vm-check.mjs --full` 19/19 in 224.6 s on the prepared local lab. No network transactions. See [prerequisites](../platform/studio/VM_CHECKS.md). |
| UI | `pnpm --dir platform/site build:studio` passed strict TypeScript and Vite. `pnpm --dir platform/site test:studio` 6/6, 320–1440 px. Loopback GET checks returned 200 for six pages and two examples, 404 for financial, administration and historical routes. Status showed execution and signing off. |
| Earlier regression cuts | From platform, `node scripts/test-reference.mjs` passed 1,512/1,512 without skips in 2,466 s. `node contracts/generate.mjs --check` and `node earn/recovery-drill.mjs` exited 0. The earlier site build and 41 tests passed. Auth/API/compatibility 29/29 and refresh-pause suites 7/7. Later studio changes were verified separately. The suites overlap. |
| Scale and recovery | 100,000-wallet settlement verification, 9,100 constructed launch attempts, 70,000 synthetic Earn entries across 90,007 events, 10,000 historical Card positions. Local rehearsals only. These are not production throughput or cost estimates. |
| Deployment and preservation | No deployments, merges, mainnet actions, paid services, outreach or jobs. All nine pause files match `83e6248c129de727068ad51a445e15531054cb74`. Keep Network and Stonklets refresh paused on every path. Keep app-local out of production. No 10X hosting changes. Maintain the account-wide monthly total below US$10 including fixed fees. |
| Repository checks | Six canonical files byte-identical. The only base diff whitespace findings are original trailing spaces at DECISIONS lines 42 and 51 and FUTURE_IDEAS line 25. Excluding those two pinned files, diff check passes. All 423 relative file links across 45 reference documents resolved. No tracked local program binaries, key files, local databases or build output. Original checkout still has its 32 tracked edits and 12 untracked groups. |

## Remaining work in priority order

1. **Presale enforcement.** Native Meteora accepted 400 simulated SOL when the approved calculation accepted 120. A single funded wallet could take the entire sale. Continuing eligibility, manual early close and refund guarantees are unverified. Keep the approved cap and 40-wallet rule. Review the [alternatives](10X_SETTLEMENT_OPTIONS.md) and require an enforceable candidate before real deposits. The fixed US$100 fallback changes economics. Do not select it silently.
2. **Custody and tradability.** Resolve the [fee schedule](../platform/studio/meteora/schedule/README.md), vesting start and delayed execution limits. Require safe recovery and a holder-controlled exit path. The signed rehearsal verifies both parties but cannot stop a vault paying twice. Require independent root and proof availability, funding and rent analysis. Resolve draw commitment, reveal failure and paired upgrade payment before launch.
3. **Funded Devnet replay.** There are no landed Devnet signatures. Program and rent reads succeeded. The isolated, unfunded simulation did not land. One faucet request returned HTTP 410. Resume only with an authorized isolated test funding source. Reconfirm cluster, program versions, authorities and balances. Record successful and adverse signatures, finality, decoded state and recovery. No automatic faucet retries.
4. **Provider and approval gates.** Keep X incentives off. Verify permitted Farcaster use, marketplace support and royalties, live oracle provenance and price quality, blind scoring with approved model budget, retention and privacy. The local price limits, illustrative upgrade conversion, assumed schedule, holder substitution rules and synthetic scores are not approved production terms. Independent security and Australian regulatory review plus explicit owner approval are mandatory before accepting funds or public launch.

## Resume after reset

> Continue only on work/10x-monthly-meme-studio in the attached Windows worktree. Read docs/10X_OVERNIGHT_PROGRESS.md and docs/10X_LAUNCH_GATES.md, verify HEAD against origin and inspect the working tree. Recheck account usage and the six canonical files. Reproduce the relevant local suites, then tackle the first unresolved enforcement gate with new evidence or authorized decisions. Preserve all pause controls, budgets, launch gates and user work. No production, real funds, paid calls, outreach or reset. Commit, push and verify only this branch after each tested milestone.

Handover prepared at 04:02 AEDT. Latest tested code and all earlier milestones verified on the remote transition branch. The short prompt above is for a manually resumed session only.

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

Verified `9d0a84eb` remotely. [Two signed Core and Presale comparisons](../platform/studio/meteora/eligibility/README.md) reproduced the change from 40 qualifying wallets to 39 with the same net book. The original Card buyer still received 10M tokens and the native creator 40 SOL. A separate simulated top-up also succeeded after transfer. Studio requires full refunds. The holder snapshot, Card level and price remain synthetic. Rechecked the one-lamport scenarios after sharing the SDK withdrawal builder. Browser 6/6, core 315/315, SDK 67/67, prior full VM 22/22 and both new scenarios passed individually. The expanded 23-case VM suite is running. Next, verify the final suite, preservation, links and remote state. No economic change or funded release authorized.
