# Current-owner Card claims · 13 December 2026

**Local result.** One minted Core Card retained its unpaid reward through a direct transfer. A buyer could collect the incremental distribution first and the older remainder second. The former owner, duplicate payments and overclaims failed. This establishes a candidate payout mechanism in LiteSVM. It leaves cumulative root authorization, permanent access, indexing and operating cost unresolved. No network transaction, live custody, paid service or production key.

## Reuse and scope

- The [older Core vault experiment](../platform/lab/CORE-VAULT.md) supplied the asset signer design, Rewards instruction layout and evidence about burns and persistent SPL delegates. Its installation, authority model, pre-mint entitlement and linear vesting assumptions stay outside this implementation.
- [Core Execute](https://www.metaplex.com/docs/smart-contracts/core/execute-asset-signing) derives the signer from `mpl-core-execute` and the asset address. [Asset validation](https://github.com/metaplex-foundation/mpl-core/blob/0d53d79286f8e179707ac1f0bcdd9db94a186c2e/programs/mpl-core/src/state/asset.rs) approves the owner. The [processor](https://github.com/metaplex-foundation/mpl-core/blob/0d53d79286f8e179707ac1f0bcdd9db94a186c2e/programs/mpl-core/src/processor/execute.rs) also consults collection and plugin policies. The replay includes 500 bps Royalties with the System Program as the sole allowlisted test address and mutable Level, Model, Backdrop and Symbol Attributes. This covers a direct transfer only. The [Card lab](10X_CORE_EVIDENCE.md) separately exercises the Candy Machine. This claim fixture directly creates a single Core asset and trusts its simulated mint history.
- The Foundation [IDL 0.1.0](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/idl/rewards_program.json) and [Merkle instructions](https://github.com/solana-foundation/rewards/tree/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle) describe a fixed root. The distribution PDA binds mint, authority and seed. A separate PDA tracks the claimed amount per distribution and claimant. A new distribution creates a fresh allowance. [The claim processor](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/claim/processor.rs) verifies an individual proof and updates both counters. No instruction in this IDL replaces the root while preserving a lifetime per-Card counter.
- Use **cumulative earned minus all prior funded allocations**, including outstanding amounts. Subtracting only paid amounts could fund outstanding rewards twice. [FundedCard](../platform/studio/claims/funded.mjs) rejects either a reissued cumulative total or a reissued outstanding balance. [RewardBook](../platform/studio/rewards/book.mjs) independently enforces the current Card owner, version, sequence and lifetime payment ceiling.
- The [leaf](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/utils/merkle_utils.rs) is Keccak-256 of byte zero followed by the Keccak-256 digest of claimant, u64 little-endian allocation and schedule. Here the claimant is the asset signer PDA and the schedule is immediate (byte zero). The committed allocation covers elapsed earnings only. Sorted sibling pairs use Keccak-256. Network, distribution, asset identity, mint and accrual interval require independent binding. A zero requested amount means claim all under the program. The fixture requires a positive explicit amount.

## Local run

The [SDK fixture](../platform/studio/claims/fixture.mjs) used the existing isolated Core and Meteora installations. The [executor](../platform/studio/claims/replay.py) created disposable signers in memory and verified every signature. Only public inputs and synthetic observations crossed processes. A 9-decimal classic SPL mint funded exactly the two example cuts. No freeze authority existed and the mint authority was revoked. The example clock starts at UTC second 1,800,000,000 with one 1X Card. Ownership changed after the first partial payment. All values below are base units.

| Time | Operation | Paid to Alice | Paid to Bob | First vault left | Second vault left |
| --- | --- | ---: | ---: | ---: | ---: |
| +60s | Fund first cut | 0 | 0 | 228435672514 | — |
| +60s | Alice claims a third rounded down | 76145224171 | 0 | 152290448343 | — |
| +60s | Direct transfer to Bob | 0 | 0 | 152290448343 | — |
| +120s | Fund incremental cut | 0 | 0 | 152290448343 | 228435672515 |
| +120s | Bob takes the increment | 0 | 228435672515 | 152290448343 | 0 |
| +120s | Bob claims the older remainder | 0 | 152290448343 | 0 | 0 |

The simulator checked the Core account owner, asset and collection identities, claimant and distribution PDAs, vault and recipient associated token accounts, mint and authority flags, 162-byte distribution state and 18-byte claim state. In each payout the owner signed creation of a fresh temporary SPL account controlled by the asset signer. Three Core Execute instructions claimed into that account, transferred the exact amount with TransferChecked to the current owner's existing ATA and closed the empty account. Setup through close occurred in a single signed transaction. No standing payout account or delegate survived.

The local VM replay now sends the partial claim and the transfer at the same slot, then the newer claim and first distribution remainder at a second shared slot. Order is observed locally in send order. The single-Card and batch projections require ordered, distinct transaction positions and one time per slot, and reconcile the opening wallet balance. The one-Card funding cut remains a trusted timestamp. A real adapter must establish order from finalized history and handle several instructions within one signature.

The observed token credit, vault debit, claimant counter and distribution total moved together. [The local receipt projection](../platform/studio/claims/funded.mjs) reconciled all observations with the Card ledger and credited liquid balances of 76145224171 and 380726120858. Its inputs must come from a trusted executor. The projection alone cannot authenticate account snapshots, prove finality or prevent an independent owner from using a different set of instructions. Rewards verifies the claimant-controlled account. The final transfer to a specific wallet is a property of this tested packet. A production indexer must reconcile other valid claim paths as well.

| Negative check | Observed result |
| --- | --- |
| Wrong committed amount | Rewards 12, invalid proof |
| Insufficient balance for the final sweep | SPL 1 on the fourth instruction. Claim, vault, token credit, asset fees and new account rolled back |
| Previous owner signed after transfer | Core 26, no approval |
| One unit above the remaining allocation | Rewards 11, exceeds claimable |
| Fresh transaction after exhaustion | Rewards 6, nothing to claim |
| Repeat identical signed transaction | AlreadyProcessed on all three successful payouts |
| Reuse the same receipt, alter counters or claim under stale ownership | Projection rejected it. Five single-Card Node tests also cover both settlement orders and atomic rejection |

## Size, cost and operational gates

Ten siblings model a 1,000-Card collection with one real allocation and 1,023 padding positions. Each legacy payout was 1,192 bytes with two signers and a preexisting recipient ATA. In one run the three payouts consumed 449608, 454124 and 447943 compute units. The temporary account needed 2,039,280 lamports returned at close. Three Execute calls added 146,160 lamports to the Card. Measured payer debit was 1,172,320 lamports on each first claim in a distribution and 156,160 on a later claim in that same distribution. The difference was 1,016,160 lamports of simulated claim state rent. Funding each distribution debited 4,067,680 lamports. These figures are local measurements only. Reprice rent, compute limits, lookup tables, network fees, absent ATAs and wallet compatibility on the intended cluster.

A claim state per Card per distribution is a material cost. At this simulated rent, 1,000 Cards claiming ten distributions for one meme would immobilize 10.1616 SOL of claim rent alone. [Distribution closure](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/close_distribution/processor.rs) requires the clawback time to pass. [Claim closure](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/close_claim/processor.rs) depends on distribution closure. The fixture uses zero revocation flags and maximum signed i64 clawback time. This keeps old claims accessible under the inspected rules but makes rent recovery impractical. Unused allocations and rounding dust must remain separate from funded unpaid balances.

Adding four more siblings to this exact legacy transaction would reach 1,320 bytes, above the 1,232-byte limit. The historical 14-sibling v0 replay had separate temporary account preparation and different program images. Recheck larger cohorts, shared lookup tables, priority fee instructions, escrow or delegated custody, plugin changes, externally burned Cards, physical wallet signing and recovery before selecting this design.

A real multi-Card root needs an immutable allocation manifest, globally unique distribution registration, per-Card and per-meme prior funding totals, reproducible independent proofs, audited authority controls, recovery after missed or competing observations and durable public proof availability. This one-Card model equates the distribution and claimant counters only because it has one funded leaf. A batch verifier must track distribution-wide totals separately. The inspected [audit status](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/audits/AUDIT_STATUS.md) covers through aa1cfd9276375e44e57d1917d110ff095fb6d475. The later source and deployed bytecode need independent review.

## Reproduction

The optional [capture](../platform/studio/claims/capture.mjs) issued only public devnet genesis and finalized account reads. On 12 December 2026 at 14:07:12 UTC, slot 532287635, Rewards `REWArDioXgQJ2fZKkfu9LCLjQfRwYWVVfsvcsR5hoXi` linked to ProgramData `BKRW5hPM4cMjNNr2EKdpScMS5kmK5bTxdELTH4LurZnu`. Deployment slot 466676095, upgrade authority `FC2HWzdiw8U5mLu9trXWPDknuhwaVnaeCQu6pQySVSt3`. The 306,026 bytes after the 45-byte header including padding had SHA-256 `5ea12f63ae1d415a14c5b0272c1f2da496624597f72c88d9ce3d247ae98c3188`. The [Core pin](../platform/studio/cards/probes/pins.json) came from finalized slot 532284207. The harness verifies both images before loading. No source-to-binary or mainnet parity claim.

From repository root on Windows x64 with Node 22.22.3 and pnpm 10.26, the first command needs no SDK. For the optional replay use the [existing Python 3.14 and solders 0.29.0 setup](10X_CORE_EVIDENCE.md) and Core image. Install any missing isolated JS dependencies once. Core JS 1.10.0, Umi 0.8.10, web3.js 1.99.0, SPL Token 0.4.15 and Noble hashes 1.8.0 come from the existing lockfiles. The read-only capture can be skipped with a cached matching image. Keep all program binaries, environments and keys out of Git.

```powershell
node --test platform/studio/claims/funded.test.mjs
pnpm --dir platform/studio/cards/probes install --frozen-lockfile --ignore-scripts
pnpm --dir platform/studio/meteora install --frozen-lockfile --ignore-scripts
node --no-addons platform/studio/claims/capture.mjs
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/claims/replay.py
```

### Independent rent check

The LiteSVM rent schedule above differs materially from public devnet. On 12 December 2026 around 14:17 UTC with genesis verified and finalized slot 532290067 just before the reads, [getMinimumBalanceForRentExemption](https://solana.com/docs/rpc/http/getminimumbalanceforrentexemption) returned 375,950, 540,750, 746,750 and 754,475 lamports for 18, 82, 162 and 165 bytes respectively. At the 18-byte value, 10,000 claim accounts would require 3.7595 test SOL, before other accounts and fees. Neither the simulator nor devnet is a mainnet quote. See the [manual Devnet funding attempt](10X_BURN_EVIDENCE.md).

## Two complete multi-Card distributions

The [signed VM exercise and commands](../platform/studio/claims/batch/vm/README.md) combine the Core and Rewards images with two consecutive 1,000-Card roots, a partial claim, a transfer and a new-owner claim. The book, on-VM wallets, claim counters and both vaults reconciled for 2,001 payouts. A 1,192-byte legacy packet fits at proof depth ten with an existing recipient token account. Adding idempotent recipient account creation took 1,234 bytes and adding both compute settings alone took 1,244. Each exceeds the 1,232-byte limit. This experiment measures correctness and packet sizes with synthetic clocks. It leaves live ownership, transaction inclusion, unit economics and proof availability open.

The [v0 variant](../platform/studio/claims/batch/vm/README.md#versioned-payout-with-the-same-four-shared-addresses) resolved the local packet-size issue at depth ten. It used four shared addresses, no wallet or Card entries in the table, and 1,198 bytes including recipient creation, compute limit and example unit price. The same instructions needed 1,286 bytes in legacy format. A failed proof rolled back first-time recipient creation. The independent rerun reconciled 101 new and 1,900 reused recipient accounts with 454,339–526,347 compute units. Rent, signer trust and live landing remain separate questions.

## Late mints and retired positions

[Variable roster replay](../platform/studio/claims/batch/roster/README.md) reproduced and avoided double funding across late mints. Ten complete collections were tested as separate roots with one lifetime funding history for the token. An interrupted two-root cut restored the exact unfunded remainder. The [local journal](../platform/studio/claims/batch/roster/README.md#durable-local-recovery) recovered across two file closes, retaining a buyer claim during partial funding. The signed one-collection replay separately rebuilt its journal against VM observations. The fixed-roster exercise must never be restarted with a different membership. Multi-collection funding remains a synthetic projection. At the simulated 18-byte account rate, 10,000 claims would tie up 10.1616 test SOL per fully claimed cut, before other costs. This puts immediate, continuous access and long-term storage economics squarely in the design review.
