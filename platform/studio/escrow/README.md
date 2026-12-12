# Escrow experiment · synthetic inputs only

This directory has no network client, deposit endpoint or deployable program. Its purpose is to establish which rules an escrow would have to enforce and which checks can run in small independent steps. The caller of the model controls the test clock, admission evidence and simulated pool postconditions. None of these inputs authenticate a real wallet, transfer, pool or market.

## Reproduce from the transition checkout

```powershell
node --test platform/studio/escrow/*.test.mjs
node platform/studio/escrow/exercise.mjs
node platform/studio/escrow/scale.mjs
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/escrow/footprint.py
```

Use Node 22.22.3. Only the footprint exercise needs the existing solders 0.29.0 environment. Optional independent file comparison with the [published cases](../../../docs/10X_SETTLEMENT_OPTIONS.md#reusable-arithmetic-checks-for-a-candidate) follows. Outputs must be new files.

```powershell
$out='platform/.local/escrow-'+[guid]::NewGuid().ToString('N')+'.tsv'
node platform/studio/escrow/exercise.mjs --output $out
node platform/studio/settlement/cases.mjs check $out
```

The runner takes the synthetic input rows, funds in reverse order, applies withdrawals and loss of the bound Card, closes the book and measures what each buyer collects. It supplies no reference amounts to the escrow. The four failed sales refund the original net amounts directly. Each successful sale uses hypothetical pool evidence, pays excess refunds and checks the cumulative 15-day and 30-day claims. All 379 rows match the published SHA-256 `630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e`. This is a deterministic model result.

## How the candidate works

1. The [model](model.mjs) fixes sale, mint, pool, opening rate, earliest opening, deadlines and recovery interval. Each distinct funded wallet gets one ordinal, retained through a zero balance. Only a wallet's own handle can change its net funding, with a sequence counter. Withdrawal remains possible after Card loss. The example assumes the eligibility feed supplies every relevant change in order. A transferred unused Card can be reassigned. A used Card cannot create another admission.
2. The clock seals a regular sale after 48 hours or a founding sale at the UTC anniversary. The founding operator can close earlier only at or after a published notice time and while the approved minimum remains feasible. A lost qualifying Card reduces the running totals before a close. Reacquisition of a used Card is deliberately unresolved. A funded ambiguous case holds until expiry and then refunds everyone. This conservative test policy carries a risk of cancelling an otherwise valid sale and needs a decision.
3. A successful cut can accept multiple independent [proposals](propose.mjs). Each verifier reads the escrow's frozen positions by consecutive ordinal, up to 16 per step. It has a private cursor. A stalled or invalid proposal cannot monopolize the sale. A failed page commits no progress. Only a complete certificate may reserve a pool amount.
4. A [checked certificate](certificate.mjs) lets each holder recompute their individual share. A simulated opening requires exactly the certified SOL, 400M liquidity tokens, 400M vested reserve, correct mint and pool, permanent lock, revoked authorities, and tradability in the allowed window. All funds remain inside the model until this single transition. There is no provision for a creator withdrawal, split funding or a pending external transfer.
5. A failed sale releases full refunds. Expiry without activation cancels every conditional share and releases full refunds from the still-intact vault, even if nobody submitted a proposal. Once active, only excess refunds and cumulative 30-day vesting from actual activation are available. Anyone may trigger collection for the original beneficiary. A second call at the same instant pays zero. No alternative recipient can be supplied.

The sample uses a **one-hour recovery interval** after the later of close and earliest activation. The live interval still needs approval. In a program, every time-sensitive instruction would check the cluster clock, including a holder's own refund request after a missed close. Off-chain timeouts and network errors cannot determine the outcome of an in-flight payment.

## Why five fields suffice

Let `C(q) = sum(min(eligible net bid, q))`. For a proposed total `R`, the cap is `q = floor(R / 40)`. A cap bucket spans `40q` through `40q + 39`. Within that bucket the capacity stays constant. Across positive buckets `C(q) / q` never increases. Therefore a cutoff at the approved minimum can be decided from the funded eligible count and just two sums, at the minimum bucket and the next one. Check the next bucket only if the ceiling permits it. Each funding or eligibility change updates those sums in constant time.

The untrusted proposer binary-searches the last feasible bucket. It supplies the accepted total, saturated count, remaining weight, and the two last recipients of extra units with their exact fractional remainders. A null cutoff means no extra unit. The verifier independently checks both bucket capacities, maximum permitted raise, saturation count, unsaturated weight and principal. It calculates quota floors plus any extra unit awarded at or above the cutoff, breaking ties by ascending ASCII wallet. It verifies that each cutoff occurs, that no wallet exceeds its limits and that quote and token totals conserve exactly. Token quotas use already rounded quote amounts. Even 40 wallets may saturate when a partial bucket leaves positive quote for another buyer. A port must retain checked wide intermediates, canonical address order and authenticated uniqueness.

The verifier never needs an operator-supplied list of payouts. This property depends on the program enforcing complete unique registration and immutable close-time inputs. A certificate cannot reconstruct a missing deposit or a missed transfer notification.

## Scale and account assumptions

The local scale exercise reached 100,000 positions including 3,447 fully withdrawn wallets, verified in 6,250 pages and reconciled all refunds and 400M vested tokens. Wall-clock timings are diagnostic. They do not predict chain throughput.

The [packet measurement](footprint.py) uses one fee payer, a sale, a writable cursor, 16 read-only positions and a hypothetical instruction with 13 data bytes. At 776 legacy bytes it fits the [1,232-byte transaction limit](https://solana.com/docs/core/transactions). At 29 positions it uses 1,205 bytes, and at 30 it uses 1,238. A finalize instruction writing the sale, extra accounts, signatures or compute budget instructions change this calculation. No escrow bytecode ran.

| Positions | Pages of 16 | Separate 138-byte accounts, SOL | Packed pages, SOL |
| ---: | ---: | ---: | ---: |
| 40 | 3 | 0.0740544 | 0.03499488 |
| 100 | 7 | 0.185136 | 0.08165472 |
| 10,000 | 625 | 18.5136 | 7.2906 |
| 100,000 | 6,250 | 185.136 | 72.906 |

These amounts are modeled minimum balances from local `Rent.default()`. They are neither live rent quotes nor transaction fees. The packed estimate assumes one 44-byte header plus 16 slots of 94 bytes, without a uniqueness index. It understates the full requirement. Both exclude admission and Card-use records, cursor and sale accounts, token accounts, transactions, retries and operational costs. A withdrawal or spending authority cannot be justified by these estimates.

## Signed wallet payments

Run the [offline VM lab](../VM_CHECKS.md) or this single case after preparing the same pinned dependencies.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/escrow/vm/replay.py
```

The [bridge](vm/bridge.mjs) generates the eight synthetic plans. The [driver](vm/replay.py) binds the case, buyer label, gross deposit, withdrawal and eligibility fields to the published input hash, then assigns each ordinal a distinct disposable address. The tie order remains the published label order. Each fresh VM issues a separate mint with mint and freeze authorities revoked. It records signed transfers adjusted for the actual fee payer, checks decoded vault balances and compares measured wallet amounts to the pinned full result. No authorized wallet list or actual eligibility feed is involved.

- Measured 379 deposits, two withdrawals, 248 refunds and 442 token transfers to 221 eligible recipients at days 15 and 30. The eight result sets matched all 379 rows with SHA-256 `630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e`. The earlier [native comparison](../meteora/eight/README.md) instead differs on 300.
- Each success used **one 1,040-byte signed v0 transaction** with a frozen 20-address lookup table and 19 instructions. It carried the exact accepted principal into DAMM, locked initial liquidity, separated the four other reserves and completed a second party's 1 SOL test purchase. The [immediate-opening control](../meteora/atomic-open/README.md) uses the execution timestamp, a ten-step fee hypothesis and a separately funded trader. Neither the 1 SOL payment nor fees came out of buyer principal.
- The four openings first required one additional token atom from the swap. Each failed and restored the writable state apart from the fee payer. The four failed books launched no pool and paid their net balances back. No unreturned quote remained.
- **Custody remains unresolved.** The VM treasury can sign other instructions. The driver chooses which users to admit, when to open, which reserve accounts to fund and when the SPL authority pays. The model and observed payments agree for these actions. Neither can prevent a different authorized transaction or force an absent signer to act. The signed packet contains no new escrow program.

### Which wallets had to sign

The driver verifies each signed wallet payment against a reconstructed message with the expected amount, accounts, permissions, instructions and fee payer. These are signatures on simulated transactions, not counts of wallet prompts. Each buyer deposited once in these cases.

| Movement | Transfers | Required signers | Fee payer |
| --- | ---: | --- | --- |
| Deposit | 379 | Buyer | Buyer |
| Early withdrawal | 2 | Buyer and disposable treasury | Buyer |
| Refund | 248 | Test operator and treasury | Test operator |
| Token delivery | 442 | Test operator and reserve owner | Test operator |

377 buyers signed once and two signed twice. All 690 refunds and token deliveries cost the recipient zero lamports. In each of four successful cases the VM would also accept a first delivery with an unnecessary recipient signature. The driver rejects those four variations even though the balances would match.

Across the eight isolated books, fees were 1,915,000 lamports for buyers and 6,900,000 for the operator. Opening 221 recipient token accounts tied up another 450,680,880 lamports from the operator. These local defaults exclude launch and test preparation. They are neither a live price quote nor approval for a subsidy.

A recipient should never need to approve an incoming transfer in this push model. A test operator can still withhold or redirect money. Require independently executable exits, a deterministic recipient and a fallback if the payer disappears. Do not present the simulated deposit transfer as a user payment route.

## Ownership at the exact cutoff

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/escrow/vm/card-cut.py
```

This [separate timing control](vm/card-cut.py) reuses the [pinned Core mint setup](../meteora/eligibility/compare.py). A single buyer signs a single transfer. The VM simulates the transaction one second before the deadline, verifies that the original account remains untouched, then actually executes the same signed transaction one second after the deadline. The earlier simulated post-account equals the later executed post-account byte for byte. These are alternate histories. The transfer executed only once.

The [model](vm/card-cut.mjs) uses the two different timings with 39 other funded wallets and one Card-dependent buyer. Moving before the close triggers a full 40 SOL refund. Moving after preserves a conditional 40 SOL acceptance. The late branch releases no funds. A verifier that reads only the later account would have the same input for two different correct answers. The signed transfer alone also lacks its execution order. A real program needs an authenticated cutoff and a complete record of relevant ownership changes. This experiment does not resolve ordering within the same slot.
