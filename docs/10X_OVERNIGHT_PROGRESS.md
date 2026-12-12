# 10X overnight handover · 13 December 2026 Sydney

- Branch `work/10x-monthly-meme-studio` at `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`, attached to the task. Use this checkout only.
- Base `origin/work/10x-prd-foundation` at `0ca1850fa78018b28e21b81b57499392bd0d543f`. Original at `C:\Users\ichri\Documents\Codex\10x` has 32 tracked modifications and many untracked QA files, artwork and local databases. Left intact. No active app-local Node host or connector found. Latest local QA instructions point to port 4182. No tunnel changes.
- Canonical `origin/docs/10x-meme-2026-12-10` at `7b76a36145f30e968559d2161c154c3665d8603a`. Read all six documents. Staged exact blobs only, verified with git diff against pin. D24–D37 govern conflicts.
- GitHub deploy.yml runs on main, deploy-web on main/dev with paths, Tabs on version tags, platform push checks only on old foundation, other jobs scoped or manual. Production runbook assigns Pages to Actions. No local push hook, branch deployment configuration or status check on documentation head found. Explicit branch-only pushes, no tags, PR, merge, deployment or service changes. Verify via `git ls-remote origin refs/heads/work/10x-monthly-meme-studio`.
- Account tool get_usage_limits reported weekly 0% used at 00:40 AEDT, secondary unavailable. Check at milestones, keep 5% completion and 2% stop reserves. No reset, purchases or paid calls. Finish before 08:45 AEDT.
- [Transition plan](10X_TRANSITION_PLAN.md) preceded implementation. [Verification log through 03:12](10X_OVERNIGHT_LOG.md) includes commands, results, limitations, corrections and checkpoint trail. Earlier checkpoints are historical. Run `git log -1 --oneline` and compare the remote before resuming.
- **Verified implementation** at `d2d0850ff42aee550f8b903b08f0dbcdb95daf40` on origin. Both sale types bind a signed synthetic opening price, access history, independently verified allocations, pinned activation and 30-day vesting. Later entries below supersede earlier checkpoints. Weekly usage 28% at 03:13, no secondary reading.
- **Integrated verification** at this cut. `node platform/studio/check.mjs` passed 279/279. `node platform/studio/check.mjs probes` passed 57/57. Strict studio TypeScript + Vite and browser tests passed 4/4 from 320 to 1440 pixels. GitHub recorded no push workflow or status for this head.
- **Current work** includes signed local multi-Card payout and ownership replay, interactive Stake, late purchase confirmation and protection against inconsistent vesting data. See the [gate report](10X_LAUNCH_GATES.md) for the decision list, exact blockers and recovery plan. Keep all live controls off.
- **Reference regression** completed. From platform, `node scripts/test-reference.mjs` passed 1,512 tests, no skips, 2,466 s (suite discovered around 01:32). `node contracts/generate.mjs --check` and `node earn/recovery-drill.mjs` exited 0. The synthetic outage drill held, restored private history, reproduced pending work and preserved public claims without private posts. Later studio additions run separately.
- **Delivered locally** — [studio and commands](../platform/studio/README.md), [access](../platform/studio/access/README.md), [operator](../platform/studio/operators/README.md), [fee lab](../platform/studio/launch/README.md). Reuses original artwork and authentication in an isolated build. Private fixtures, application models and VM observations cannot move funds. Superseded release paths remain separate. Network / Stonklets stay paused.
- **Decisions and blockers** — [protocol register](10X_PROTOCOL_EVIDENCE.md). Keep approved economics. Native Meteora cannot enforce them as tested. No distribution partner or provider agreement. No live acquisition. No funded devnet transaction. No production authority. Independent security and Australian regulatory review plus owner approval still required.


## Latest checks

### Launch evidence · 03:15

d2d0850f verified remotely. Condensed prior entries into the [log](10X_OVERNIGHT_LOG.md). [Gate report](10X_LAUNCH_GATES.md) covers all six gates, source pins, Devnet limitations and rollback. Checked 250 relative file links across 10X documents, no missing targets. Next verify versioned multi-Card payouts and the proof-to-attribute path. Earn media validation and a connected Card lifecycle demonstration remain local work.

### First-time Card claims · 03:16

d8ddab92 verified remotely. [Versioned claims](../platform/studio/claims/batch/vm/README.md) passed all four VM modes. Repeated full signed v0 run, 1,198 bytes with recipient creation and compute settings, 101 accounts created and 1,900 reused. Invalid proof rolled back account creation. Keep claim rent, permanent proof availability, wallet support and independently pinned table state open. Next connect post-upgrade balances to the Card archive.

### Earn image evidence · 03:19

41a2365b verified remotely. The [offline builder](../platform/studio/earn/README.md#private-image-evidence) now rejects a signature alone, metadata, animation, trailing data, overexpansion and malformed fixtures before dispatch. Targeted Earn, dispatch and integrity suites passed 55/55. Only synthetic bounded RGB8 PNG supported. Provider images, independent processing, privacy, moderation, permission and pricing remain open. Zero model calls. Weekly usage 29%. Next check paired histories and new funding across roster changes.

### Pair histories · 03:20

6445a72a verified remotely. [Two completed outcomes](http://127.0.0.1:4198/cards#pair-history) run on independent copies of the archive. The same 2X Level can be active or inactive at different launch ages. Both examples preserve existing amounts and settle two currencies to the buyer. Synthetic, read-only. `node --test platform/studio/history.test.mjs platform/studio/server.test.mjs` passed 14/14. Studio build and browser tests 4/4 passed, checked 390 and 1440 captures and rebuilt after a caption clarification. Next verify the private upgrade packet and new roster funding hold.

### Draw and payment evidence · 03:22

6383b613 verified remotely. [Paid mint and pair](../platform/studio/cards/probes/README.md) signed VM runs, original 1,000 mints and 35 targeted tests passed. Repeated proof-bound updates used 445 and 706 bytes. A forced journal failure recovered against the same paid observation. Rejected reveal still leaves a paid mint. Upgrade conversion, live entropy, authority and durable receipt retention remain unresolved. Next extend the successful founding lifecycle into Stake, Earn and unused reserve reconciliation on that same local mint.

### Full-term book · 03:24

ac518d73 verified remotely. [Founding campaign](../platform/studio/activation/community/README.md) recovers the combined journal and reconciles the entire issue including empty Card and Stake intervals and all Earn weeks. Three reference tests pass with a one-second settlement boundary and tampered history failures. No price, model or platform calls. Weekly usage 30%. Next project actual signed VM checks from the same issuer and verify the recovery and rollover changes.

### Shared token verification · 03:27

c75631d6 verified remotely. Signed SPL transfer verification now independently checks payer, program and account permissions, mint state and exact debit/credit. Stake tests 7/7. Existing stake VM reconciled 18 observations, with one rounding atom and interrupted-write recovery. Neither local verification nor successful signature validation establishes custody. Next validate the ten-collection funding reference and the full campaign.

### Changing Card inventory · 03:27

2cd40f52 verified remotely. [Roster projection](../platform/studio/claims/batch/roster/README.md) prevents a fresh fixed ledger from being used to reissue historical funding. Fixed and variable batch tests passed 11/11 including 10,000 historical positions across ten roots, delayed admission and recovery of a partially registered cut. Signed single-collection v0 compatibility passed 2,001 payouts. The variable ledger is in memory. Trust pins and funding are external. Next checkpoint the successful same-mint campaign and review the main integration risks.

### Signed full-term campaign · 03:29

7fbaac29 verified remotely. [Same mint](../platform/studio/activation/community/README.md) passed `activation/cycle.py --community` and all three ordinary cases. 44 weeks, 100 paid wallets, Stake and Earn transfers, two exits and three aggregate burns. Final supply 802,152,473,057,073,466 atoms. Independently computed exact awards and early exit values pinned. Campaign and activation tests 10/10. Empty Card pool, synthetic price and score, ordinary signers and no real finality. Weekly usage 31%. Next isolate the repeated VM setup and run integrated offline verification.

### Individual vested balances and named reserves · 03:36

66352922 verified remotely. Independent arithmetic confirmed both early and late Earn outcomes. Bound the three distinct authorities in both the initial close and vested history. Reject relabeling equal Stake and Earn accounts. The signed campaign checks all other 99 wallets individually against the latest vesting receipt before and after each step. Activation and community tests passed 11/11. Both ordinary `cycle.py` sale types, rollback and `cycle.py --community` passed locally with the same final totals. Weekly usage 31%. Next complete the unified offline verification, improve holder recovery and preserve Card funding through interrupted local sessions.

### Repeatable VM verification · 03:38

fb57e1cd verified remotely. [Offline runner](../platform/studio/VM_CHECKS.md) checks installed pins before executing a fixed list of local cases. Removed unrelated scenario execution at import. `node platform/studio/vm-check.mjs --check` passed, unrecognized flags rejected. `node platform/studio/vm-check.mjs --full` passed all 19 local exercises in 179.1 s, including the explicit original baseline, signed sale, award and burn cycles, both 1,000-Card paths, schedule and vesting depth 14. No RPC, funding or publishing. Weekly use 32%. Next connect the recovering Card journal to the VM receipts.

### Holder access and onboarding · 03:42

379a5f7d verified remotely. Added [eligibility](http://127.0.0.1:4198/eligibility) rules, score tiers and a manual retry with private rank clearing, plus separate proposed founding mint and failed regular sale disclosures. `pnpm --dir platform/site build:studio` passed. `pnpm --dir platform/site test:studio` passed 6/6 across five widths, including an unavailable first load, throttled next page, revoked session and unranked wallet. No quota changes, subscriber delivery, polling or real list. Weekly usage 32%. Next complete the journal verification and review remaining delivery gaps.

### Card journal and payout recovery · 03:44

292973e9 verified remotely. [Card journal](../platform/studio/claims/batch/roster/README.md) restores the exact remaining distribution after two file closes, a transfer and a buyer payout. Conflicting batches roll back. A lost reply requires independently checked rows beyond the prior pin. Batch tests passed 14/14 and recovery rerun 3/3. Signed legacy and v0 VM runs each rebuilt 3,008 observations and reconciled 2,001 payouts, 689,114,278,089 base units, 101 recipients, zero unpaid. The stricter lost-acknowledgement path passed the three-Card and full legacy reruns, full suite still running. Single-collection signed evidence, synthetic multi-collection inputs, no live proof service. Next test explicit member consent for principal and reward withdrawals while retaining the custody blocker.

### Beneficiary consent · 03:46

f864f2f3 verified remotely. Full VM suite with lost acknowledgement recovery passed 19/19 (215.5 s). [Stake](10X_STAKE_EVIDENCE.md) and the [founding continuation](../platform/studio/activation/community/README.md) now require both signatures on local principal and reward exits. Twelve targeted tests passed. Repeated both affected VMs, ten 375-byte exits and claims plus four on the original founding mint. Unilateral excess transfers and both unilateral and cosigned duplicate payouts still simulated successfully outside the book. Consent alone cannot provide custody or business replay protection. Weekly use 32%. Next verify all integrated suites and review the evidence for remaining safe work.
