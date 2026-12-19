# Private founding presale rehearsal

Run from the transition repository root with Node 22.22.3. No inputs, credentials or wallets are needed. The only database is in memory. Node may report experimental SQLite support.

```powershell
node platform/studio/operators/founding-demo.mjs
node --test platform/studio/operators/founding.test.mjs
```

## Three simulated outcomes

[The example](founding-demo.mjs) announces the policy a day before the synthetic opening on 29 February 2028 at 15:00 UTC. The earliest manual close coincides with the three-day target in this example. The hard deadline is 28 February 2029 at 15:00 UTC. The assumed opening rate is USD 100 per SOL.

At the three-day target 39 eligible wallets have committed 40 SOL. Early settlement fails. One day later a curated expansion adds one unique address alongside duplicate entries. When it funds 1 SOL, all 40 wallets can accept 1 SOL each under the allocation cap. Otherwise the sale stays open until the deadline.

| Outcome | Eligible funded | Final accepted | Final returned | Presale tokens claimed |
| --- | ---: | ---: | ---: | ---: |
| Early close, pool activated 14 seconds later | 40 | 40 SOL | 1 SOL | 400 million |
| No new deposit, deadline failure | 39 | 0 SOL | 40 SOL | 0 |
| Early close, no pool, 40 SOL fully recovered | 40 | 0 SOL | 41 SOL | 0 |

The CLI reports integer lamports and token atoms as strings, timestamps as UTC seconds and aggregate outcomes only. It retries every recorded event, reconciles balances and audits the admission journal. The separate 10,001-address test checks founding capacity. An address on a list says nothing about demand, awareness or unique people.

## Private interface

[FoundingRehearsal](founding.mjs) uses [Sale](../sale.mjs) and the [versioned admission database](../access/README.md). See [D30, D35 and D37](../../../DECISIONS.md) and [the approved economics](../../../TOKENOMICS.md).

- Construct with `saleId`, `opensAt`, `publishedAt`, `noticeAt`, `noticeEvidence`, `usdMicrosPerSol` and `observedAt`. Pass `mantissa`, `exponent` and `rounded` when available to retain original precision. For this rehearsal the policy must be published by opening. From 19 December 2026, require a viable close exactly at the announced UTC second, at least 72 hours after opening. Missing the target requires fresh notice for any subsequent early close. The hard stop is the first UTC anniversary, with 29 February clamped to 28 February if necessary. The verified opening must occur from actual close up to but excluding close plus 3,600 seconds. A later observation cannot extend either deadline.
- `terms` exposes the opening terms, target, deadline and notice. `terms.noticeDigest` binds the sale ID, opening, deadline, publication, earliest manual close and an opaque evidence reference. Retain this pin separately from the access digest and price evidence. These hashes cannot establish actual public notice, authorization or a valid oracle signature.
- To move a target later, use `postpone` with `priorDigest`, the new `noticeAt`, a fresh `noticeEvidence` and the current `expectedVersion`. Publish at least 24 hours before the replacement target. No notice extends the hard stop. The standalone historical notice verifier does not authenticate a chain of replacements.
- `observe(event)` takes a private synthetic event with `saleId`, `eventId`, `at` and `kind`. Exact retries return their original receipts. The `import`, `deposit` and `close` events require `expectedVersion` equal to `version`. This version advances on imports, screens, decisions and first funding. Use nondecreasing positive slots for deposits and close.
- `screen` records private grouped evidence. `review` changes the risk status with a separate evidence reference. Both require expectedVersion. They never provide an admission route, and cannot revoke an existing funded participant. Shared funding alone is informational.
- `import` appends reviewed `entries` from policy publication until close. Risk flags hold addresses for review. No automatic access from Cards, holder snapshots, historical affiliation or a public phase. Duplicate routes confer no extra allowance. `deposit` takes `wallet`, `amount` in lamports as a BigInt and `slot`. A rejected deposit rolls back first funding. `withdraw` uses wallet and amount before close. `close` uses the slot, rechecks current admission and applies the capped uniform-price sale. An unsuccessful early attempt leaves the sale open.
- `admission(wallet)`, `demand()`, `balance(wallet, at)` and `audit()` are private inspection methods. `privateSettlement()` returns a detached copy of a pending successful close. Keep its allocation rows private. `activate`, `recover`, `claim` and `refund` use the existing Sale events. Activation must occur within 60 minutes of the actual close or the hard deadline, whichever comes first. Pending refunds stay blocked until verified activation or recovery of all accepted SOL. Vesting starts at actual activation. Start a new independent sale after failure. No commitment rolls over.
- Call `dispose()` to discard the run. The rehearsal trusts synthetic observations and event identities. No chain custody, actual marketplace order, launch, refund, proof of ownership, public authority or payment is established.
