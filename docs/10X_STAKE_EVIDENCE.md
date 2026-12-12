# Local Stake custody evidence

**Hold real custody.** A signed local rehearsal reconciled a 50 million token Stake reserve through a ten-month campaign. Three simulation-only cases demonstrated why ordinary SPL account ownership cannot safely enforce the product by itself.

* With 400 tokens pooled and only 100 belonging to the founder, the principal vault signer could release 100.000000001 to that wallet. The reward book refused the excess.
* After the founder had claimed everything, an exact replay failed. A fresh transaction paying the same amount to the same account passed simulation with only the vault signature. A fresh copy cosigned by the beneficiary also passed simulation. The reward book rejected the second entitlement.

These three simulations committed no movements. A retry worker must reconcile an uncertain payout before authorizing any fresh packet. Signature deduplication alone cannot prevent duplicate business payments. An interrupted payment must remain visibly unresolved until reconciliation.

## Coverage

The [approved rules](../DECISIONS.md) D04, D06, D17 and D21, [Stake product section](../PRODUCT.md) and [allocation rules](../TOKENOMICS.md) govern this fixture. It uses the shared [reward book](../platform/studio/rewards/book.mjs), [SQLite journal](../platform/studio/rewards/journal.mjs) and [idle burn verifier](../platform/studio/burn/verify.mjs). It adds no contract, service, scheduled process or new reward engine.

The [scenario](../platform/studio/stake-lab/scenario.mjs) starts 1 January 2027 UTC, with emissions ending 1 November 2027 UTC, 304 days. The simulated mint has nine decimals, no mint or freeze authority after setup and one billion units. The 400M presale source and 50M Stake reserve are separate. The untouched 550M balance groups other reserves solely for this conservation test.

1. Burn the first idle day. Credit two synthetic claimed presale transfers of 100 and 300 tokens. The disclosed founder participates on ordinary terms with no founder allocation. The other participant holds a modeled Level 2 Card.
2. Stake one atom and redeem it in the same second. Stake 100 and 300 tokens for four days, then withdraw 150 of the latter and claim part of that wallet’s accrued rewards. The next four days split 100 to 150. The Card provides no boost.
3. Both wallets exit on day nine. Pay the founder, burn the two idle days, then pay the member’s remaining accrued amount even though they hold no stake. The founder exit exercises the burn-supported branch. The fallback permanent seed is outside this test.
4. The member restakes 100, claims one atom a second later, exits a day after the cutoff and takes the rest. No additional accrual or new deposit is accepted beyond the cutoff.

## Measured results

| Reconciled at the final cut | Synthetic tokens |
| --- | ---: |
| Founder Stake rewards | 427,631.578947368 |
| Member Stake rewards | 49,078,947.368421052 |
| Total Stake rewards paid | 49,506,578.947368420 |
| Zero-staker burns | 493,421.052631579 |
| Rounding retained in reward vault | 0.000000001 |
| Principal held, unpaid rewards and future emissions | 0 |
| Outstanding mint supply | 999,506,578.947368421 |

The [VM runner](../platform/studio/stake-lab/replay.py) and [verifier](../platform/studio/stake-lab/verify.mjs) checked 16 signed TransferChecked and two BurnChecked operations. The verifier binds each public signature, signer, classic token program, source, destination, mint, precision and amount to the scenario. It matches every before and after cut to wallet liquid balances, principal, unpaid accrual, future obligations, residual idle burn debt, rounding and mint supply. The [independent test](../platform/studio/stake-lab/scenario.test.mjs) computes the exact shares directly from the two split intervals, sole interval and calendar boundaries without using the pool accumulator.

* The five principal exits and five Stake reward claims each used a 375-byte transaction signed by the beneficiary as fee payer and by the vault owner as a read-only signer. The local verifier selects this policy from the expected action. A vault-only credit is insufficient for an exit. Initial presale credits, owner deposits and burns retain the separate single-authority check. Both signatures cover exactly one checked transfer, its amount, accounts and blockhash. No free-standing message, key input or delegated spend is involved.
* All 18 exact VM replays failed without changing token balances. Reapplying journal events returned identical receipts. Reassigning a burn signature to a new obligation failed.
* Wrong owner, wrong precision, insufficient rewards and a two-instruction transaction with a failing second transfer all left token and mint bytes unchanged. Native transaction fees are excluded.
* A forced SQLite write failure after the first simulated claim invalidated that projection. Reopening at the prior head and replaying the same observation restored agreement without another transfer. Corrupted signature, altered payout obligation and missing payout delta each failed verification.

## Reproduce offline

From the repository root with the existing Cards lab environment and Node 22.22.3, run the following PowerShell commands. The JS tests also run in the platform reference suite. The signed VM rehearsal is a separate explicit run.

```powershell
node --test platform/studio/stake-lab/scenario.test.mjs
& 'platform/studio/cards/probes/.local/lab/Scripts/python.exe' -I platform/studio/stake-lab/replay.py
```

The VM uses the existing [pinned environment](../platform/studio/cards/probes/requirements-win64.txt), solders 0.29.0, signature checks enabled, and bundled classic SPL Token program image SHA-256 `53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc`. Each run generates disposable signers in Python memory. Only public observations and synthetic signed packets cross the local process pipe. No RPC, persistent key, credential, wallet, transaction export, install or funding is required.

## Remaining gates

This is a controlled state transition experiment. The VM supplies trusted observation times and account snapshots. The initial credits exercise vesting bounds and actual token movement, with entitlement provenance assumed. The Card is a model fixture. Separate temporary signer keys can still move all assets in their respective vaults and can withhold withdrawals. The local verifier requires explicit beneficiary consent for the observed exits and claims. The underlying program still lets the vault owner independently move the tokens. The exact transfer does not encode a logical claim ID or enforce eligibility, so even fresh cosigned payments require independent reconciliation. Real fee payment, liveness, consent UX and custody remain unverified. The SQLite recovery test replays a known observation in memory. It does not establish durable crash, concurrency, fork or finality handling.

Before real deposits, verify an audited custody path that binds the user, mint, stake position, authorized amount and beneficiary, checkpoints rewards before any principal change, and permits withdrawal independent of a discretionary operator. Prove funded claims and idle burns cannot consume principal or be paid twice, including concurrent attempts, expired packets and restart after ambiguous submission. Bind deposits to finalized eligible liquid movements and test authority changes, emergency exits and independent reconciliation. Establish actual support for idle burning or explicitly disclose the approved founder-seed fallback before enabling the product.

The [shared transfer verifier](../platform/studio/stake-lab/movement.mjs) checks the signature, payer, exact checked transfer, account permissions, balances, mint and authorities for each isolated classic SPL movement. Both sides must use initialized accounts free of delegates, native balances and close authorities. Exercise signed positive and negative controls with `node --test platform/studio/stake-lab/*.test.mjs`. The verifier returns the signature. Each caller must check chronology, successful inclusion, replay, aggregate supply and whether the payment is owed.
