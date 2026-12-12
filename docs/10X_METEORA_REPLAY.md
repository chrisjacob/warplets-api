# Meteora local program replay · 13 December 2026 Sydney

**Keep funded sales disabled.** In local execution of the pinned devnet programs, one buyer received all 400 million sale tokens. In a second sale, the vault released 400 SOL when the [studio settlement model](../platform/studio/presale.mjs) permitted only 120 SOL. DAMM v2 accepted an exact pool deposit and permanent position lock, including in a single transaction with a successful sale withdrawal. A buyer could still claim tokens while the pool rejected swaps.

All five baseline scenarios passed their assertions, including deliberate assertions of incompatibility. See the [SDK and source register](10X_METEORA_EVIDENCE.md) for the inspected revisions and remaining design choices. No economic fallback is selected.

The separate [withdrawal boundary replay](../platform/studio/meteora/boundary/README.md) executes two additional sales. With 39 bids of 100 SOL and a final 2 SOL bid, withdrawing 1 SOL at the last whole second leaves exactly 40 SOL feasible. Withdrawing one more lamport makes only 39.999999960 SOL feasible at the same synthetic USD 100/SOL reference. The approved outcome switches to full refunds. Both native runs released 400 SOL to the creator and allocated more than 10 million tokens each to 39 wallets. The test verifies all buyer balances, including the withdrawal and vault residues.

The [founding deadline replay](../platform/studio/meteora/early/README.md) also rejected both year lengths. In the 30-day control the creator could collect at the configured end only. Above and exactly at the maximum, an announced day-three target did not release funds or stop buyer withdrawals. This narrows the timing evidence to the tested creator instruction and configuration.

The [Core ownership comparison](../platform/studio/meteora/eligibility/README.md) holds final commitments constant. Moving the qualifying Card changes the approved result from a 40 SOL sale to full refunds. The native vault released 40 SOL in both cases and the former owner claimed 10M tokens. The additional 1 SOL top-up by the former owner succeeded in a separate non-mutating simulation.

## Reproduce

Run explicitly from the transition checkout root. Tested on Windows x64 with Node 22.22.3, pnpm 10.26.0, Python 3.14.10 and solders 0.29.0. The SDKs are development dependencies isolated under [meteora](../platform/studio/meteora/package.json). Keep native add-ons and install scripts disabled due to the [bigint-buffer advisory](https://github.com/advisories/GHSA-3gc7-fjrx-p6mg). The pure JS binding warning is expected.

```powershell
pnpm --dir platform/studio/meteora install --ignore-scripts --frozen-lockfile
$lab = Join-Path $env:TEMP ("10x-meteora-" + [guid]::NewGuid())
python -m venv $lab
$python = Join-Path $lab 'Scripts\python.exe'
& $python -I -m pip install --only-binary=:all: --require-hashes -r platform/studio/cards/probes/requirements-win64.txt

# Explicit public devnet read, required only to populate the ignored local image cache.
node --no-addons platform/studio/meteora/replay/capture.mjs

# Local execution only. Can repeat offline with packages and pinned images cached.
& $python -I platform/studio/meteora/replay/replay.py
```

[Capture](../platform/studio/meteora/replay/capture.mjs) checks the public Solana devnet genesis hash, then reads both executable accounts and their derived ProgramData accounts together at finalized commitment. It verifies loader ownership, account kinds, references, slot bounds and [SHA-256 pins](../platform/studio/meteora/replay/pins.json). Hashes cover all allocated bytes after the 45-byte loader header, including padding. A changed binary or mismatched existing cache stops the check. Preserve the pins until the new revision receives an independent review. Program images stay in ignored `.local/`.

Observed at 2026-12-12 13:57:55 UTC, finalized slot 532285313.

| Program | Program address | Deployment slot | Bytes hashed |
| --- | --- | ---: | ---: |
| Presale | `presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj` | 423910887 | 774,288 |
| DAMM v2 | `cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG` | 503166267 | 1,559,448 |

[Replay](../platform/studio/meteora/replay/replay.py) rechecks hashes and executes transactions with signature verification in fresh in-memory LiteSVM instances. Disposable keypairs stay in Python memory. The [Node instruction builder](../platform/studio/meteora/replay/packets.mjs) receives only generated public addresses, synthetic account bytes and test parameters. It uses Presale 0.1.1, cp-amm-sdk 1.5.1, spl-token 0.4.15 and web3.js 1.99.0. No real wallet, live transaction, faucet, paid service or deployment is involved.

The VM supplies classic SPL Token and ATA programs. The harness supplies the missing wrapped SOL mint as a synthetic initialized 82-byte mint with nine decimals and no authorities. It mints one billion synthetic tokens with nine decimals and clears the mint authority, with no freeze authority. The fixed clock begins ten seconds before Unix time 1,700,000,000. All serialized test transactions must fit 1,232 bytes. Keypairs change per run, so compute usage can vary.

## Presale against the approved rules

The [permissioned pro rata](https://docs.meteora.ag/helper-products/presale-vault/configuration-guide) fixture uses a 48-hour window, one registry, zero deposit fee, 400 million sale tokens, a 40–400 SOL raise range and a 100 SOL personal escrow cap. The illustrative opening conversion is USD 100 per SOL. The comparator runs `settle` on the same commitments with all wallets eligible. Most test escrows deliberately use the accepted one-lamport registry minimum so the other rules can be measured.

| Commitments | Studio result | Pinned program result |
| --- | --- | --- |
| One wallet, 1 SOL | Fail and refund 1 SOL | Full refund to wrapped SOL, repeat rejected with `RemainingQuoteAlreadyWithdrawn`, creator recovered inventory |
| One wallet, 40 SOL | Fail the 40-wallet condition and refund 40 SOL | Creator withdrew 40 SOL. Buyer claimed 200 million at day 15 and 400 million by day 30 without a pool |
| Ten wallets at 100 SOL and ninety at 1 SOL | Accept 120 SOL, refund 970 SOL. Each large wallet gets 10 million tokens | Creator withdrew 400 SOL. Each large wallet received 36,697,247.706422018 tokens. All 100 overflow refunds and claims followed independent floors, leaving 90 lamports and 20 token atoms in the vaults |
| Forty wallets, 3 SOL each | Accept 120 SOL and allocate 10 million tokens each | 120 SOL funded the pool. The first wallet's early claim is detailed below |

The mixed case illustrates the cap directly. To sell the full 400 million at one price, each wallet can supply at most one fortieth of accepted SOL. Ten large buyers can therefore supply at most one quarter. The other ninety can supply at most 90 SOL, which limits the total to 120 SOL. A fixed 100 SOL escrow limit cannot enforce this rule.

- **Window and minimum.** A 365-day configuration failed with `InvalidPresaleInfo`. A registry minimum of 0.1 SOL (USD 10) failed with `InvalidBuyerCapRange`. With the one-lamport minimum a buyer deposited 0.01 SOL (USD 1) and withdrew it while the sale was open. The next SDK deposit closed that buyer's existing wrapped SOL associated account. Reconcile unwrapping and rent effects before any real wallet flow.
- **Curated entry.** The operator admitted additional escrows one hour after opening, after the vault had already reached 400 SOL, with the early-end-disable flag false. A top-up past the 100 SOL personal cap failed with `ZeroTokenAmount`. Revoking the operator after admission still allowed the single 40 SOL buyer to fund the existing escrow. A separate eligibility or Card check at settlement remains necessary.
- **Custody.** Standalone creator withdrawal succeeded without a pool or lock. Vesting used zero immediate release, no cliff and 30 days from the configured close. There was no automatic recovery of the residual dust in these flows. Largest standalone presale transaction measured 856 bytes.

## DAMM v2 pool, swaps and LP claims

The separate pool fixture deposited 400 million tokens and 120 SOL in [compounding mode](https://docs.meteora.ag/core-products/damm-v2/compounding-liquidity), with timestamp activation, no alpha vault, no dynamic fee and no referral. Insufficient token inventory rejected initialization and left the pool and vaults absent. With sufficient inventory, the position recorded zero unlocked liquidity and permanently locked the full initial position, equal to pool liquidity less `100 << 64` dead liquidity. Removal failed before trading, after fee collection and after another provider exited.

A pre-activation swap failed with `PoolDisabled` and an excessive minimum output failed with `ExceededSlippage`. The harness then executed **91 consecutive 1 SOL buys** at seconds 0 through 90. At every step the [studio quote](../platform/studio/launch/quote.mjs) in `sdk` mode matched the calculated fee and received tokens. Checks also reconciled the actual token vault, wrapped SOL vault, reserve and protocol balances. The changing outputs below reflect successive trades in the same pool.

| Elapsed seconds | Fee in lamports | Compounded lamports | Buyer receives in token atoms |
| ---: | ---: | ---: | ---: |
| 0 | 900,000,000 | 360,000,000 | 333,055,786,844,296 |
| 45 | 455,000,040 | 182,000,016 | 1,332,821,484,446,897 |
| 89 | 19,888,968 | 7,955,587 | 1,557,002,605,376,261 |
| 90 | 10,000,080 | 4,000,032 | 1,556,000,395,963,030 |

The stored [linear scheduler](https://docs.meteora.ag/core-products/damm-v2/fees/time-scheduler) reduced the numerator by 9,888,888 per second from 900,000,000 per billion. The final rate is **1.000008%**, 80 lamports over a 1% limit on 1 SOL. At second 91 a sale of 100,000 tokens returned 63,304,789 lamports after a 639,448-lamport fee, before transaction costs. A separate fee ceiling and expiry still need enforcement.

The program took a 20% protocol share rounded down, then compounded 5,000 bps of the remainder rounded down. The locked position received 16,562,257,271 of 16,562,257,272 calculated claimable lamports. A second claim paid zero. A second provider added one tenth of the existing liquidity. On the next 1 SOL buy at second 92, the two positions collected 3,636,392 and 363,639 of 4,000,032 claimable lamports. The added position could exit while the original stayed locked. Revenue models must allow for other LPs and rounding. Largest standalone pool transaction measured 1,020 bytes.

## Combined settlement and the launch boundary

The forty-buyer run combined SDK creator withdrawal, pool initialization and permanent position lock in one local transaction. The creator already had the token account and withdrawal supplied wrapped SOL, so the builder omitted redundant associated account setup and wrapping. Asking for one extra lamport failed atomically, leaving all 120 SOL in the sale vault, no creator wrapped SOL account and no pool. The exact retry deposited 120 SOL and 400 million tokens, left 200 million tokens with the synthetic creator and recorded zero unlocked position liquidity. The transaction measured **1,205 bytes** with 27 bytes of headroom. Observed compute use varied from 142,601 to 153,101 units across runs. Further authorization, budget or routing instructions require fresh sizing.

Trading was scheduled to open 60 seconds after close. At 30 seconds after close the first buyer claimed **115.740740740 tokens** while a swap still failed with `PoolDisabled`. Combining the instructions supports this particular happy path. It leaves separate withdrawal available and cannot bind vesting to actual trading, enforce a pool on every success or guarantee refunds after a failed launch.

These are local results for two pinned devnet binaries. Source equivalence, mainnet behavior, upgrade controls, production account custody, priority fees, RPC latency, wallet UX, adversarial execution, fee changes and long-term recovery remain unverified. No production or live devnet action follows from a passing run.

## Versioned withdrawal, initialization and lock

[Offline execution](../platform/studio/meteora/versioned/replay.py) repeats the forty-wallet case using the same SDK instructions and solders 0.29.0 VM. Reviewed the [Solana v0 format](https://solana.com/docs/core/transactions/versioned-transactions), [lookup cookbook](https://solana.com/developers/cookbook/transactions/lookup-tables), [table instruction interface](https://docs.rs/solana-address-lookup-table-interface/latest/solana_address_lookup_table_interface/instruction/index.html) and installed solders bindings. Use the pinned replay environment from above.

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -u platform/studio/meteora/versioned/replay.py
```

The plain legacy transaction is 1,205 bytes. Adding a compute limit of 300,000 units and an illustrative price of one microlamport per unit makes it **1,257 bytes**, exceeding the 1,232-byte packet budget. No oversized transaction was submitted. Moving 21 non-signer, non-invoked addresses into one table and keeping the budget instructions resulted in **642 bytes**. A successful run consumed 147,401 compute units. These are fixture measurements, not recommended production limits or priority fees.

The [lookup helper](../platform/studio/meteora/versioned/lookup.py) signs local create, extend and freeze transactions. The VM refused lookup before creation and in the same slot as extension. After advancing one slot it required the pinned account identity and contents, checked that the table was active and frozen and resolved all addresses before signing. A mismatched pin failed. Freezing prevents closure. The local account retained 5,957,760 lamports in this disposable run. No persistent table was created. A real table needs a separately reviewed authority, address publication and rent plan.

The shortfall of one lamport still failed with 120 SOL preserved in the original vault. The exact amount passed simulation, execution, initial lock and duplicate rejection. Subsequent native presale vesting still paid 115,740,740,740 atoms thirty seconds before scheduled trading while the pool rejected a purchase. Message compression fixes the size issue for this example only. The custody, cap, eligibility and activation problems remain.
