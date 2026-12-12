# Does a Card transfer change native settlement?

**No, in these two executions.** Each case runs the pinned Metaplex Core, Candy Machine, Candy Guard and Meteora Presale images in one disposable LiteSVM. The same local signer mints the Card and funds the final presale escrow. Separate runs use fresh identities.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/eligibility/compare.py
```

Prepare the [offline lab](../../VM_CHECKS.md) first. Two passing comparisons mean the expected control and the incompatibility both reproduced.

## Controlled differences

Thirty-nine eligible holders each leave 1 SOL. One more holder deposits and withdraws 1 SOL in full. The remaining participant qualifies solely through a Card, deposits 1 SOL plus one lamport and withdraws that lamport. Both books end with 40 SOL. Only the second case executes a Core transfer to another wallet before the one-lamport withdrawal.

| Outcome | Original owner retained | Card transferred |
| --- | ---: | ---: |
| Studio qualifying wallets | 40 | 39 |
| Studio accepted toward liquidity | 40 SOL | 0 |
| Studio refund obligation | 0 | 40 SOL |
| Native creator proceeds | 40 wrapped SOL | 40 wrapped SOL |
| Native payment to original Card buyer after 30 days | 10M tokens | 10M tokens |
| Additional 1 SOL from that buyer in native simulation | Accepted | Accepted |

The [VM check](compare.py) executes a signed mint, deposits, withdrawals, optional transfer, creator collection and all 40 funded claims. It compares each buyer's remaining quote and token accounts with the original amounts and checks both vaults reach zero. Maximum submitted transaction size was 1,060 bytes. The **additional top-up** is a signed simulation only. In both cases the simulated quote vault increased by exactly 1 SOL. Sale, quote vault and buyer balance were unchanged after simulation. The Studio case rejects further deposits from both owners after transfer. No native deposit by the successor was attempted.

The [independent projection](studio.mjs) decodes the Core account at opening, immediately before the second withdrawal and at close, verifying the program, collection, asset owner and cut times. It feeds that result into the [regular rehearsal](../../settlement/failure.mjs). In the transferred case the buyer loses eligibility, the spent Card cannot admit the successor, and the original buyer retains the right to a full net refund. The [separate signed refund rehearsal](../../settlement/transfers/README.md) checks those payouts using a synthetic escrow.

The Core mint and transfer are executed program instructions. The fixture assigns a qualifying level and launch index. It does not verify a live reveal, holder registry, USD price, chain finality, liquidity or custody. The native account has no connection to the Studio eligibility journal. The test addresses this specific permissioned pro-rata path.
