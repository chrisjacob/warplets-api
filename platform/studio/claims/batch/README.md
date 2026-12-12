# Multi-Card proof check

**Offline simulation, 13 December 2026.** This extends the [signed one-Card experiment](../../../../docs/10X_CLAIM_EVIDENCE.md) with two 1,000-Card accounting cuts. It uses the existing [RewardBook](../../rewards/book.mjs), web3.js 1.99.0 and Noble hashes 1.8.0 from the isolated Card probe lockfile. No signing keys, RPC, transactions or extra packages.

From the repository root, install the probe dependencies only if missing. Run the six checks with Node 22.

```powershell
pnpm --dir platform/studio/cards/probes install --frozen-lockfile --ignore-scripts
node --no-addons --test platform/studio/claims/batch/batch.probe.mjs
```

## Evidence

100 synthetic owners received ten Cards each, exhausting all ten Levels. Each cut had 1,000 distinct Core asset signer PDAs with positive allocations and ten siblings per proof. The seller collected one third of one allocation rounded down, then transferred the Card. The buyer collected the later allocation and the earlier remainder. All 2,001 accepted observations reconciled to **689,114,278,089 base units** paid, zero funded balance left. The token and Card inventory are simulated.

| Seconds after launch | Incremental funding in base units | Keccak-256 root |
| ---: | ---: | --- |
| 60 | 228435671788 | `ade0f378e7b527bb8c40562172113be35ed957c6a80d952e4baad10edc8f5a8f` |
| 181 | 460678606301 | `f8fcb23a6d75469cdf61e9d28fe2f8ef78af221d5d4ce1ddad2c1c56102131d3` |

- [Tree](tree.mjs) sorts ascending canonical base58 asset IDs. Each [Rewards leaf](https://github.com/solana-foundation/rewards/blob/d9d66b20d65b96feb5cb2ca1b90d6f9c046aee25/program/src/utils/merkle_utils.rs) uses the Core asset signer PDA, positive u64 little-endian amount and immediate schedule. Pad to the next power of two with Keccak-256 of UTF-8 `10x.claims.fixture.empty`. Hash each lexicographically sorted byte pair. Ordering and padding are local conventions. The three-Card vector uses 32 repeated bytes of 1, 2 and 3, with 100, 200 and 300 units. Its root `fa8d22f3c136ae5562f9d0fb47d12c1f185ea320825deb2760bfc8f4cd89650f` matched an independent in-memory Python Keccak calculation. The PDA vectors matched solders 0.29.0.
- [Ledger](ledger.mjs) recomputes each Card's cumulative earnings less all previous funding, omits zero increments and checks aggregate earnings against the book. The distribution PDA binds mint, authority and seed. The same tree digest can legitimately recur in separate fully earned intervals. The ledger rejects duplicate distribution registrations, incomplete rosters, unfunded roots and repeated allocations.
- The distribution counter and vault reconcile across all leaves. The claim counter belongs to one distribution and one asset signer. Local credits require a matching proof, current owner and version, signer, recipient, liquid balance, account deltas and unique observation ID. Tests include tampered sibling paths, wrong claim or vault accounts, stale owners, overclaims, and retained rights after Card expiry.

## Limits

This projection assumes one complete fixed roster of up to 1,000 Cards for one meme, trusted account observations, increasing (slot, order) positions with a single timestamp per slot and an accurately reconciled liquid wallet balance. IDs are synthetic. A separate [signed VM replay](vm/README.md) executes both funded distributions, 2,001 payouts and the transfer with pinned program images. It requires an existing recipient token account for the legacy packet. Live funding, historical account reconstruction and finality remain unverified. A live adapter needs durable cross-process uniqueness, independently authorized manifests, multiple operations within a single transaction, roster changes, recoverable historical proofs, cost checks and audited custody. No authority or public interface is added.

Use the [separate roster projection](roster/README.md) whenever new Cards or collections can enter. Replacing a fixed batch with a new instance after a mint forgets existing funding and can issue a second entitlement. The roster projection reuses the same per-asset accounting, retains unpaid balances and refuses a replacement cut while distributions remain unresolved.
