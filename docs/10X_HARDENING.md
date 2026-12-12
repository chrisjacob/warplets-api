# Studio hardening and optimization · 13 December 2026 Sydney

## Scope and priorities

Start at `2575ad501394c036eab9faac390f827e9f979607` on `work/10x-monthly-meme-studio`. Extend the existing transition plan. Preserve D24–D37, all six pinned canonical files, user work, the nine billing pause controls and historical records. No production changes, live wallet activity, purchases, credentials, service configuration, automated ingestion, external communication or change to economic policy. Only synthetic data and local lab execution. Keep Gate 2 blocked.

| Priority | Change | Acceptance evidence |
| --- | --- | --- |
| 1 | Protect accounting and identity. Check economic receipt deduplication and access freshness against existing journals. Fix demonstrated cases. | Duplicate effects rejected without partial state changes. Legitimate replay survives restart. Private eligibility data stays scoped to its wallet and launch. |
| 2 | Add durable private progress to the paged presale reviewer. Keep an independently retained tip and write a single verified transition atomically. | Resume from a fresh process, reject stale writers and altered inputs, recover after an interrupted save. Match the existing verifier, including failed and empty sales. No automatic release. |
| 3 | Reduce repeated large-book work using measured baselines. Preserve exact integers, conservation, wallet caps, tie ordering and the existing manifest format. | Differential tests against the prior reference, independent verifier and synthetic large cohorts. Record tool versions and results without projecting service costs. |
| 4 | Improve the existing preview on mobile. Prioritize clear outcomes, accessible controls, and download and rendering cost. | Strict build, local browser checks across supported widths and measured asset changes. No public admin route or transaction request. |
| 5 | Recheck integrated behavior and update the handover. | Run relevant core, SDK, VM and browser checks. Verify all milestones on the remote branch, preservation pins and documentation. |

Implementation order may change as evidence comes in. Use named files for staging. For local recovery preserve existing databases, recreate only new synthetic exercises in ignored folders, and restart from independent inputs if the latest checkpoint cannot be trusted. Revert individual changes with new commits only if needed. The studio cannot establish network finality, non-discretionary escrow or production authorization.

The supported account tool reported 37% weekly usage at 07:16 AEDT. Check periodically, reserve the final 5% for completion, stop before 98% consumption or 08:45 AEDT, and never consume a banked reset. Record results and known limits in the [handover](10X_OVERNIGHT_PROGRESS.md).

## Exact raise calculation

For a candidate of `40q + r` lamports, a wallet can contribute at most `q`. After clipping each commitment at the largest possible cap, test whether the highest group of 40 lamports fits. This can finish the calculation in one pass while still validating every bid. Otherwise keep the 39 largest contributions. Only those can tighten the cap, since 40 bids at the cap already cover `40q`. The remaining sum determines the exact integer remainder. This optimization leaves the allocation and proof formats intact.

Run `node platform/studio/settlement/measure-raise.mjs` from the checkout root. Local measurements used Node 22.22.3 on Windows x64. Each result is the median of nine samples with alternating order after warmup. The old binary search remains in the test harness.

| 100,000 synthetic bids | Old | New | Speedup |
| --- | ---: | ---: | ---: |
| Mixed | 36.79 ms | 0.52 ms | 70.3× |
| 38 large commitments followed by ascending small amounts | 31.49 ms | 2.99 ms | 10.5× |
| Sparse | 26.26 ms | 1.44 ms | 18.2× |

These timings cover only `maximumRaise`. The stress inputs include subminimum amounts. The full 100,000-wallet fixture still produced SHA-256 `1ccc52066dcb7528ee6f03a002a5fe33b87a0f00729458b22270a3c5788d70db` for the manifest, exactly 400 SOL accepted and identical reports across the single-pass, paged and durable verifiers. The durable run across five processes, including a repeated save, took 2.25 seconds with 32 MiB V8 old space per process. Results vary by machine.

## Mobile load and launch controls

A built preview was served on an ephemeral loopback port. The same local machine used Node 22.22.3 and Chrome 158.0.8127.109, fresh contexts at 390 × 844 pixels and no wallet extensions. The local Playwright runner rejected external traffic. Measurements are sums of Resource Timing response body sizes for loaded `/assets/` files. The numbers exclude HTML, headers and API responses. They do not measure render time, real phones or network latency. The DevTools tracing connector was unavailable.

| Page | Before, bytes | After, bytes | Reduction | JS transferred | JS decoded |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/` | 777,159 | 477,495 | 38.6% | 67,696 | 229,113 |
| `/memes` | 422,339 | 140,011 | 66.8% | 84,628 | 276,488 |
| `/cards` | 554,999 | 266,534 | 52.0% | 78,491 | 257,711 |
| `/stake` | 422,339 | 130,784 | 69.0% | 75,139 | 249,162 |
| `/earn` | 422,339 | 126,084 | 70.1% | 71,105 | 238,637 |
| `/eligibility` | 422,339 | 122,675 | 71.0% | 67,696 | 229,113 |

Before the change, every page transferred 292,792 bytes of JavaScript. Home and eligibility now request a single base script. The public font fell from 112,592 bytes to 50,479 with no font file edits. The separate, synthetic launch history response used by Memes fell from 66,178 bytes to 2,952. Cards still reads its full sample history. Only an older server's 404 triggers the original archive fallback.

After the build run `pnpm --dir platform/site measure:studio`. The diagnostic checks cold body sizes, avoids counting timings as performance guarantees and fails on overflow, external traffic or loss of compression. Run `pnpm --dir platform/site test:studio` for asset equality, module recovery and the five viewport widths. The fee controls show the amount and warning next to the slider at small widths. Resetting them stops playback, clears high-fee acknowledgement and restores the target schedule at second 90. The slippage setting, spend and delay scenario are preserved. Extra digits in a pasted SOL amount invalidate the example.

## Accounting and session safeguards

- [Payment identity](../platform/studio/rewards/README.md) covers incoming credits, claim references, unstaking and Earn aliases across replay. The journal requires consistent external identifiers. Retain the original records and investigate conflicts before continuing.
- [Private settlement checkpoints](../platform/studio/settlement/resume/README.md#durable-local-review) use independent digests, bounded pages, atomic updates and a final full-file read. A journal alone cannot authenticate the latest tip.
- [Successful distributions](10X_SETTLEMENT_OPTIONS.md#successful-launch-excess-refunds-and-vesting) now check every excess refund and cumulative vested claim against the reviewed close. A receipt has no authority to initiate or repeat a launch.
- [Local sessions](../platform/studio/README.md) hide private results while sign-out is pending. An unconfirmed sign-out can be retried against the original revision. It does not prove the cookie has been revoked. Port-specific names prevent collisions. Only run trusted services on the same host. Eligibility returns a temporary error on locked or malformed evidence, and unknown when no list is loaded.

## Browser build checks

The [Studio build configuration](../platform/site/vite.studio.config.ts) disables environment-file loading and automatic client environment prefixes. The production build checks the resolved module graph, including lazy imports, for private project modules, external imports and packages outside its small runtime set. The approved runtime consists of the Studio UI, existing artwork, a wallet login adapter, selected deterministic calculations, React and Wallet Standard discovery. Build tooling still runs locally with normal developer privileges.

The [asset tests](../platform/site/tests/studio-assets.mjs) inject generated examples in memory, including a private module, an unapproved package and an extra JSON output. All three builds must fail. A fourth build verifies a synthetic environment marker never reaches the code. When changing shared modules or public artwork, review data access and adjust the source list deliberately. This check helps catch accidental bundling. It cannot detect sensitive data manually pasted into an allowed source file or ensure that a dependency behaves safely. The classic site is built separately.
