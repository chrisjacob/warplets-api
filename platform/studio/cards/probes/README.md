# Paid Core mints and verified Card draws in LiteSVM

Offline lab only. With the existing pinned Node dependencies in this folder and `platform/beacon`, solders 0.29.0 and all three cached images matching `pins.json`, run these from this folder. [Core evidence](../../../../docs/10X_CORE_EVIDENCE.md) records the fixture and versions.

```powershell
node --no-addons --test sdk.probe.mjs ../recovery/replay.spec.mjs ../integration/journal.spec.mjs
.\.local\lab\Scripts\python.exe -I replay.py
.\.local\lab\Scripts\python.exe -I bound.py
```

The original 1,000-mint exercise remains separate. The last command runs two new private sessions, each with a fresh VM, disposable keys and in-memory SQLite. The local Python process holds all signing keys. The Node child receives simulated public observations and transactions over pipes. No real accounts or network calls are needed.

- **Mint.** The buyer pays 10,000,000 lamports through Candy Guard plus fees and rent. The checker verifies the signed transaction, original payment destination and delta, machine count, guard, wallet counter and neutral asset. A later signed Core update installs the exact verified Level, Model, Backdrop and Symbol. A rejected reveal leaves the original mint paid and unrevealed. It cannot roll that earlier transaction back.
- **Upgrade.** Two buyer-paid mints have explicitly trusted 1X seed traits. The journal models the original $2 combined upgrade for a 1X pair. An illustrative 123,456-lamport transfer exercises atomicity only. It has no conversion rate or production price meaning. A single signed transaction transfers that amount and updates both assets, preserving primary artwork. A holder-only second write fails at instruction 2. Both raw accounts and buyer and destination balances stay unchanged. The administrator pays transaction fees on update attempts.
- **Reconciliation.** The request ID includes the original mint evidence digest. A signed Memo binds the reviewed draw, proof, original assets and payments, expected journal successor and illustrative amount. The private recovery gate compares signatures and exact instructions against that plan, decodes both Core states with the SDK and checks payment deltas. Each session rejects a bad mint destination, mismatched credit, stale asset and substituted proof. After successful VM execution a forced SQLite failure leaves the prior head. Rechecking the retained observation posts exactly once without another payment. A final retry skips the gate. Example successful sizes were 446 bytes for reveal and 707 for upgrade. Trait lengths vary between runs.

Both sessions use the same historical Quicknet round 30,000,000 independently. They cannot demonstrate a sequence of fresh random rounds, unbiased commitment timing, fair ordering or mandatory completion. The journal starts minted weight at reveal in this exercise. A trusted single writer supplies VM status, clock and snapshots. Memo records a digest and enforces no semantics. Core authority can bypass local checks. The gate is optional for existing trusted recovery callers. Neither the VM observations nor the gate survive a lost process here. Never resubmit on uncertain status or expose staged draws as a preview. No production payment policy, crash-proof settlement or real custody is established.
