# Optional offline VM checks

Run from the repository root on a machine with a prepared, trusted local lab.

```powershell
node platform/studio/vm-check.mjs --check
node platform/studio/vm-check.mjs
node platform/studio/vm-check.mjs --full
```

- `--check` checks the full set of prerequisites, including Node imports and a fresh LiteSVM with signature verification. It runs zero replay cases.
- The default runs seven cases serially. The explicit Meteora baseline covers failed and successful sales and pool locking. Burn, Stake, owner claims, a three-Card batch, regular activation and the regular/founding sale cycle follow.
- `--full` runs those seven plus twenty-four more. These cover founding activation, the Community continuation, Core sellout and bound draws, 1,000-Card legacy and v0 claim batches, the [one-lamport presale boundary](meteora/boundary/README.md), [all eight native comparisons](meteora/eight/README.md), [buyer-only exits](meteora/eight/README.md#exit-with-no-operator), [DAMM event reconciliation](meteora/liquidity-proof/README.md), [same-transaction opening](meteora/atomic-open/README.md), [opening with native vesting](meteora/atomic-vesting/README.md), [modeled escrow payments](escrow/README.md#signed-wallet-payments), [founding close timing](meteora/early/README.md), [Core ownership at settlement](meteora/eligibility/README.md), [failed-sale refunds](settlement/transfers/README.md), schedules, guarded buys, versioned pool locking and reserve funding, both vesting proof depths, [Core cutoff timing](escrow/README.md#ownership-at-the-exact-cutoff) and [Core listener availability](escrow/README.md#core-listener-availability). Allow time for thousands of local transactions.

Exit **0** means the requested checks completed. **2** means a prerequisite was unavailable, such as a missing lab, cached image or dependency. **1** means failure, including a pin mismatch, invalid arguments or a replay error. Failure takes precedence. Every mode checks its prerequisites first. The first failing replay stops the run.

The [custom recovery experiment](escrow/recovery/README.md) is separate. Its optional Windows compiler and offline cache are outside the 31 exercises.

## Local inputs

Use Node 22.16+ and the isolated Python 3.10+ environment in `cards/probes/.local/lab` with [solders 0.29.0](cards/probes/requirements-win64.txt). The check compares the bundled SPL Token program to the Stake lab SHA-256. Six additional cached programs must match the [Core](cards/probes/pins.json), [Rewards](claims/pins.json) and [Meteora](meteora/replay/pins.json) manifests. Each image belongs in the manifest directory's `.local/<program-id>.so`.

The runner checks direct package versions and imports in [Core](cards/probes/package.json) and [Meteora](meteora/package.json). Full and prerequisite-only runs also check [beacon](../beacon/package.json) and its historical Quicknet fixture. The bound draw replay verifies the proof itself.

The [allowlist](vm-check.mjs) accepts no custom paths or forwarded flags. It has no installer, download, live inspection or example-writing mode. Cases use disposable simulated accounts. The runner trusts the checkout and local dependencies and provides no operating-system network isolation. Passing checks establish only the tested local behavior.
