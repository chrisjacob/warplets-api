# Founding reward campaign

This offline case starts with the full history of 102 vesting receipts for a founding sale with 100 qualifying wallets. It exists to reconcile the community reserves through the same book as the presale credits. It uses zero minted Cards and one staker. The selected participant stakes one million claimed units on day 31, posts in the following week, withdraws half and exits either one second before or one second after weekly settlement. A hypothetical US$0.00003 price at both checkpoints values the remaining half at US$15.

Run `node --test platform/studio/activation/community/scenario.test.mjs` from the checkout root. The tests bind a deterministic synthetic history to an independent hash. They check credit ordering, no repeated payments, exact principal, every overlapping UTC week, a deliberately empty Card pool, payments and unused amounts. The closed book is replayed from SQLite and all remaining supply must reconcile, including the separate rounding reserve. The early exit removes the Earn award, preserves the already accrued Stake payment and returns all principal.

The example uses one synthetic Farcaster post, a fabricated 80-point answer for the one eligible input and no real review, price, wallet, signing or provider. The schedule uses synthetic seconds as slot labels. In a real system admission, stake, price, release authority and finalized outcomes all need independent proof. This reference computes obligations only.

## Two checked price windows

In the signed VM run, [the bridge](../bridge.mjs) pins the original pool and both vault accounts at the activation buy. [The price adapter](quotes.mjs) preflights a flat market, then checks those exact account bytes again every 30 simulated seconds over the five minutes ending at submission and settlement. The VM advances 22 times for these checks. A change stops this particular controlled scenario. This does not assume real trading stands still.

- The pool's active balances after the first purchase were 399,666,944,213,155,704 base atoms and 120,460,000,000 active quote lamports. The vault holds more SOL because fees are also present. A synthetic signed US$100/SOL input implies about US$0.00003014009583 per token. The simulated Jupiter quote of US$0.00003 is 46.48 basis points lower. Both windows returned Q128 ratio 102561431493905818679532422678665. The pre-fee depth check used 333,333,333,333,334 token atoms in both directions.
- The plan binds the normalized prices and [corroboration receipts](../../../../docs/10X_EARN_EVIDENCE.md#offline-corroboration-at-each-stake-checkpoint). It retains the original synthetic registry and envelope for both checks. Corrupted account data, shifted samples, missing observations, reordered slots and switched SOL envelopes fail. VM slot order is verified separately from the journal's synthetic seconds. All evidence is temporary. Real market coverage, independent pricing, data rights and finality remain open.

## Signed movements on the original mint

Run from the repository root using the [isolated VM environment](../../../../docs/10X_ACTIVATION_EVIDENCE.md).

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B -u platform/studio/activation/cycle.py --community
```

The command uses a fresh founding cycle, with the final presale claimant collecting one second after day 30. The ordinary cycle still checks a year-late claim. The bridge verifies the 100 deposits, 10 refunds and 102 vesting payments before binding the release pin, mint and payment rows. The close and vesting digests bind the three named, distinct reserve owners before release. Swapping Stake with Earn fails even though both hold 50 million units. [Execution](replay.py) reads actual accounts at both stake checkpoints and executes stake, two exits, a Stake claim, an Earn claim and three aggregate burns on the same simulated mint. The two exits and both rewards require the beneficiary as fee payer and the vault owner as a separate signer in this local verifier. The vault owner could still bypass those checks with another transaction. No model, social platform or external price calls occur. The VM clock advances directly between relevant cases.

[Verification](verify.mjs) reconstructs the plan from the checked vested history and reopens the combined journal. It independently derives the associated token accounts, verifies each movement and burn, checks ordered balances against the plan, rejects signature reuse and reconciles final supply. At entry and after each step the VM compares each of the other 99 presale wallets with its own last vesting receipt, and checks the pool vault and test purchaser individually. Replaying retained observations produces the same result. Altered pins, balances, order, payments and incomplete histories fail. The signed VM follows the post-settlement exit case. The earlier exit is a separate local accounting check.

| Quantity | Base units |
| --- | ---: |
| Initial supply | 1,000,000,000,000,000,000 |
| Liquidity reserve plus amounts purchased from that pool | 400,000,000,000,000,000 |
| Vested presale payments | 400,000,000,000,000,000 |
| Stake paid | 2,143,292,729,204,614 |
| Earn paid | 9,180,327,868,852 |
| Unused units burned | 197,847,526,942,926,534 |
| Final supply | 802,152,473,057,073,466 |

Principal, issuer balances, unpaid amounts and rounding reserve ended at zero in this example. A different distribution of weights can leave rounding units. Never count rounding as idle emissions. The three aggregated end-of-test burns exercise reconciliation only. No operational cadence is selected.

The rehearsal still depends on trusted VM evidence and unconstrained ephemeral reserve owners. A hash passed within one rehearsal provides consistency, with no independent authority or durability. Enforced stake custody, a permissionless withdrawal path, provider clearance, proof of canonical observations and independent release review remain open.
