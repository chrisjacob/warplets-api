# Scaled native Presale refund exercise

[adapter.mjs](adapter.mjs) returns unsigned instructions from the installed Meteora Presale 0.1.1 and SPL Token SDKs. [adapter.py](adapter.py) independently derives the addresses, instruction bytes, account order and role flags from the fixed profile, then compares the full response. Only public keys, rent, time and public account data enter the adapter. Neither file submits transactions or connects to RPC. [replay.py](replay.py) signs disposable fixtures in LiteSVM with the [pinned Presale image](../replay/pins.json).

## Run the offline comparison

From the checkout root with the [existing VM dependencies](../../VM_CHECKS.md#local-inputs) and the Presale image in `../replay/.local/` relative to this directory, run

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/devnet-refund/replay.py
```

The synthetic mint has nine decimals, one billion tokens and no mint or freeze authority after setup. One authority-approved buyer has a 250,000-lamport cap. The 1,000,000-lamport minimum ensures this position alone cannot succeed. The sale ceiling is 10,000,000 lamports. The single registry charges zero deposit fees. This exercise does not implement the [approved eight books](../eight/README.md), dynamic supply cap, 40-wallet gate, Card access, successful settlement, opening or liquidity lock.

## Public adapter contract

Load the Python adapter with `run_path`. Use `sdk(creator=..., mint=..., base=..., buyer=..., mint_rent=..., start=...)` as `build`. Four distinct solders public keys, the rent exemption for an 82-byte mint and an integer UTC start time are required. The end is exactly 240 seconds later. For a separate Devnet rehearsal allow roughly 90–120 seconds from finalized cluster time to start. Never repeat an uncertain submission without reconciling the original signature and resulting state.

| Call | Time | Signers | Expected effect |
| --- | --- | --- | --- |
| `build("setup")["mint"]` | Before start | Creator and mint | Issue synthetic classic SPL supply. Revoke mint authority |
| `build("setup")["initialize"]` | Before start | Creator and base | Send 400 million synthetic tokens to the sale vault |
| `build("admit", state=..., now=...)` | From start, before end | Creator and base | Create the operator, admit this buyer with the creator paying rent, then revoke atomically |
| `build("deposit", ...)` | Before end | Buyer | Wrap and deposit 250,000 lamports. Close the temporary wSOL account to its owner |
| `build("withdraw", ...)` | Before end | Buyer | Return 50,000 lamports as wSOL to the buyer's associated account |
| `build("refund", ...)` | At or after end | Buyer | Return the remaining 200,000 lamports as wSOL |
| `build("inspect", ...)` | After recovery | None | Validate a settled escrow and return no instructions |

All calls return `addresses`. After setup, read `packets` from the result and convert with `instructions(packets)`. Use the 1,272-byte sale data as `state` and the finalized cluster Clock timestamp as `now`. From deposit onward also pass the 200-byte `escrow` data. If no partial withdrawal landed and the full 250,000-lamport position remains, use `refundFull` and `inspectFull` after end. The adapter includes no creator withdrawal or claim path.

Any external driver must verify Devnet genesis, program identities, rent, fresh unshared keys, account addresses, owners, balances, finality and clock independently. Require an absent buyer wSOL associated account before deposit. Reconcile the wSOL amount and backing lamports separately from fees and account rent. No unwrapping or rent reclamation is included. The harness discards all signing capabilities except the buyer after admission. Operator revocation alone cannot remove the creator's general ability to create a new operator.

## Local results

Four signed runs exercised the exact deadline with a partial withdrawal and a full refund one year late without that withdrawal. The rent assumptions are illustrative. Verify current Devnet rent independently. Amounts are wallet SOL reductions in lamports, including account deposits, network fees and the value returned in wSOL.

| Rent per byte with 128-byte overhead | Creator debit | Buyer debit with partial | Buyer debit without partial | Final buyer wSOL |
| ---: | ---: | ---: | ---: | ---: |
| 6,960 | 19,636,320 | 2,304,280 | 2,299,280 | 250,000 |
| 2,575 | 7,283,775 | 1,019,475 | 1,014,475 | 250,000 |

The VM began with 22 million lamports for the creator and 6 million for the buyer. The largest signed transaction measured 856 bytes. Each run retained all 400 million presale tokens in the base vault and left the quote vault empty. Simulations at one second before expiry and after recovery rejected the refund with codes 6014 and 6022. The independent check rejected a one-lamport change, a different destination, a changed signing requirement and an extra instruction. Repeated or wrong-phase requests also failed locally.

These results demonstrate the pinned native failed-sale behavior in a local simulator. A funded Devnet result requires separately recorded signatures and finalized state. No custom contract is used here.
