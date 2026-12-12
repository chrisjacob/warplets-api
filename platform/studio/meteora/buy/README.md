# Signed purchase protection checks

**Keep buying disabled.** A reviewed quote and an exact-input DAMM transaction are different commitments. The local program enforces the minimum received. Neither the retry policy, the application clock nor a separate cap on trading fees appears in that instruction. No transaction was submitted to a network.

Use the [isolated LiteSVM setup](../../../../docs/10X_METEORA_REPLAY.md) from the repository root. Run [the separate baseline](../../VM_CHECKS.md) when comparing against earlier replays. No key material, RPC access, SDK download or new accounts outside the VM are needed.

```powershell
& $python -I -u platform/studio/meteora/buy/replay.py
```

[The SDK helper](guard.mjs) checks a synthetic [local review](../../launch/protection.mjs), creates an exact-input test instruction with the original minimum, and independently decodes its three fields. They are the spend, minimum received and swap mode. For negative controls the local program is deliberately probed even when the application refused. [The runner](replay.py) verifies locally signed packets before submitting them to the private VM. It checks the token output, wrapped SOL input, updated reserves, compounding, protocol fees, unchanged permanent lock and rollback on rejection. The gate fixtures use a ten-step schedule, except for the SDK rounding check. Neither is selected for production.

| Case | Observed outcome with the pinned program |
| --- | --- |
| Minimum on a 1 SOL purchase after the fee reached 1% | 3,272,997,768,410,612 token atoms filled exactly. Asking for one more atom failed with ExceededSlippage and unchanged pool balances. |
| Competing buy of 6 SOL after another buyer signed | The 1 SOL signed purchase missed its original 1% slippage limit and failed. No balance or pool change from the failed swap. |
| Whole-lamport fee rounding | Spending two lamports cost one in fees. A local 1% cap refused. The VM delivered 3,278,898 atoms. |
| Nominal rate at second 90 of the 90-step SDK schedule | The VM charged 10,000,080 lamports on 1 SOL despite the application's 10,000,000 maximum. |
| Fee step from second 8 to second 9 | The review expired. The signed packet still filled at the lower 81.1% fee. The minimum was exceeded. |
| Ordinary quote after 15 seconds | A signed packet still filled when the local review expired exactly. Only the timestamp advanced. Its blockhash stayed valid. |
| Expired blockhash | Explicit VM blockhash expiration rejected the signed transaction with BlockhashNotFound and unchanged pool state. |
| Re-sign after uncertainty | An exact repeat failed with AlreadyProcessed. The same 0.1 SOL instructions with a new blockhash and fresh signature filled a second time for 289,656,669 atoms. |

Times, slots, inclusion delay and blockhash lifetime are independently controlled synthetic observations. These outcomes demonstrate missing guards even without an RPC fault. They do not predict inclusion rates or actual latency. Require explicit wallet consent, stable order identity, trusted state, execution-time limits and authoritative reconciliation before any retry. The [continuous rehearsal](../../launch-qa/README.md) covers broader UI and recovery behavior. The [SDK notes](../../../../docs/10X_METEORA_EVIDENCE.md) also flag wrapped SOL account closure. No claim of safe custody, schedule immutability or real finality.
