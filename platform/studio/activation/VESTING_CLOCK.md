# Trading and vesting must share one start second

**Hold live release.** The [private activation rehearsal](rehearse.mjs) already builds the 30-day schedule from the inspected activation second. The [versioned all-reserve experiment](../meteora/versioned/reserves.py) instead proposes a future start before any trade can be observed. The two paths need different evidence.

* Before the all-reserve packet is signed, [the isolated SDK probe](clock.probe.mjs) decodes and round-trips the actual DAMM initializer, verifies timestamp mode and compares its activation point with the vesting interval. Agreement leaves `activationObserved` and `executable` false.
* In the [same-mint cycle](bridge.mjs), the inspector verifies the signed pool creation, locked position, activation-time swap and corresponding local poststates. The VM also checks a buy one second earlier fails. If a forecast is supplied to the private rehearsal, a conflict vetoes the transition while the sale remains pending. The reviewed sale still determines every allocation. The bridge checks the final structured plan again before returning it.
* [The shared check](vesting-clock.mjs) compares both header times and every encoded linear leaf against the supplied trading second and exactly 2,592,000 seconds later. It can reject a mismatch. It neither authenticates the clock nor validates the funding root or ownership. Those remain separate checks. The end of vesting does not expire claims.

## Offline results

The private tests rejected a one-second mismatch in either direction, a 60-second delay, a shortened end, missing leaves and an isolated one-second change to either time in the last beneficiary payload. All kept the sale pending. Regular and founding same-mint runs each reconciled 102 signed payments across 100 recipients to 400 million tokens. The failure run refunded all 100 deposits.

In the versioned experiment the matching packet occupied 1,046 bytes. The simulated successful swap clock matched the plan. A one-second delay stopped before signing the combined packet. The same check stopped a 60-second delay. The original isolated negative control deliberately continued without that protection and paid 115,740,740,740 atoms 30 seconds before trading while DAMM rejected the buy. Even a matching future timestamp cannot guarantee an enabled, tradable pool. A local decision cannot constrain an independent signer or make two programs enforce each other's conditions. Live use requires a separately established enforceable activation gate and recovery path.

From the repository root using the existing pinned VM, SDK dependencies and cached program images, run the following.

```powershell
node --test platform/studio/activation/evidence.test.mjs platform/studio/activation/rehearse.test.mjs
& './platform/studio/cards/probes/.local/lab/Scripts/python.exe' -I -u platform/studio/activation/cycle.py
& './platform/studio/cards/probes/.local/lab/Scripts/python.exe' -I -u platform/studio/meteora/versioned/reserves.py
```

### Allocation integrity

The private transition also verifies the number, order, wallets, token quantities and encoded payloads of a supplied forecast against the reviewed sale before activation. The forecast cannot select a payout root. [Tree construction](../vesting/tree.mjs) independently re-encodes the beneficiary, amount and interval from each row before hashing. Run `node --no-addons --test platform/studio/vesting/tree.probe.mjs platform/studio/activation/rehearse.test.mjs platform/studio/vesting/allocations.test.mjs` with the optional SDKs installed. An independently retained source digest and full verification of the proposed on-chain tree and distributor remain necessary.
