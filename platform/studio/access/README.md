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
- Public queries use an exact wallet and return true, false or null (no local list), version and local execution status. No flag, cohort, wallet inventory or review reason is returned. A syntactically valid address is insufficient proof of wallet control. Share the checker URL without a wallet address. The leaderboard returns abbreviated labels. Restrict `ownHolderRank` to the authenticated wallet.

## Regular launch fixtures

Keep the same envelope and replace `entries` with fields for each action. Use a new launch ID, `kind` of `regular` and an opaque private `evidence` reference. Use only trusted, locally generated test transcripts. Never forward user-supplied assertions from a public route.

| Action | Fields and behavior |
| --- | --- |
| `observe` | `latestIndex` is the prior successful launch count, fixed for this presale. Set the finalized fixture `slot`, UTC second `at`, and `cards` with canonical `asset`, owner `wallet`, `level`, original `launchIndex` and `mintedAt` in UTC seconds. Import active released Cards first. A later unused transfer moves access unless the old owner has another route. Observe all transfers and Level changes in increasing slot order. No automatic founding access. |
| `snapshot` | Use once after Card observations. Supply `snapshotMs` and `histories` with one per registered wallet and meme. Each has `wallet`, `meme`, `decimals`, `registeredAtMs`, `throughMs` equal to the cutoff, `complete: true` and ordered `events`. Each event has `atMs` and atomic post-transaction `walletUnits`, `stakedUnits` and optional `unvestedUnits` as unsigned decimal strings. Use claimed wallet and staked balances only. Include historical backfill and every intraday change. The best meme score wins. Ties use earliest qualification then SHA-256 of the wallet with a fixed namespace. Fill remaining places by rank. |
| `fund` | Supply the `wallet`, `slot` and, when an eligible Card is present, selected `asset` observed at that same slot. One local first-funding receipt per wallet and launch. It pins that participant and consumes the selected Card for this launch, including after transfer. Subsequent commitment changes are outside this admission receipt. |

These transcripts cannot verify finality, source completeness, collection identity, ownership, slot ordering within a block or real escrow admission. Require verified evidence and atomic checks in the deployed protocol before allowing deposits. The local rule requiring a Card route when present, the tie hash, and the overflow evidence workflow are reversible implementation assumptions.
