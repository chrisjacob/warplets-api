# Monthly studio transition · 13 December 2026

**Current checkout.** Follow the [new-chat handover](10X_HANDOVER.md) on `work/10x-monthly-meme-studio`. The foundation branch below was the starting point. The nine billing-pause files have already been restored. Verify them against their pin before making changes.

## Original transition scope

The original QA instructions, remote head and restored checkout agreed on work/10x-prd-foundation (0ca1850f). The last documented root at app-local.10x.meme uses platform/qa/serve.mjs, synthetic Season 0 and six-month datasets, port 4182. /poc/ has a separate gated runner. Neither was running at inspection. Keep both, the dirty November artwork/UI changes, all databases, the tunnel and historical work directories intact. The older codex branches and default dev are references. The six specification files come exclusively from 7b76a361.

The production root Worker, app Pages functions, web, bots, snap, Network, OpenSea/Dune, historical Warplets and D1 are outside this cutover. The transition restored the nine files from 83e6248c because the foundation base preceded that change and the nine preimages matched. Keep Network scans, wallet refresh, Stonklets market/CMC and request refresh paused. The separate platform/edge validation bindings have no production role. No Cloudflare jobs, deployment or ingestion. Any later service work first needs account-wide usage, cycle, indexed read/write forecast and headroom below USD10 including fixed fees.

## Code disposition

| Area | Action and reason |
| --- | --- |
| platform/site | Keep Vite, React, strict TypeScript, Barlow, dark lime campaign art and Wallet Standard. Build a separate studio entry and output, available through an explicit local server. Preserve November build and tests for reference. |
| platform/server, security, storage, operator | Reuse loopback host checks, origin-bound Ed25519 challenge, session quotas, canonical evidence and transaction helpers. Mount only allowlisted routes. Private local imports, no HTTP administrator or signer. |
| platform/domain, vault, stake, earn, collect | Archive in place. Daily ATT/OG, 10K Genesis, seasons, Warplet gates, prior scoring and unminted vault shares must be absent from studio UI/API. Keep evidence, ledgers and recovery fixtures readable. Reuse supported-post validation, checkpoint and reconciliation patterns where policy matches. |
| platform/qa, poc, transactions, recovery, ai-review | Retain comparison environments, packet lifecycle and failure fixtures. Do not reuse old reward roots, model policy, wallet addresses or program assumptions. |
| app marketplace, notifications | Reuse timestamped market displays and consent patterns where safe. Base offers and D1 refresh are separate. Only link verified Solana collections. No mail delivery or live provider access by default. |

## Ordered work and acceptance

1. Pin docs and preserve billing controls. Verify source diffs, deployment workflow filters, focused pause tests and remote branch identity before further changes.
2. Add platform/studio pure integer models and deterministic node:test vectors. Check maximum feasible raise, capped proportional distribution, tie ordering, dust, duplicate wallets, failure/refunds, vesting and ten UTC calendar months. Cross-check against exhaustive small oracles. Independent lanes cover Card pairs/launch clock, access and protocol evidence.
3. Local private SQLite whitelist with versioned imports, risk review, dedup, founder expansion, holder ranking and dynamic Card entitlement boundaries. Use only fresh databases under ignored .local or memory, never the 071 legacy migration chain. Reuse 001 identity separately. Public yes/no/unknown by exact wallet. Never export risk or label a whitelist member as demand.
4. Deliver the five-view studio preview, mobile browser checks and wallet-only sign-in. Separate real eligibility evidence from fixtures. Show transparent launch calculations and protected purchase limits without financial execution. Keep active and historical visibility, prospective claims and unavailable states explicit.
5. Share cumulative accounting across NFT and stake positions with token-specific integer reserves, prospective checkpoints at weight changes, claimed-only staking, ownership replay and zero-weight burns. Build global Earn cohorts with verified-input boundaries, frozen rubric and formula, factual QA, multiple token budgets and reconciliation. Persist replay evidence only in isolated local storage. No direct AI payouts.
6. In parallel maintain protocol evidence for Meteora Presale/DAMM v2, Metaplex Core, distribution, oracle and content providers. Read SDK/IDL and official sources first. Pin identifiers and record construction vs simulation vs landed transactions. Test protected quotes and stale/failure paths offline. Only attempt isolated devnet with verified deployments, ephemeral authority, free test assets and no secrets. Capture signatures, decoded balances, replay and rollback. Block unsupported custody, caps, revalidation, early close, vesting activation, randomness, locked fees and burns. No alternative economics without approval.
7. Before any future cutover require independent financial/security review, complete chain integration and recovery drills, actual cost review, Australian regulatory review and owner approval. No deployment tonight. A future finalized-event store must uniquely key chain, slot, signature and instruction, atomically link balance checkpoints and monotone cumulative claims, and reconcile before serving amounts. Production schemas/backfill await these decisions.

Run targeted unit/integration tests, strict typecheck/build for UI, wider legacy and responsive regressions at integration points. Document failures and versions in 10X_OVERNIGHT_PROGRESS.md. Roll back locally by stopping the studio process and selecting the untouched old preview. Retain local DB copies for diagnosis. Revert individual branch commits in reverse dependency order if needed. Never rewrite remote history or load studio state into app-local.
