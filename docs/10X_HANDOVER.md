# 10X.meme · Start a new chat

**Ecosystem update for this local transition branch.** On `codex/10x-ecosystem-v2`, begin with the [current preview, verification results and hold points](10X_ECOSYSTEM_TRANSITION.md). The monthly branch and documentation pin below describe the verified base before the December 13 UX changes. Keep the original worktree intact. All spending, deployment, custody and wallet restrictions continue to apply.

**13 December 2026, Sydney. The funded Devnet rehearsal is complete. Production remains on hold.** Use the owner's new goal to set scope. This page is a navigation and verification guide. The [production decision](10X_PRODUCTION_READINESS.md) lists the outstanding approvals.

## Start in the right checkout

Use [chrisjacob/warplets-api · work/10x-monthly-meme-studio](https://github.com/chrisjacob/warplets-api/tree/work/10x-monthly-meme-studio). On this Windows machine the existing Git worktree is `C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI`. Preserve the separate edits in `C:\Users\ichri\Documents\Codex\10x` and the primary checkout at `C:\dev\WarpletsAPI`. The [tested implementation](https://github.com/chrisjacob/warplets-api/commit/8da1f3186672bf08843a84f14f36667715c8f3b7) was followed by [the readiness update](https://github.com/chrisjacob/warplets-api/commit/afb87501b3296e2ce979abc6e6f81fb96118b7d8) and this handover. Use the current remote tip for comparison.

Read [AGENTS](../AGENTS.md), [Product](../PRODUCT.md), [Tokenomics](../TOKENOMICS.md), [Decisions](../DECISIONS.md), [Future ideas](../FUTURE_IDEAS.md) and [Implementation plan](10X_IMPLEMENTATION_PLAN.md) before coding. D24–D37 resolve older conflicts. The documentation-only branch description in AGENTS and the unexecuted Devnet status in the 10 December plan describe the original planning snapshot. This transition branch contains code and the later funded rehearsal. Check [the progress log](10X_OVERNIGHT_PROGRESS.md) for historical context. Earlier reset times, usage readings and unfunded-test notes are historical.

## What the evidence establishes

| Question | Evidence and limit |
| --- | --- |
| What works on Devnet? | [49 finalized transactions and 107 signatures](../platform/studio/devnet/README.md) cover SPL supply, a failed sale with full buyer recovery, a 40-position opening, permanent liquidity lock, one partial claim, reserve funding, trading and fee collection. One sponsor controlled the test identities. Full-duration vesting and Card minting were local tests. |
| Why hold the presale? | [Meteora Presale differed on 300 of 379 rows in six of eight scenarios](../platform/studio/meteora/eight/README.md). The [public opening](10X_ESCROW_DESIGN.md#real-devnet-timing-observation) happened 14 seconds after vesting started. The buyer received 108.024691358 tokens when 54.012345679 were due from activation. The creator still had discretion over proceeds. |
| What is custom? | [Studio](../platform/studio/README.md), settlement calculations, evidence readers and test drivers run off-chain. The [Rust recovery experiment](../platform/studio/escrow/recovery/README.md) is an expired, local-only program without a success release. [VM properties](../platform/studio/escrow/recovery/PROPERTIES.md) and [29 conditional arithmetic checks](../platform/studio/escrow/recovery/ARITHMETIC.md) leave independent review and code equivalence open. No custom program was deployed. |

## If the next goal continues settlement

1. Keep the public eligibility check free of wallet discovery and signing. Prefer native Meteora DAMM v2 for liquidity, permanent locks, swaps and fees. No partnership is assumed.
2. Start with the [local allocation model](../platform/studio/escrow/README.md) and [minimum escrow investigation](10X_ESCROW_DESIGN.md). Bind founding notice, exact price thresholds and the proposed allocation to a frozen book. Keep proposer authority separate from custody. For regular sales, prove Card ownership and utility at the cutoff, including same-slot ordering.
3. Require exact accepted amounts, refunds and token units across all 379 rows. Preserve the dynamic 1% cap and 40-wallet minimum. Require the locked pool to open before vesting starts and independent recovery if opening fails. Test restart, duplicate and delayed execution. A passing regression that reproduces a known failure does not clear [Gate 2](10X_LAUNCH_GATES.md#gate-2-presale-controls).

## Boundaries

- The previous free Devnet grant was used for one isolated run. No controller is waiting. Use the archive first. Do not replay transactions, delete intent records, expose wallet material or retry faucet requests automatically. Local credentials and VM caches stay out of Git.
- Preserve the approved economics and user edits. Checkpoint work on the transition branch. No production deployment, real funds, paid services, user wallets, outreach, permissions changes or release authority without explicit approval.
- Keep Network and Stonklets ingestion and refresh paused, preserve saved data and exclude app-local from release. Before new scheduled or request-triggered work, review the account-wide Cloudflare bill and forecast fixed and metered costs below US$10 per month.

## Verify from PowerShell

The first block reads GitHub and the local checkout. Review any unexpected changes before proceeding. Preserve local differences.

```powershell
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath 'C:\Users\ichri\.codex\worktrees\monthly-studio\WarpletsAPI'
$branch = 'work/10x-monthly-meme-studio'
if ((git branch --show-current) -ne $branch) { throw 'Check the worktree' }
$remote = git ls-remote --exit-code origin "refs/heads/$branch"
if ($LASTEXITCODE -ne 0 -or !$remote) { throw 'Cannot verify GitHub branch' }
$head = git rev-parse HEAD
if ($head -ne $remote.Split()[0]) { throw 'Inspect local and remote history before continuing' }
git status --short --branch
git log -1 --oneline
$canon = @('AGENTS.md','PRODUCT.md','TOKENOMICS.md','DECISIONS.md','FUTURE_IDEAS.md','docs/10X_IMPLEMENTATION_PLAN.md')
git diff --exit-code 7b76a36145f30e968559d2161c154c3665d8603a -- $canon
if ($LASTEXITCODE) { throw 'Review changes to approved sources' }
$pause = '83e6248c129de727068ad51a445e15531054cb74'
$paths = @(git diff-tree --no-commit-id --name-only -r $pause)
if ($paths.Count -ne 9) { throw 'Check the billing pause reference' }
git diff --exit-code $pause -- $paths
if ($LASTEXITCODE) { throw 'Review changes to pause controls' }
```

The next block is offline. On the prepared checkout it passed 41 settlement tests, verified 49 transactions and passed eight evidence tests. For a fresh environment see [local inputs](../platform/studio/VM_CHECKS.md#local-inputs). The archive needs the pinned Python dependencies only. It verifies signed messages and recorded observations. Live finality requires a separate [read-only refresh](../platform/studio/devnet/README.md).

```powershell
node --no-addons --test platform/studio/meteora/eight/observed.test.mjs platform/studio/settlement/cases.test.mjs platform/studio/escrow/model.test.mjs platform/studio/escrow/certificate.test.mjs platform/studio/escrow/propose.test.mjs
if ($LASTEXITCODE) { throw 'Settlement checks failed' }
$lab = '.\platform\studio\cards\probes\.local\lab\Scripts\python.exe'
& $lab -I -B platform/studio/devnet/evidence.py
if ($LASTEXITCODE) { throw 'Receipt verification failed' }
& $lab -I -B platform/studio/devnet/test_evidence.py
if ($LASTEXITCODE) { throw 'Evidence tests failed' }
```

For broader work, see [full verification commands](10X_OVERNIGHT_PROGRESS.md#verification-through-the-gate-2-investigation), [the Studio preview](../platform/studio/README.md) and [the protocol evidence register](10X_PROTOCOL_EVIDENCE.md). No preview needs to be running to check the receipts.
