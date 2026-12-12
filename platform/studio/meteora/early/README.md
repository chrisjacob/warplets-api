# Founding target versus native pro-rata deadline

**Gate 2 remains blocked.** A 30-day permissioned pro-rata vault kept the buyer withdrawal window open past a synthetic day-three notice. Reaching the maximum did not let the creator collect early.

From the checkout root use the [existing cached replay prerequisites](../../../../docs/10X_METEORA_REPLAY.md), including solders 0.29.0 and the isolated Presale 0.1.1 SDK. No downloads, RPC or external signing are required.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I platform/studio/meteora/early/compare.py
```

The [shared harness](../replay/replay.py) checks the cached program images and requires signature verification. Forty eligible VM buyers deposit 10 SOL each plus 0.01 SOL extra from the first. The hypothetical price is US$100/SOL. The [Studio comparison](founding.mjs) records prior notice, rejects a close one second early and permits a manual close at day three. It reserves 400 SOL for pool activation and 0.01 SOL for the buyer. No funds are released by the Studio model.

| Native test | Observed result |
| --- | --- |
| Configure 365 days and the actual 366-day anniversary from November 2023 | Both rejected with `InvalidPresaleInfo` |
| Day three at 400.01 SOL | `PresaleNotOpenForWithdraw` (6013) |
| One second later | Buyer retrieves 0.01 SOL. Creator still rejected at exactly 400 SOL |
| One second before day 30 | Creator still rejected |
| Day 30 exactly | Creator receives 400 wrapped SOL. Quote vault empty |
| One second later with a fresh blockhash | `CreatorAlreadyWithdrawn` |

The SDK builds creator withdrawals only for ended sales. The offline serializer uses day 30 to prepare the instruction from the current account bytes. The VM clock moves forward only. A fresh build at the actual deadline must yield identical instructions. Rejected attempts leave the checked vault, presale and token accounts unchanged. Local network fees are separate. Maximum signed packet size was 856 bytes.

A passing run confirms the timing mismatch on the pinned image. The public target exists only in the Studio fixture. This tests the ordinary creator withdrawal path without pool activation, production custody or a claim that all possible programs behave identically.
