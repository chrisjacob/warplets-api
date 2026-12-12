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
