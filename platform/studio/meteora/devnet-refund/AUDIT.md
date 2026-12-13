# Independent check of the failed Devnet sale

Use the existing [isolated solders lab](../../VM_CHECKS.md#local-inputs) from the checkout root. No wallet, key files, signing or submission are involved.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/devnet-refund/audit.py
```

The [reader](audit.py) checks the fixed [public manifest](../../devnet/proof.json) against Solana Devnet. It verifies the genesis hash, finalized statuses, exact slots, transaction signatures, serialized messages, network fees and before/after account balances. It reconstructs expected [Presale instructions](https://docs.meteora.ag/developer-guides/presale-vault/program/instructions) with the local [Python reference](adapter.py). The operator must be created, used for admission and revoked in one transaction. Each subsequent deposit and payout must have only the buyer as a signer.

The signed messages establish intent. RPC metadata supplies the execution results, including token movements and the Presale events for the buyer. A single [finalized account read](https://solana.com/docs/rpc/http/getmultipleaccounts) separately checks the current program digest and upgrade authority, the sale, its registry, the buyer's escrow, mint and vault accounts, and the backing lamports for the buyer's wSOL. The creator's wSOL account can be used by other campaigns. The reader reports its current amount separately. It checks for proceeds through this sale's withdrawal flag and the observed transfers. It never requires the buyer's native fee wallet to remain untouched.

## Observed on 13 December 2026

All seven submitted transactions matched their signed messages and public records. The sale minimum was 1,000,000 lamports. The only buyer signed the deposit and each recovery transaction alone. The [public receipt](https://explorer.solana.com/tx/4vLmTrymqATSSKiR7gzUeiXHPeUFEMaJ93nQpmMd4ja1JBBERS9um1zs1azc9m6krSD6QYjAe9X1oZj2mp56WK79?cluster=devnet) landed at slot 532521362.

| Buyer action | Finalized slot | Quote vault, wSOL lamports | Buyer's wSOL after action |
| --- | ---: | ---: | ---: |
| Deposit | 532520398 | 250,000 | 0 |
| Withdraw before close | 532520482 | 200,000 | 50,000 |
| Refund after close | 532521362 | 0 | 250,000 |

The buyer spent 15,000 fee lamports and separately funded 754,475 lamports of token account rent. At finalized slot 532521959 the original buyer held the entire principal in wrapped form. The program image matched the pin, the escrow was marked refunded, the operator account was closed, mint authority was revoked, freeze authority was absent and the creator had taken no proceeds. The creator retains the ability to appoint a new operator.

Twelve altered examples in an in-memory comparison were rejected. These covered one-unit edits to the claimed amounts and schedule, the destination address, the refund signer, a changed token balance, missing refund event evidence and a changed vault owner.

## Limits

Devnet assets have no intended monetary value. This one-buyer exercise cannot demonstrate the full 10X allocation, eligibility, successful release, absence of an alternative creator path, permanent program identity, cluster consensus or general custody safety. Public RPC metadata is trusted. A later account closure, upgrade or changed wrapped balance can make the current-state check fail despite unchanged historical transactions.
