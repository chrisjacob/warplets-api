# Scaled DAMM v2 rehearsal

The offline replay and its adapters have no RPC transport or real-wallet signer. The separate [receipt verifier](AUDIT.md) makes read-only calls to public Devnet. The replay tests one deliberately small native DAMM v2 pool using the [pinned Devnet image](../replay/pins.json) inside LiteSVM, with public inputs to the SDK. Nothing in the replay can produce a Devnet receipt.

## Run offline

Prepare the existing [VM prerequisites](../../VM_CHECKS.md#local-inputs), including [SDK versions](../package.json) and the cached DAMM image. From the transition checkout root on Windows, run

```powershell
& .\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I -B platform/studio/meteora/devnet-pool/replay.py
```

[replay.py](replay.py) uses disposable keys in Python memory, the original [market harness](../replay/replay.py) and the [event capture checks](../liquidity-proof/replay.py). Each signed transaction first runs in non-mutating simulation. The five successes produce the same account changes in the VM as their simulations. The four deliberate failures leave all writable accounts unchanged apart from the payer's transaction fee.

| Step | Local result |
| --- | --- |
| Mint | 1 billion classic nine-decimal SPL test tokens. Supply fixed with no remaining mint or freeze authority. |
| Initialize and permanently lock | One transaction deposits 400 million tokens and 10,000,000 simulated lamports. All 36,893,488,145,574,125,592,629,044,838,400 units of position liquidity are permanently locked. |
| Buy | At activation +90 seconds the trader spends 100,000 lamports and receives 3,921,180,314,882,661 base units. |
| Sell | At +120 seconds the trader sells 100,000 tokens and receives 2,523 lamports. |
| Fee collection | The two swaps yield 205 lamports for the protocol, 410 added to liquidity and 411 accrued to LPs. The original position receives 410, leaving one lamport of dust. This diagnostic claim alone costs 5,000 lamports in VM fees. |
| Refusals | 110 altered packet groups rejected before signing. A lock exceeding available liquidity by one unit, a minimum output one unit too high, and attempted withdrawal from the locked position before and after fee collection all fail atomically. The adapter also rejects early trading, a changed position, out-of-order instructions and repeated requests against spent snapshots. |

The VM initially funds the creator with 60,000,000 and the trader with 6,000,000 simulated lamports. Across both wallets the net debit is 38,278,307 lamports excluding deliberate failures, including locked quote, account funding and 35,000 lamports of transaction fees. The four failures cost another 25,000. Query current rent, fees and balances before any separate network test. These are fixture values only.

## Unsigned adapter for Python

Run in the same isolated Python environment. Use only four distinct disposable `solders.pubkey.Pubkey` objects. The following builds instructions only. No secret key is an input.

```python
from runpy import run_path

module = run_path("platform/studio/meteora/devnet-pool/adapter.py")
with module["sdk"](creator=creator, mint=mint, nft=nft, trader=trader, mint_rent=rent_for_82_bytes) as build:
    setup = build("setup")
    addresses = setup["addresses"]
    mint_ixs = module["instructions"](setup["mint"])
    open_ixs = module["instructions"](setup["open"])
    # After confirmed setup, load a fresh, authenticated snapshot per action.
    buy = build("buy", pool=pool_bytes, position=position_bytes, now=chain_time_seconds)
    buy_ixs = module["instructions"](buy["packets"])
```

Each instruction group is an indivisible legacy transaction. Only the listed fee payer and co-signers are expected.

| Action | Input snapshot | Result | Fee payer and any additional signer |
| --- | --- | --- | --- |
| `setup` | No state | `mint` and `open` as two separate instruction lists, in that order | Creator plus mint, then creator plus NFT mint |
| `buy` | Fresh pool and locked position after the 90-second interval | `packets` with exact minimum output | Trader |
| `sell` | After the buy | `packets` with exact minimum output | Trader |
| `claim` | After the sell | `packets` for fee collection | Creator |
| `inspect` | After fee collection | Read-only reconciliation, no instructions | None |

For each post-opening call provide raw pool and position bytes of lengths 1,112 and 408, and an integer UTC chain second from a consistent snapshot. Both accounts must belong to DAMM v2. The adapter rejects observations before activation +90 seconds. `before` includes activation and expected balances for checking the accompanying vaults. The actual vault balances, SPL owners, NFT control, mint authorities and source of the supplied bytes must be authenticated by the caller. Fresh dedicated wallets matter because native SDK swap and claim instructions close the respective wrapped SOL accounts.

[adapter.py](adapter.py) derives all expected PDAs and reconstructs each allowed instruction independently, including program IDs, ordered account flags and serialized arguments. It checks the SDK output against that fixed profile. Changing or adding instructions after validation voids these checks. Recompare the final message and signer set immediately before signing. This wrapper trusts its local environment. It supplies no cluster verification, account provenance, anti-replay journal or independent security audit.

[adapter.mjs](adapter.mjs) receives a single JSON object per input line over stdin under Node 22.22.3 with `--no-addons`. Four base58 public keys named `creator`, `mint`, `nft`, `trader`, a decimal `mintRent` string and the `action` are required. Post-opening actions also take `poolState` and `positionState` as canonical base64 plus the integer `now`. Responses are one JSON object per line. Each instruction has a base58 `program`, base64 `data` and ordered `keys` containing `pubkey`, `isSigner` and `isWritable`. A rejected request returns an error without packets. Use the Python wrapper to retain the independent checks.

## Limits

The [Meteora SDK](https://docs.meteora.ag/developer-guides/damm-v2/typescript-sdk/getting-started) and [program instructions](https://docs.meteora.ag/developer-guides/damm-v2/program/instructions) inform the tests. This profile uses cp-amm-sdk 1.5.1, IDL 0.2.5, immediate timestamp activation, compounding, no dynamic fee or referral and the [ten-step exact-endpoint schedule](../schedule/README.md) as an unapproved hypothesis. The latter differs from a smooth linear fee change. External trades or LP changes invalidate this deterministic fixture.

See [the public Devnet transaction verification](AUDIT.md) and the [linked sale and pool control](../../devnet/README.md). This scaled launch uses a cooperative creator and a separate trader. The remaining 600 million test tokens stay in the creator's fixture account. The exercise covers neither presale settlement nor allocation of the other reserves, vesting, operator restrictions, legal compliance or live trading. It does not authorize public launch or any change in approved economics.
