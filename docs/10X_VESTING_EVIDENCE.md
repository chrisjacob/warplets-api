# Presale vesting from actual launch · 13 December 2026

**Local result.** The pinned Foundation Rewards program supported a 30-day linear release with zero at activation, no cliff, wallet-signed partial payments and full access after the end. Both signed LiteSVM runs reconciled the entire 400,000,000-token reserve with [Sale](../platform/studio/sale.mjs). **Launch binding remains external.** The program accepts a funded Merkle root. It has no pool activation, lock or sale success account in the examined creation or claim paths. An operator could commit the wrong time. Keep the presale route unselected until that authority and settlement dependency are resolved.

## Contract and evidence

- The [Rewards IDL 0.1.0](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/idl/rewards_program.json), [creation processor](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/create_distribution/processor.rs) and [claim processor](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/claim/processor.rs) were inspected from the existing checkout. The [linear helper](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/utils/vesting_utils.rs) uses the chain clock, u128 intermediate multiplication and integer division. Unlock is zero through the start second, the floor of allocation times elapsed seconds divided by 2,592,000 until the end, then the full allocation. Earlier payments reduce the available amount. A zero requested amount means all currently claimable.
- [allocations.mjs](../platform/studio/vesting/allocations.mjs) derives one frozen pre-claim snapshot from the launch receipt. It requires a successful activation, unique funded wallets, a maximum 10,000,000 tokens per wallet and exactly 400,000,000 tokens in aggregate. It reuses the [recorded codec](../platform/claims/recorded-codecs.mjs) for a 57-byte payload with a 32-byte wallet, u64 allocation, tag 1 and two little-endian positive i64 timestamps. The start is `launchedAt`, never the presale close or an advertised target.
- [fixture.mjs](../platform/studio/vesting/fixture.mjs) sorts by canonical wallet string and uses the [Rewards Keccak format](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/utils/merkle_utils.rs). These are direct wallet leaves. Padding hashes have no entitlements. Zero revocation flags and maximum signed i64 clawback keep the fixture accessible long after vesting. [Closure](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/instructions/merkle/close_distribution/processor.rs) and claim rent recovery become impractical under those parameters.
- [replay.py](../platform/studio/vesting/replay.py) loads the existing [pinned Rewards image](../platform/studio/claims/pins.json) into solders 0.29.0 with signature verification enabled. Program `REWArDioXgQJ2fZKkfu9LCLjQfRwYWVVfsvcsR5hoXi`, SHA-256 `5ea12f63ae1d415a14c5b0272c1f2da496624597f72c88d9ce3d247ae98c3188`. Bundled classic SPL SHA-256 `53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc`. Both cover bytes after the loader header. The [prior capture](10X_CLAIM_EVIDENCE.md) explains the public program provenance and audit limits. No new network read, source-to-binary equivalence claim, mainnet transaction, live fund or persisted key.

## Results

The regular fixture closed at UTC second 1,800,000,000. The simulated pool activated 259,217 seconds later. A 2 SOL commitment and forty 0.975 SOL commitments led to 40 SOL accepted and 1 SOL refundable. The wallet capped at 10M received the schedule below. Each other wallet received 9.75M. Only the presale reserve was minted in the VM, at nine decimals with freeze authority absent and mint authority revoked. Eligible recipients had preexisting token accounts.

| Seconds from actual activation | Paid this transaction in base units | Cumulative wallet payment |
| ---: | ---: | ---: |
| 0 | Claim rejected | 0 |
| 1 | 1000000000 | 1000000000 |
| 1 | 2858024691 | 3858024691 |
| 1296000 | 4999996141975309 | 5000000000000000 |
| 2591999 | 4999996141975308 | 9999996141975308 |
| 2592000 | 3858024692 | 10000000000000000 |
| 2592001 | Claim rejected | 10000000000000000 |

At day 365 the other 40 wallets claimed in full, one via the program's zero-amount sentinel. Every run checked 45 signed payments, zero remaining vault balance and 400000000000000000 paid units. Each recipient token balance matched its claim PDA. Aggregate state matched the vault debit and every payment reconciled with Sale. Replaying the same signed transaction returned AlreadyProcessed. Retrying the same Sale event returned its original receipt.

| Proof siblings | Funded wallets | Legacy claim bytes | Observed compute units |
| ---: | ---: | ---: | ---: |
| 6 | 41 | 741 | 273249–286765 |
| 14 | 41 | 997 | 529580–540249 |

The longer path models proof size for up to 16,384 leaves. It does not simulate that many funded wallets. Each packet includes a 900,000-unit compute limit and a single beneficiary signer. Reprice rent and compute budgets with final account creation, transaction fees and wallet support before selecting an implementation.

Underfunding by one unit rolled back creation and the SPL debit. The program rejected a missing beneficiary signature, another wallet's proof, a destination controlled by another wallet, the earlier close-based schedule, and a one-unit overclaim. A valid claim followed by a checked transfer exceeding the new balance by one unit rolled back the claim PDA, distribution counter, vault debit and recipient credit. The two Node tests also rejected incomplete or duplicate allocations, a failed sale and an awaiting-pool sale.

## Limits and reproduction

Sale consumes trusted activation evidence. Neither a real pool nor cross-program atomicity was exercised. The manifest, verified activation clock, exact beneficiaries, immutable funding, proof availability and unique distribution registration need independent authorization. Delayed funding can leave already vested funds unavailable until publication. The Merkle root alone proves neither that every eligible buyer is included nor that its times match activation. The release endpoint is a vesting endpoint, with no tested forfeiture of remaining claims.

From the repository root using Node 22.22.3, run the following with the existing offline [Card probe environment](10X_CORE_EVIDENCE.md), Noble hashes 1.8.0 and cached Rewards image. Missing or changed programs stop the replay. The Node tests need no optional package.

```powershell
node --test platform/studio/vesting/allocations.test.mjs
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/vesting/replay.py
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/vesting/replay.py --depth-14
```
