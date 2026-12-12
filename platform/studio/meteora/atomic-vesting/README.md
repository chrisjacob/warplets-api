# Atomic opening with native vesting

Run from the repository root with solders 0.29.0, the cached Meteora SDK and the existing pinned [DAMM](../replay/pins.json) and [Rewards](../../claims/pins.json) images.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/atomic-vesting/replay.py
```

Two fresh, signature-checking LiteSVMs combine the [100-wallet forecast](../versioned/forecast.mjs), [distribution](../../vesting/distribution.py), [frozen lookup](../versioned/lookup.py) and [fixed-time buy](../atomic-open/packets.mjs). The local verifier compares every vesting leaf’s 30-day interval with the initializer before signing. The forecast remains ineligible for an activation receipt.

## What fit

* The original 19 instructions measured 1,881 legacy and 1,235 v0 bytes. The latter exceeds 1,232 by three bytes. Neither oversized packet was sent.
* Mint setup already created and funded the creator’s base token account. After checking its mint, owner, delegate, balance and exact idempotent creation instruction, the runner omits only that instruction. Both trader account operations remain. The result measures 1,871 legacy and **1,225 v0 bytes**, seven bytes spare.
* The 18 instructions require five signatures from the synthetic treasury, creator/fee payer, position mint, distribution seed and separate trader. Each VM prepares the mint, four empty destination accounts and a warmed, frozen 22-key lookup in six setup transactions. Lookup rent was 6,180,480 lamports.
* Five opening attempts each incurred 25,001 lamports in VM fees. Two runs measured 198,309 and 192,309 CU on success with a 600,000 CU limit. Creator debit including fee was 28,728,041 lamports. The trader paid 1 SOL plus account rent. These local observations exclude setup, duplicates and subsequent claims.

## Clock and rollback

| Offset | Attempt | Observed result |
| --- | --- | --- |
| +1 s, separate VM | Exact | DAMM initializer rejected 6011 |
| −1 s | Exact | Swap rejected 6003 after distribution funding |
| 0 s | Distribution short one atom | Rewards rejected 5 |
| 0 s | Minimum out one atom high | Swap rejected 6002 |
| 0 s | Exact | Success, duplicate refused |

Each rejection restored every writable account except the payer’s fee. No distribution, vesting vault or pool survived. Success conserved the billion-token supply across 400M for vesting, 400M for liquidity before the buy and 100M/50M/50M for three other reserves. The pool permanently locked all provider liquidity and opened with 120 SOL. The 1 SOL buy received 333055786844296 base units at the 90% cliff. A one-atom claim at activation failed. One second later the first 10M-token beneficiary received 3858024691 atoms, rounded down.

## Limits

Only this exact signed composition couples vesting funding to the swap. The programs do not independently bind the root to the pool or prevent separate funding. A shifted root still needs an independent veto. Exact-second landing, trader co-signing and coordination remain unresolved. A missed time needs a new validated forecast and signatures. This uses synthetic custody and the experimental ten-step schedule. It proves neither fair public access nor Presale settlement and issues no production authorization.
