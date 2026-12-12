# Atomic open control

Run from the repository root with the existing offline lab, cached SDK and [hash-pinned images](../replay/pins.json).

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/atomic-open/replay.py
```

Nine fresh LiteSVMs (solders 0.29.0) use the existing [market](../replay/replay.py) and [frozen lookup](../versioned/lookup.py). The pinned DAMM v2 SDK 1.5.1 encodes an exact-input swap. The [exact-10](../schedule/schedules.mjs) staircase is a lab hypothesis only, falling from 90% to 1% in ten 9-second steps with dynamic fees off. No launch policy changes.

## Observations

One signed v0 packet contains 15 instructions, including a synthetic treasury transfer, SOL wrapping, 400M-token pool initialization, permanent position lock and an unrelated trader's 1 SOL buy. Signers are treasury, creator/fee payer, LP position mint and trader. All keys stay in memory. Times below are seconds from 1700000000.

| Activation field | SOL seed | Execution offsets | Result |
| --- | ---: | --- | --- |
| Explicit | 120 | −1 | Swap failed with PoolDisabled |
| Explicit | 120 | 0 | Success |
| Explicit | 120 | +1 | Initialization failed with InvalidActivationPoint |
| Null | 120 | −1, 0, +1, +100 | Each stored its execution second and succeeded |
| Null | 40, 400 | 0 | Both succeeded |

Every success stored the execution time, locked all provider liquidity above the protocol's `100 << 64` deduction and charged the opening 90%. Floor output in 9-decimal base units is `400000000000000000 × 0.1 / (seed SOL + 0.1)`, giving 997506234413965, 333055786844296 and 99975006248437 for 40, 120 and 400 SOL. A one-unit stricter minimum failed before each successful retry. All nine failed openings restored every writable account except the payer's transaction fee.

## Packet and cost observations

* 36 setup transactions (mint and lookup creation, extension and freeze per VM), 16 opening attempts (7 successful, 9 rejected) and 7 rejected duplicate sends, excluding simulations and VM funding.
* Explicit/null signed bytes were 976/968 with 16 warmed lookup entries versus 1436/1428 legacy. Table rent was 4,844,160 lamports.
* One run measured 174,299–194,608 CU on success. Addresses vary. At 600,000 CU limit and 1 microlamport/CU, each opening cost 20,001 lamports in fees. Successful creator debit including fee was 24,665,361 lamports. Trader paid 1 SOL plus 2,039,280 for its token account. Setup is separate.

Null permits early or late starts. This control proves local atomicity only. It cannot enforce a public start, independent buyer participation, Presale custody, vesting or launch availability. The trader must co-sign. Existing activation receipts still require separate events.
