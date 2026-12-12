# Local DAMM activation evidence · 13 December 2026 Sydney

**Verified for one synthetic standalone pool.** The pinned DAMM program created and permanently locked a 400 million token / 120 SOL position in one signed local transaction. A separate simulated trader was rejected one second before activation and received 333,055.786844296 tokens for 1 SOL at the activation second. No signature, transaction or funds were submitted to any network.

The receipt describes a specific replay. It cannot prove a real sale funded the pool, a network finalized the transactions, or all public users could trade. It must never authorize a claim or unlock real funds.

## Reproduce

Run from the checkout root using Node 22.22.3. The first check has no installed-package requirement. For the optional VM run, follow the [Meteora replay setup](10X_METEORA_REPLAY.md) for the isolated SDK workspace, solders 0.29.0 and cached hash-pinned images. Keep native Node add-ons and installation scripts disabled. The Python run uses the existing SDK, pinned-program and [fee schedule](../platform/studio/meteora/schedule/README.md) fixtures.

```powershell
node --test platform/studio/activation/evidence.test.mjs
& $python -I platform/studio/activation/replay.py

# Optional. Create an ignored public observation file exclusively.
& $python -I platform/studio/activation/replay.py --example
```

The [runner](../platform/studio/activation/replay.py) imports the same pinned VM harness. Run the baseline separately using the [offline runner](../platform/studio/VM_CHECKS.md). The default mode keeps all new inputs and outputs in memory. The optional output is `platform/.local/activation-example.json`. It contains two fields, `receipt` and `receiptSha256`. It preserves any existing file and fails if that path is occupied. The receipt contains synthetic addresses, public measurements and hashes. Keypairs stay inside Python. No raw transactions, signatures or account dumps are saved. Fresh keypairs produce a different digest each run.

**Checks passed.** Three [receipt tests](../platform/studio/activation/evidence.test.mjs), local creation and activation, eight negative raw-evidence checks and a round-trip check against the independently recorded digest. The raw checks covered both altered signatures, wrong image, wrong activation time, substituted program owner, insufficient wrapped SOL backing, a retained mint authority and a one-lamport mismatch in the expected quote.

## What the adapter checks

1. The [SDK inspector](../platform/studio/activation/inspect.probe.mjs) uses the existing bounded legacy-message decoder and strict Ed25519 provider to verify the actual packet bytes. It compares all signed instructions, account order and privileges against independently reconstructed SDK transactions. The initial transaction must have exactly the expected creator and position mint signers, token account creation, wrapped SOL funding and sync, DAMM initialization and permanent lock. The activation transaction has a distinct trader. The pinned [program image](../platform/studio/meteora/replay/pins.json) is rehashed by the VM harness before execution.
2. The inspector derives the pool, vaults, pool authority, position and position NFT account. It verifies program owners, classic SPL token mint and vault layouts, the wrapped SOL balance against its native backing, token amounts, original supply, creator inventory, and Token-2022 position ownership and authority. Both the meme mint and freeze authorities are absent. The LP position NFT instead retains the DAMM pool authority as mint authority and the pool as freeze authority, consistent with the [Meteora initializer](https://github.com/MeteoraAg/damm-v2/blob/bc7c433f8dc05196dd32344d6076437651baf1ed/programs/cp-amm/src/instructions/initialize_pool/ix_initialize_customizable_pool.rs#L125-L134). This check does not establish future control of the position NFT.
3. Both snapshots must show the same full-range compounding pool, no alternate vault, an enabled pool status, the expected timestamp and schedule, zero dynamic fee initialization, 20% protocol share and 5,000 bps compounding. This proof uses ten linear reductions of 8.9 percentage points every nine seconds. It tests the exact 90% and 1% candidate without selecting production economics.
4. Initial liquidity equals the meme token atoms times the Q64.64 square root of the initial price. The program reserves `100 << 64` as dead liquidity. Every other initial liquidity unit must be permanently locked at both pool and position levels. Unlocked and vesting liquidity and position delegate permissions must be zero.
5. At Unix second 1,699,999,999 the VM rejected the buy with `PoolDisabled` and left the inspected accounts unchanged. At 1,700,000,000 the distinct trader's successful 1 SOL buy paid a 900,000,000-lamport trading fee. The program added 180,000,000 lamports of protocol fees, 360,000,000 compounded lamports and 100,000,000 net spend to their respective accounting balances. The remaining 360,000,000 lamports accrue to LPs. The token reserve fell by the exact amount received by the trader. This swap tests availability only. Its one-atom minimum is unsuitable for real execution.

| Synthetic measurement | Value |
| --- | ---: |
| Sale ID | `regular` |
| Creation time, Unix seconds | 1,699,999,990 |
| Activation time, Unix seconds | 1,700,000,000 |
| Initial quote, lamports | 120,000,000,000 |
| Initial tokens, atoms | 400,000,000,000,000,000 |
| Initial square root price, Q64.64 integer | 10,103,697,841,695,462 |
| Total liquidity units | 4,041,479,136,678,184,800,000,000,000,000,000 |
| Dead liquidity units | 1,844,674,407,370,955,161,600 |
| Permanently locked liquidity units | 4,041,479,136,676,340,125,592,629,044,838,400 |

## Integration and limits

Use [checkActivation](../platform/studio/activation/evidence.mjs) with a separately trusted policy. Supply `saleId`, `at` (activation second), `mint`, `lpQuote` and `lpTokens` (BigInt base units from the reviewed settlement), and the independently pinned `receiptSha256`. The checker validates the exact receipt shape, digest, program, image, identity, timing, fee profile, non-executable scope, price, lock and swap arithmetic. It returns a frozen result including the account addresses, amounts and digest. It deliberately keeps `chainVerified`, `custodyVerified` and `executable` false.

The bundled digest permits transport checking only. Trusting a digest supplied by the same untrusted source as the receipt would allow substitution. The summary checker cannot re-verify signatures or account contents from hashes alone. Trust requires the separately witnessed inspector run and its exact receipt pin. The timestamps are controlled VM observations. Transaction signatures cover messages, not the poststates, wall-clock time, sale ID or settlement ledger.

This standalone test wraps SOL from a synthetic creator's balance. The [separate combined replay](10X_METEORA_REPLAY.md) showed that native presale withdrawal can be composed with pool creation and lock, and also that the creator can withdraw separately. A matching quote and mint cannot prove the route of those funds. Before any funded release, independently enforce custody, one settlement identity, correct sale-to-pool routing, actual network finality and public trading, failure recovery, launch-conditioned vesting and controls on future program or authority changes.

## Reviewed close to vesting rehearsal

Run `node --test platform/studio/activation/*.test.mjs platform/studio/vesting/*.test.mjs` for the schema, handoff and vesting checks. To repeat with a fresh VM capture on a clean checkout, record the mint and digest printed by the above `--example` run separately before running this local command.

```powershell
node platform/studio/activation/example.mjs <mint-from-runner> <sha256-from-runner>
```

[The example](../platform/studio/activation/example.mjs) uses the independent [regular settlement review](10X_SETTLEMENT_OPTIONS.md), then checks the captured position against the 120 SOL and 400M token amounts. The sale closed at 1,699,999,940, 50 seconds before pool creation. The [rehearsal](../platform/studio/activation/rehearse.mjs) models the success branch with an explicit **assumption of finality in a disposable ledger**. It refuses mismatched terms, sale identities, digests, recovered sales and early pool creation. It emits a redacted digest over the exact 100 direct vesting payloads, review and pool receipt. No beneficiary list or transaction output is printed. The result covers 400M tokens from 1,700,000,000 to 1,702,592,000 with no release before launch, and 970 SOL refundable independently. New price signatures change the review and plan digests.

The CLI deliberately connects synthetic balance records to a witnessed standalone pool. It proves agreement of observations only. It cannot prove that the 120 SOL moved from those accounts to DAMM, implement a release gate, approve a fee schedule, or authorize live claims. [A separate VM run](10X_VESTING_EVIDENCE.md) actually executed test claims on a different 41-wallet fixture.

## Independent founding replay

For the [founding rehearsal](../platform/studio/operators/founding.md), run the same pinned VM with `--founding --example` to create a separate, exclusive `platform/.local/activation-founding.json`. Record its newly printed mint and receipt SHA-256 separately. Use `node platform/studio/activation/example.mjs --founding <mint-from-runner> <sha256-from-runner>`. The original regular capture cannot stand in for this example. No capture is tracked in Git.

This path exercises the same 100-wallet bid distribution after three days and requires an extra independent digest of the published notice policy. The test history models publication a day before opening. The independent evidence check requires both the correct admission kind and the fixed earliest close. The fresh activation uses its own synthetic creator, pool and transaction signatures. The local VM has no way to enforce a prior notice or native early settlement. Every approval assumption and custody restriction above still applies.

## Single-mint payment, lock and release

[Local VM](../platform/studio/activation/cycle.py) and [private book](../platform/studio/activation/bridge.mjs) use a fresh synthetic market per case. Run from the repository root with the same pinned DAMM images, [Rewards image](../platform/studio/claims/pins.json), optional Card/market SDK dependencies and isolated solders 0.29.0 environment. No RPC calls or exported key material. The command keeps accounts in memory. The full VM suite runs the earlier native Presale Vault tests separately.

```powershell
node --no-addons --test platform/studio/activation/movement.probe.mjs
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/activation/cycle.py
```

The new test substitutes an ordinary synthetic system account for the missing capped escrow. One hundred disposable wallets send 1,090 SOL to it in the VM. The book verifies each signed transfer and checks the complete founder or regular access cut, signed synthetic price and allocation commitment. The VM then signs a single transaction for exactly 120 SOL from that account to the creator, wrapping, creating the 400M-token DAMM pool and permanently locking the initial position. The three signers are the synthetic treasury, creator and position mint. The creator covers fees and rent. The instruction prefix is mandatory for this exercise. The book rechecks the original packet against the treasury that received the deposits. A standalone receipt cannot substitute for these bytes.

The VM fixes the bidder roster before signing and retains the ordered signature, slot and time digest of each batch. The private book checks the complete packet sequence against that roster and the reviewed funding history. The VM compares the exact refund list with its original roster before simulated payouts and checks source, destination and fee payer deltas. The rollback path verifies the original manifest before payments and again at zero outstanding balance. The [failed-sale case](../platform/studio/settlement/transfers/README.md) exercises a separate deadline failure after Card eligibility changes. The two tests use distinct trusted local logs. Neither authenticates an external source.

| Simulated branch | What happened |
| --- | --- |
| Invalid final lock, regular | The last instruction failed after transfer and pool initialization. No pool, position, position mint, NFT account, wrapped-SOL creator account or reserve vault persisted. Original 1B token balance and all 1,090 SOL remained. After local recovery evidence, 100 signed refunds reconciled, no vesting. |
| Regular, 48-hour sale | After rollback a fresh signed 1,133-byte packet put 120 SOL and 400M tokens into the pool. The test buy failed one second early and succeeded at activation. Ten signed refunds returned 970 SOL. |
| Founding, published three-day close assumption | Same verified amounts and rollback. Separate mint, operator, wallets, notice and signatures. The VM has no native enforcement of the early close. |

Each activated case used the **same mint** and monotonically advancing clock for the pool, the 100 vesting allocations and three separate synthetic 100M/50M/50M reserve accounts. The initial activated pool had a one-SOL test purchase. The remaining pool balance plus the buyer's tokens, issued vesting tokens and segregated reserves reconciled to one billion. The issuer ended at zero. The irreversible lock is a program field tested in this local state, subject to the program and authority risks in the register.

The book and the [distribution runner](../platform/studio/vesting/README.md) reconciled 102 signed local claims per successful case. One wallet claimed one atom in the first second, completed half at day 15 and the remainder at day 30. The last small beneficiary waited until day 365. Claims at activation, with a presale-close start, to another destination or over the remaining entitlement failed. A one-atom funding shortfall left no distribution. The largest successful depth-seven claim was 773 bytes. Replaying an identical signed transfer or claim failed. A fresh signature from a custody authority remains a separate risk.

**Limits.** This is a trusted local coordinator with independent arithmetic and cross-language packet checks. The test operator can still sign arbitrary transfers or fail to return funds. The VM reports landing, poststates and claim observations. A signed transaction alone cannot attest to those facts. The check uses a fixed example price, a test buy with a minimal output limit, the unapproved nine-second schedule and assumed local finality. The pool transaction does not atomically fund vesting, enforce vesting activation, isolate the 200M reserves or protect buyers. It does not use a compliant native pro-rata escrow. No live custody design, market or launch is approved by a passing rehearsal.

## Can the transaction allocate the whole supply?

Yes in a second isolated simulation, **without a guarantee on when tokens become claimable**. [The versioned exercise](../platform/studio/meteora/versioned/reserves.py) uses the [lookup setup](10X_METEORA_REPLAY.md#versioned-withdrawal-initialization-and-lock) and the same mint, DAMM and Rewards binaries per case. It uses a pre-funded ordinary treasury signer in place of the previous deposit and refund rehearsal. The [prospective distribution](../platform/studio/meteora/versioned/forecast.mjs) derives 100 allocations from a reviewed but still pending regular sale. Its timestamp is deliberately a prediction. The release gate in the application is unchanged.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/meteora/versioned/reserves.py
```

Four signers and thirteen instructions including a compute limit and illustrative priority fee fit **1,046 bytes** with twenty frozen lookup addresses, compared with 1,630 legacy bytes. The table held 5,735,040 simulated rent lamports. The VM created the mint and empty community token accounts separately before the measured operation. Within the transaction the signers moved 120 SOL, wrapped it, added 400M tokens, permanently locked the initial DAMM position, separated 100M Card, 50M Stake and 50M Earn units and funded 400M presale tokens into the linear distribution. The issuer ended with zero. A one-atom underfund on instruction 13 rolled back the entire movement including the lock, treasury debit, all three reserve credits and distributor accounts. The successful runs measured 160,076 and 172,076 compute units.

With matching times a claim at activation failed, the pool traded at activation and vesting paid the correct first-second amount. With the pool scheduled sixty seconds later than the committed leaves, the same transaction still succeeded. The distributor released **115,740,740,740 atoms** halfway through that gap while DAMM refused trading. A single signed packet enforces rollback on error. It cannot establish that future public trading will occur at a preset timestamp. An audited activation condition, authority isolation and independent recovery remain mandatory. This exercise never creates a live lookup table or a releasable vesting manifest.

The [local clock check](../platform/studio/activation/VESTING_CLOCK.md) decodes and re-encodes the DAMM initializer before the simulated all-reserve signature, then checks every vesting schedule against it. Offsets of one and sixty seconds stopped before signing. The sixty-second counterexample above is retained as an isolated negative control. The separate same-mint cycle uses witnessed activation. Neither rehearsal authorizes funding.

## From one founding sale through the end of emissions

The [full campaign case](../platform/studio/activation/community/README.md) continues the signed founding simulation using the same mint, vesting recipients and three reserve accounts. Every one of 44 overlapping Earn weeks was settled. A single staker exited in two steps and separately claimed accrued Stake and one synthetic Earn award. In this deliberately empty Card case, the three aggregate burns removed 197,847,526,942,926,534 base units. Supply ended at 802,152,473,057,073,466, equal to the 400M liquidity side including purchases, 400M vested and both paid awards. The ordinary single-mint cases and the signed multi-Card case are separate runs. The combined test proves no live custody or social-platform readiness.
