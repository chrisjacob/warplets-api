# Local studio access

A wallet on a list has permission in a **local simulation**. A listing says nothing about awareness, future demand, capital, unique humans or partnerships. No wallet discovery, messaging, network reads, D1 writes, transaction authority or production migrations occur here.

## Curated imports

Run from the repository root. Tested with Node 22.22.3. Keep private JSON under the ignored `platform/.local/` directory. Use synthetic fixtures only. The private database is `platform/.local/studio.sqlite`. The operator is the local file owner. The supplied operator ID is an audit label and carries no hosted privileges.

Save this example as `platform/.local/cohort.json`, substituting a synthetic test address for the placeholder. The first launch ID used by the studio is `founding`.

```json
{
  "launchId": "founding",
  "kind": "founding",
  "operator": "qa",
  "requestId": "cohort-1",
  "expectedVersion": 0,
  "action": "import",
  "entries": [
    { "wallet": "<canonical Solana address>", "cohort": "long-term-holders" }
  ]
}
```

```powershell
node platform/studio/access/cli.mjs preview platform/.local/cohort.json
$digest = Read-Host 'Enter the reviewed preview digest'
node platform/studio/access/cli.mjs apply platform/.local/cohort.json $digest
node platform/studio/access/cli.mjs audit founding
node --test platform/studio/access/*.test.mjs
```

Review the private input, projected count and version before passing the preview digest to apply. Preview rolls back all changes. A changed input, previous receipt chain or result changes the digest. Identical request IDs recover the original receipt only for matching command data. Use the returned version and a fresh request ID to expand the list. Launch kind stays fixed. Local audit replays one launch in memory and checks materialized wallets, ranks and Cards. Keep the original private commands independently for recovery. Hashes detect inconsistencies but cannot establish who wrote the database.

- Allow up to 20,000 entries per import and 16 MiB per file. Append multiple batches as needed. Duplicates share one route and all source labels stay in the private journal. No founding 10K ceiling. For a regular launch any increase above the combined 10,000 target requires an explicit `overflowEvidence` reference.
- Optional `flags` contain one to sixteen private risk labels. A flag holds the address for review across all routes. A clean duplicate cannot erase a flag or an exclusion. A common funding source alone is insufficient to infer abuse. Use manual assessment and retain the supporting evidence privately. To record a decision replace `entries` with `wallet`, `evidence` and `decision` (clear, held or excluded) and set `action` to `review`. Flagging or excluding an already funded wallet fails closed pending separate investigation. No automatic revocation.
- Public queries use an exact wallet and return continuing eligibility at the last observation, version and local execution status. A missing journal returns null. A screen-only journal contains no admitted routes and returns false. No funding flag, cohort, wallet inventory or review reason is returned. A syntactically valid address is insufficient proof of wallet control. Share the checker URL without a wallet address. The leaderboard returns abbreviated labels. Restrict `ownHolderRank` to the authenticated wallet.

## Private association review

Use `screen` to record an operator-reviewed group without importing anyone into a curated cohort. A single example for the second version follows. Use the same preview, apply and audit commands above.

```json
{
  "launchId": "founding",
  "kind": "founding",
  "operator": "qa",
  "requestId": "review-group-1",
  "expectedVersion": 1,
  "action": "screen",
  "wallets": ["<first synthetic address>", "<second synthetic address>"],
  "flags": ["direct-transfer", "timing-pattern"],
  "evidence": "case-1",
  "hold": ["<second synthetic address>"]
}
```

Record at least two distinct wallets. Repeated addresses count once. Use an opaque evidence reference and keep the evidence itself private. Accepted signals are `shared-funding`, `exchange-withdrawal`, `direct-transfer`, `timing-pattern`, `repeated-source` and `verified-social`. Operators supply these observations. There is no automatic discovery, inference of common ownership or propagation to other groups.

Omit `hold` to log evidence only. Shared funding and exchange withdrawal alone are informational in this command. A discretionary hold must name a subset of the group and include another signal. Existing exclusions remain. Including a funded address in `hold` rejects the batch. A subsequent `review` with fresh evidence may clear a decision after appeal or exclude an unfunded wallet. Clearing a screened address restores any existing qualifying route without creating a new one. A later deliberate curated import is a separate operation.

## Regular launch fixtures

Keep the same envelope and replace `entries` with fields for each action. Use a new launch ID, `kind` of `regular` and an opaque private `evidence` reference. Use only trusted, locally generated test transcripts. Never forward user-supplied assertions from a public route.

| Action | Fields and behavior |
| --- | --- |
| `observe` | `latestIndex` is the prior successful launch count, fixed for this presale. Set the finalized fixture `slot`, UTC second `at`, and `cards` with canonical `asset`, owner `wallet`, `level`, original `launchIndex` and `mintedAt` in UTC seconds. Import active released Cards first. A later unused transfer moves access unless the old owner has another route. Observe all transfers and Level changes in increasing slot order. No automatic founding access. |
| `snapshot` | Use once after Card observations. Supply `snapshotMs` and `histories` with one per registered wallet and meme. Each has `wallet`, `meme`, `decimals`, `registeredAtMs`, `throughMs` equal to the cutoff, `complete: true` and ordered `events`. Each event has `atMs` and atomic post-transaction `walletUnits`, `stakedUnits` and optional `unvestedUnits` as unsigned decimal strings. Use claimed wallet and staked balances only. Include historical backfill and every intraday change. The best meme score wins. Ties use earliest qualification then SHA-256 of the wallet with a fixed namespace. Fill remaining places by rank. |
| `fund` | Supply the `wallet`, `slot` and, when an eligible Card is present, selected `asset` observed at that same slot. One local first-funding receipt per wallet and launch. It protects that place and consumes the selected Card for this launch, including after transfer. Subsequent commitment changes are outside this admission receipt. |

**Empty observations.** If there are no minted Cards or no registered holders, use `cards: []` or `histories: []` with both `complete: true` and `emptyAttested: true` on the corresponding command. Keep the evidence reference and normal time and slot fields. These extra command fields are reserved for empty sets. An empty registry freezes the snapshot. An empty Card observation requires a new slot and cannot omit any previously seen Card, even an inactive one.

**Continuing eligibility.** The private `admissionState` distinguishes a protected place (`admitted`), first funding (`funded`) and present eligibility (`eligible`). The historical receipt field `eligibleCount` counts protected places for capacity. A funded participant needs an independent static route or current ownership of the same active Card for further deposits and final qualification. An inactive or transferred Card alone qualifies neither its original depositor nor its next owner. Reacquiring it while active can restore eligibility. Substitution of a different Card remains unresolved and is disabled in this rehearsal. A loss of eligibility never erases the funding receipt or prevents a timely withdrawal. See the [regular presale rehearsal](../operators/README.md) for close and refund handling.

These transcripts cannot verify finality, source completeness, collection identity, ownership, slot ordering within a block or real escrow admission. Require verified evidence and atomic checks in the deployed protocol before allowing deposits. The local rule requiring a Card route when present, the tie hash, and the overflow evidence workflow are reversible implementation assumptions.

[Reconstruct the holder snapshot](history/README.md) from a bounded private fixture with separately pinned initial and final state. Movements within a transaction are atomic. Two transactions within a single second remain separate observations. A registration can include earlier holding history only when the capture supplies that history.

## Paging across a changed preview

The local holder response includes the current eligibility list version and an opaque `snapshotKey` when there is a ranked snapshot. The Studio sends it as `expectedSnapshot` on both Next and Previous. The key changes after a server restart or reopened ranking connection, even at an identical snapshot time. A mismatched key returns HTTP 412 with no rank or wallet. Restart from the first page. Earlier API callers that omit the optional key cannot rely on this check.

The read-only transaction keeps the page, personal rank and public eligibility version together. A later eligibility import can change that version while the ranking remains frozen. On observing an updated version, the UI invalidates an earlier answer and asks for a manual recheck. It does not submit the address again automatically. Changes are detected when a response is received. There is no background refresh. Eligibility at deposit and close still needs independent checks.
