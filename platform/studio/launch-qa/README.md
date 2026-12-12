# Launch protection scenarios

Run from the checkout root with Node 22.22.3.

```powershell
node --test platform/studio/launch-qa/*.test.mjs
```

This complements the [91 independent bursts](../launch/README.md) and [local devnet image replay](../../../docs/10X_METEORA_REPLAY.md). No network, key, wallet connection, real signature, clock delay or disk database is used. The SQLite warning comes from the Node test adapter.

## Results

Six local tests passed. [Continuous scenarios](continuous.test.mjs) exercise both the target and SDK schedules at each whole second from 0 through 90. Each schedule retains reserves across all steps. Competing trades add and remove tokens, paying the fee on buy input or sell output and compounding half the post-protocol fee.

- Per schedule, 182 simulated purchases met the original limits, 91 of those at a better price after another seller. Another 91 failed on output after a competing buy and 91 expired at a fee boundary or at the normal 15-second lifetime. Failed reviews stayed closed. These counts describe deliberately constructed cases and cannot estimate fill rates.
- At all 182 schedule points a constructed reserve change reached the exact minimum. One token atom below the same limit failed. Regressing RPC evidence, inconsistent same-slot prices and attempts to extend expiry also failed.
- Two lamports at the nominal 1% rate cost one lamport after upward rounding. The 50% effective debit must fail a 1% ceiling. The SDK endpoint of 1.000008% also fails. To test the rest of the SDK scenario past this mismatch, the synthetic final-second order explicitly acknowledges a 101-basis-point ceiling. Ordinary trading retains its 100-basis-point limit.

[Swap recovery](recovery.test.mjs) binds the synthetic review limits to an inert instruction digest under one stable business identity. Sixteen different packet preparations raced for the same transaction. Only one persisted. A wallet delay to the exact fee boundary invalidated the review. A separate submitted swap fixture lost its response, reloaded after expiry, received tentative confirmation, returned to unknown and then reconciled once to either success or failure. Repeated and out-of-order responses could not replace or reopen that attempt.

The fixture inserts unverified submission labels into an in-memory ledger. It checks local state transitions only. It cannot prove network finality, actual user consent, wire enforcement or duplicate prevention across unrelated order identities. A future adapter still needs trusted time, pool state, blockhash, signed message and receipt evidence, exact execution-time limits, stable order identity across reloads, and recovery of uncertain outcomes before a retry. Keep execution disabled.
