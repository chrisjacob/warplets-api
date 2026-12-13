# Local DAMM v2 liquidity evidence

Run from the repository root with the existing signed replay environment, installed Studio SDKs and both [pinned program images](../replay/pins.json) already in `../replay/.local/`.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/liquidity-proof/replay.py
```

The test uses forty equal synthetic deposits of 3 SOL. A creator signs a single withdrawal, pool initialization and permanent position lock. A trader buys at activation and sells 91 seconds later. The sole position owner claims fees. The existing LiteSVM harness verifies signatures and binary digests. No RPC, persistent keys or external wallets are involved.

[replay.py](replay.py) accepts only successful signed transactions and checks the parent instruction, direct DAMM self-invocation, event authority PDA and Anchor prefix. [verify.mjs](verify.mjs) decodes six [Meteora events](https://docs.meteora.ag/developer-guides/damm-v2/program/events) using the pinned SDK. It checks the pool, position and vault addresses, amounts, wrapped SOL backing, trader and creator deltas, and fee checkpoints against integer arithmetic. Eight altered fixtures must fail, including a correctly encoded claim event overstating the payout by one lamport.

For this fixture the two swaps leave 180,060,265 lamports in protocol fees, compound 360,120,531 lamports and accrue 360,120,532 lamports in LP fees. The locked position receives 360,120,531 lamports. Fixed-point accounting leaves one lamport in the vault.

This is evidence for one cooperative launch using the native linear scheduler, no referral and a sole LP. It does not enforce the creator's choice of withdrawal path, allocate oversubscriptions, synchronize buyer claims with activation, guarantee future LP shares, attest deployed code or establish a partnership. The native schedule reaches 1.000008% after 90 periods. This test makes no approval decision about that difference.
