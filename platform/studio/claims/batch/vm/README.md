# Signed multi-Card replay

**13 December 2026 · offline only.** Two distributions with 1,000 distinct Core assets each reconciled 2,001 signed payouts to 101 wallets. All **689,114,278,089 base units** reached those wallets. Both vaults and the book's outstanding balance reached zero at the second cut.

From the repository root, use the cached [Core and Rewards images and isolated Card probe environment](../../../../../docs/10X_CLAIM_EVIDENCE.md). The commands use Node 22, the Card probe lockfile and Python 3.14 with solders 0.29.0. The first run uses three Cards. No fetch, key file, credential or RPC is required.

```powershell
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B -u platform/studio/claims/batch/vm/replay.py
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B -u platform/studio/claims/batch/vm/replay.py --full
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B -u platform/studio/claims/batch/vm/replay.py --versioned
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B -u platform/studio/claims/batch/vm/replay.py --full --versioned
```

## What the run checks

- [Fixture](fixture.mjs) builds the same synthetic launch and two incremental [BatchLedger](../ledger.mjs) cuts as the [accounting rehearsal](../README.md). Full mode assigns ten Cards per original owner. At +60 s the first distribution funds 228,435,671,788 units. The seller takes one third of one leaf, rounded down, then directly transfers that Card. At +181 s a further 460,678,606,301 units fund only the new earnings. Everyone claims the newer root first. The buyer also collects the earlier remainder.
- [Executor](replay.py) reuses the [vesting harness](../../../vesting/distribution.py) to check pins, derive addresses, sign and verify transactions. It checks Core separately against the Card pin. Disposable signers stay in memory. The VM creates actual Core accounts with Attributes under a 500 bps Royalties collection with a System Program test allowlist. A classic nine-decimal SPL mint has exactly the two cuts' supply, no freeze authority and revoked mint authority.
- A fresh temporary SPL account, three Core Execute calls and two signatures per transaction pay the current owner and close that account. The seller's partial payout and transfer share a slot in that order. A fresh JavaScript book rebuilds every proof and checks the VM observations in local transaction order, including opening wallet balance, decoded distribution and claim counters, vault debits, wallet credits, signatures and current owner. Both the VM and ledger reject duplicate payouts replayed with the same signature.
- All ten siblings per proof come from the 1,000-leaf tree padded to 1,024 positions. A path from the earlier root fails under the new one with Rewards 12. The former owner fails with Core 26. Excess and exhausted claims fail with Rewards 11 and 6. The touched distribution, claim, vault, recipient, Card, collection and temporary accounts match their prior state after each rejection. The fee payer may still incur fees.

### Recovery against signed observations

The fixed ledger and [variable roster journal](../roster/README.md) both check the same observations. The journal reserves each cut at local position zero before funding. Its first replay restores the pending tree. The seller's first partial payment is committed with a simulated lost acknowledgement. Reopening on the old checkpoint alone must fail. The journal checks the exact observed continuation, then accepts a retry with no new row or movement. The final replay checks each proof and payment counter, the buyer and all wallet balances. The three-Card case used 17 observations. Both full cases used 3,008. Metadata order, mint entitlement and canonical VM observations are still trusted. A separate synthetic file-backed test covers two database closes.

## Legacy packet and cost limits

One full run consumed 445,197–490,205 compute units per successful payout. Random addresses change the roots and observed compute. The 1,232-byte legacy packet ceiling leaves 40 bytes with an existing recipient associated token account (ATA).

| Signed packet at proof depth ten | Bytes | Check |
| --- | ---: | --- |
| Payout to existing ATA | 1,192 | Executed |
| Add explicit compute limit | 1,232 | Serialized only, exactly full |
| Add idempotent ATA creation | 1,234 | Serialized only, over limit |
| Add compute limit and unit price | 1,244 | Serialized only, over limit |

The temporary account needed 2,039,280 lamports returned at close. Three Execute calls added 146,160 lamports to the Card. Payer debits were 1,172,320 lamports for a first claim per Card per distribution and 156,160 for the subsequent remainder. Each funding transaction debited 4,067,680 lamports. The 2,000 separate 18-byte claim accounts retained 2,032,320,000 lamports of simulated rent. Maximum i64 clawback time leaves recovery impractical. The [earlier evidence](../../../../../docs/10X_CLAIM_EVIDENCE.md) documents differing devnet rent. Reprice all costs for the intended cluster.

This uses direct Core creation, simulated issue history, one fixed roster, one mint and a trusted transfer observation. Three simulated clock phases and fresh blockhashes model ordering only. They provide no throughput or finality evidence. RewardBook versions come from that ordered history. The VM cannot prove authorization of a root, durable proof availability, wallet support, alternate payout paths, recovery, marketplace behavior or live deployment parity. No production authority or transaction interface is added.

## Versioned payout with the same four shared addresses

The [opt-in v0 replay](versioned.py) executed all 2,001 depth-ten claims with a single frozen address lookup table (ALT) in this VM. The identical instructions serialized to **1,286 bytes** in legacy format and **1,198 bytes** in v0, leaving 34 bytes. Each v0 payout includes a 600,000 compute-unit limit, a synthetic price of one micro-lamport per unit and idempotent recipient ATA creation. The table contains the writable Core collection plus the read-only mint, Rewards event authority and Rewards program invoked through Core. All Card, wallet, distribution, vault and temporary addresses remain outside the table.

- The [shared lookup helper](../../../meteora/versioned/lookup.py) creates, extends and freezes the table in signed local transactions. Missing and same-slot lookup simulations fail. The driver checks owner, absence of authority, deactivation status, warm-up, a local SHA-256 pin, row contents and resolved instruction addresses. A changed pin or reordered rows fail. Both signatures and exact writable and read-only indices are checked on each payout. The pin originates in this simulation. A live signer would need an independently trusted table and manifest.
- All 101 recipients start without an ATA. The wrong-root proof reaches Rewards after successful ATA setup. Failure rolls back that setup, leaving the buyer's address absent. Valid payouts create 101 ATAs and reuse them 1,900 times. All signed replays are rejected and both roots reconcile to the same final balances as the legacy exercise.
- One full run used 448,182–502,347 compute units per successful payout. The frozen table retained 2,171,520 simulated rent lamports. Recipient debits ranged from 156,161 to 3,211,601 lamports including first-time ATA creation where needed. This fixture price tests serialization and execution only. The lookup table leaves the 2,000 claim accounts and their rent unchanged. Wallet support, real priority fees, lookup availability and transaction landing remain unverified.
