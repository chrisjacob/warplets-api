# Eight local Presale comparisons

**Gate 2 remains blocked.** The pinned Presale image disagreed with the [approved arithmetic](../../../../docs/10X_SETTLEMENT_OPTIONS.md#reusable-arithmetic-checks-for-a-candidate) on 300 of 379 wallet rows across six cases. Token amounts differed on all 300, retained quote and refunds on 260. Across these separate books 127 claims exceeded 10M tokens. Only the exact-floor and below-floor controls matched.

| Case | Changed rows | Studio accepted SOL | Native creator wSOL | Quote left in lamports | Token atoms left | Claims above 10M |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| mixed | 100 / 100 | 120 | 400 | 90 | 20 | 10 |
| rounding | 41 / 41 | 400 | 400 | 1 | 31 | 0 |
| tooFew | 39 / 39 | 0 | 78 | 0 | 16 | 39 |
| lostAccess | 40 / 40 | 0 | 40 | 0 | 0 | 0 |
| exactFloor | 0 / 40 | 40 | 40 | 0 | 0 | 0 |
| belowFloor | 0 / 39 | 0 | 0 | 0 | 0 | 0 |
| withdrawExact | 40 / 40 | 40 | 400 | 9 | 5 | 39 |
| withdrawOneMore | 40 / 40 | 0 | 400 | 9 | 25 | 39 |

## Reproduce

From the checkout root, Node 22.22.3 alone can check the [recorded amounts](observed.tsv). The three new tests and six existing comparison tests passed. The direct checker **exits 1** for the expected differences, first at `mixed / w001 / accepted_lamports`. Exit 2 means missing or invalid data.

```powershell
node --no-addons --test platform/studio/meteora/eight/observed.test.mjs platform/studio/settlement/cases.test.mjs
node platform/studio/settlement/cases.mjs check platform/studio/meteora/eight/observed.tsv
```

To replay, use the [prepared offline lab](../../VM_CHECKS.md). Tested with Python 3.14.10, solders 0.29.0, [Presale SDK and IDL 0.1.1](../../../../docs/10X_METEORA_EVIDENCE.md) and the [pinned cached Devnet images](../replay/pins.json). The [harness](../replay/replay.py) rejects disabled assertions and mismatched images. The pure JS binding warning is expected.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/eight/compare.py
```

A passing replay reproduces the mismatch. Append `--output <new-file.tsv>` for an exclusive export. The default compares in memory. Fresh runs produced the same 18,556 LF-terminated bytes, SHA-256 `91223794ea1e1f3160727d6e308a67c3d305e76250869721b72bcef9a6be8413`.

## Measurement limits

- Each case starts with a fresh signature-checking LiteSVM. Sequential labels map to buyer indices in input order. Keys are ephemeral. Each 48-hour authority-approved pro-rata sale uses one registry, a 40–400 SOL range, 100 SOL personal cap, zero deposit fee and 400M nine-decimal tokens. The US$100/SOL rate is synthetic. Native registry minimum is one lamport. All inputs already meet the Studio minimum.
- The 1,392 signed transactions include eight each for mint setup, initialization, operator approval and creator withdrawal, plus 379 admissions, 379 deposits, two pre-close withdrawals, 260 refunds and 340 claims. Largest packet was 856 bytes. VM balance seeding is excluded.
- [The replay](compare.py) reads deposit deltas and buyer escrows, subtracts withdrawals at close minus one second, then measures incremental wSOL refunds. `accepted_lamports` means net principal minus that refund, including quote left in the vault. Only the creator column measures proceeds. Transaction costs and account rent are excluded. For 41 equal bids only the last wallet loses a refund lamport relative to Studio, while all 41 token amounts differ.
- `conditional_token_units` records buyer balances after claims 30 days after close. The failed below-floor case returned all 400M unsold tokens to the creator. No pool was created. The [Node checks](observed.test.mjs) independently reproduce each observed refund and token payment by flooring its deposit share. They do not infer deployed source equivalence.
- In `lostAccess`, the final eligibility flag changes for `w040` only in the Studio input. Native escrow receives no Card update. The [separate Core control](../eligibility/README.md) executes an actual local transfer and verifies ownership. Neither exercise establishes real custody, activation, finality or authorization.

## Can multiple registries solve the mismatch?

The [instruction reference](https://docs.meteora.ag/developer-guides/presale-vault/program/instructions) allows one to five registries. The [Pro Rata formula](https://docs.meteora.ag/helper-products/presale-vault/formulas) divides overflow twice, rounding down each time. Let total deposits be D, overflow Q, registry deposits g and a buyer's share of that registry x. Its refund is floor(floor(Qg/D)x/g), at most Qx/D. Summing across registries, a buyer with total d receives at most floor(Qd/D). A single registry already achieves this upper bound.

The [offline check](registry-bounds.mjs) pins all 379 inputs, expected outputs and recorded single-registry results. At the tested 40 and 400 SOL thresholds, 169 refunds fell short. The 260 differences in quote also include excess refunds. Even letting each successful book select its ideal creator amount after close leaves 50 shortfalls across three successful books. The fourth, exact floor, matches.

| Example | Required creator SOL | Buyers below required refund even at that target | Shortfall per affected buyer in lamports |
| --- | ---: | ---: | ---: |
| Mixed deposits | 120 | 10 | 8,009,174,312 |
| Equal amounts with rounding | 400 | 1 | 1 |
| Exact withdrawal | 40 | 39 | 25,378,109 |

This result assumes one zero-fee Pro Rata sale, fixed net deposits and no external payment. Token weights, separate sales, different sale types and future programs are outside it. The [tests](registry-bounds.test.mjs) also enumerate 27,850 small partitions and raises. Only the single-registry observations here came from program execution.

```powershell
node --no-addons platform/studio/meteora/eight/registry-bounds.mjs
node --no-addons --test platform/studio/meteora/eight/registry-bounds.test.mjs platform/studio/meteora/eight/observed.test.mjs platform/studio/settlement/cases.test.mjs
```

## Exit with no operator

Run the [buyer-only rehearsal](../exit/replay.py) from the repository root with the [offline lab](../../VM_CHECKS.md) prepared.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/exit/replay.py
```

After deposits, the harness clears the signer map and retains only disposable buyers for subsequent actions. It rebuilds the buyer instructions from public account addresses and compares them against the SDK. No creator withdrawal and no pool creation occur. There were 753 single-signer attempts, including 32 expected rejections for timing or duplication. Both pre-close withdrawals worked. All 39 wallets in the below-floor book received a full wSOL refund. A buyer in each book waited 365 simulated days. All 340 buyers in books that passed the native threshold could claim tokens despite the missing pool. All wallet amounts matched the original native output, including its discrepancies.

Of 379 post-close refund attempts, 260 credited wSOL. The other 119 returned zero while buyers paid 595,000 lamports in transaction fees and funded token accounts with another 242,674,320 lamports in this VM. Account funding is distinct from fees. These calls are diagnostic only. Verify positive entitlement and destination, quote the fee and any account funding, and suppress a zero-value signing request. A successful transaction alone cannot establish that a buyer received money.

### Read-only refund preview

Before the diagnostic transaction, [the replay](../exit/replay.py) checks the SDK-decoded sale terms, the buyer's program-owned registry-zero record and the associated wSOL account. No private key or transaction enters the amount calculation. It distinguishes open, absent, previously settled, zero and positive results. In the isolated VM the one-signature fee was fixed at 5,000 lamports. The predicted amount, fee and account funding matched all 379 observed deltas. The diagnostic replay deliberately executes zero-value cases with disposable signers to measure the effect. No signing flow is exposed to users.

[Compare the amounts independently](observed.test.mjs) against the pinned close calculations. In this comparison a failed approved sale owes all net principal even when the provider classified it as successful.

| Provider quote | Approved result | Wallets |
| --- | --- | ---: |
| Zero | Nothing to refund | 40 |
| Zero | Principal still owed, 78 SOL in `tooFew` and 40 SOL in `lostAccess` | 79 |
| Positive | Smaller than the approved refund | 90 |
| Positive | Larger than the approved refund | 91 |
| Positive | Refund matches but the token allocation differs | 40 |
| Positive | Both amounts match | 39 |

Suppress zero-value prompts. A provider reporting zero does not cancel an outstanding obligation. Show the difference and retain a recovery record. For positive amounts, verify the entire settlement separately before presenting any result as complete. Fee and account funding estimates are specific to this fixture. A live check would require fresh authenticated state, actual costs, a reviewed payment path and independent confirmation of delivery. No such integration exists.
