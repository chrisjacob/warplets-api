# Native Presale to permanently locked DAMM v2

This is a scaled success control for the [exact-floor book](../eight/README.md). All 40 synthetic wallets commit 250,000 lamports each. One zero-fee registry has a minimum of 10,000,000 lamports and ceiling of 100,000,000. The admission cap equals a single commitment. The funding window is compressed to 780 or 900 seconds. Each wallet has the same 10-million-token allocation in this book. The agreement depends on equal inputs. This profile cannot enforce the approved dynamic 1% cap, independent 40-wallet minimum or eligibility at close across arbitrary books.

See [the independent public receipt checks](AUDIT.md). [The separate Devnet controller](../../devnet/README.md) also has a separate test for same-mint reserve funding and trading.

## Reproduce locally

Use the [prepared VM environment](../../VM_CHECKS.md#local-inputs), the installed Studio SDKs and the two [pinned program images](../replay/pins.json). From the repository root in PowerShell run

```powershell
$lab = '.\platform\studio\cards\probes\.local\lab\Scripts\python.exe'
& $lab -I -B platform/studio/meteora/devnet-success/replay.py
& $lab -I -B platform/studio/meteora/devnet-success/controls.py
```

These two scripts sign only disposable LiteSVM transactions. All four roles and 40 buyers are distinct. They are synthetic identities under a single test harness. Neither script can send to a network. No custom on-chain program is involved.

### Signed happy path

The [replay](replay.py) gives 68,000,000 simulated lamports to one sponsor, also the creator. It uses an illustrative rent rate of 2,575 lamports per byte with 128 bytes of overhead, no priority fee and 5,000 lamports per signature. Verify current rent, fees, public program identities and cluster independently before any separate Devnet exercise.

| Step | Transaction count | Signers per transaction | Largest wire size | Cumulative sponsor debit in lamports |
| --- | ---: | --- | ---: | ---: |
| Mint 1 billion synthetic tokens and revoke mint authority | 1 | Creator and mint | 487 | 1,305,225 |
| Initialize native Presale with 400 million tokens | 1 | Creator and base | 856 | 6,429,175 |
| Admit five buyers per batch, granting and revoking the operator atomically | 8 | Creator and base | 1,047 | 40,293,175 |
| Fund three buyers per batch, with one in the final batch | 14 | Sponsor and every buyer in the batch | 1,080 | 50,563,175 |
| Withdraw into wSOL, create the DAMM pool and permanently lock the initial position | 1 | Creator and position NFT mint | 1,197 | 59,691,250 |
| Deliver the first partial vested allocation | 1 | Sponsor and buyer | 649 | 60,455,725 |

Each sponsored deposit creates a fresh wSOL associated account for that buyer, wraps the sponsor's exact 250,000 lamports, deposits under that buyer's signature and closes the empty temporary account to return rent to the sponsor in the same transaction. The creator is never a beneficiary of a buyer allocation. No existing wallet balances are needed in this path. Require unused synthetic accounts and verify empty starting destinations before each batch. The simulation advances 18 seconds per admission and funding transaction, consuming 396 seconds. This is a timing model.

At the deadline the cooperative creator signs one transaction funding and permanently locking a pool with all 10,000,000 lamports and 400 million tokens. No wSOL remains in the sale or creator account. The other 400 million tokens back the buyer vesting and 200 million remain in the creator's synthetic reserve account. No reserve distribution is modeled. The first beneficiary receives 347,222,222,222 base units at the simulated deadline plus 90 seconds. No public trading result can be inferred from this calculation.

### Boundary and failure controls

[controls.py](controls.py) runs two additional synthetic books. Both use independent SOL, SPL and escrow balance checks, including wSOL rent, fee deductions and a single-use operator in each admission transaction.

1. Overstate the lock amount by one unit. Failure at the final instruction rolls back the withdrawal, pool and accounts apart from the transaction fee. Retry the correct opening seven seconds late. The [DAMM verifier](../devnet-pool/README.md) confirms immediate pool activation at that later time and a permanently locked position. Native vesting still begins at the sale deadline. Advance 30 days from that deadline, sponsor the remaining account creation costs and verify each of 40 recipients obtains exactly 10 million tokens. The presale base vault ends empty. This run uses a separate 25-million-lamport simulated top-up for the extended 40-account check.
2. Remove access to the creator signer. Give each simulated buyer its own 2-million-lamport fee and rent budget. Withdraw one lamport at the final open second. The resulting book falls below the minimum by one lamport. The adapter refuses opening. All 40 buyers independently reclaim principal in wSOL, including one a year later. The creator balance stays unchanged. The [failed-sale fixture](../devnet-refund/README.md) supplies the buyer-only instructions.

The controls also reject repeated indices, mismatched escrow order, stale balances, an incomplete opening roster, an early open and a repeated opening. The two controls processed 66 and 65 signed transactions respectively. The admission-key holder can still choose different actions outside this software, including recreating an operator. This is a cooperative launch, with a known gap between pool activation and native vesting. The DAMM profile uses the [unapproved ten-step fee schedule](../schedule/README.md).

## Unsigned Python interface

Load [adapter.py](adapter.py) with `run_path`. Call its context manager `sdk(creator=..., mint=..., base=..., nft=..., buyers=..., mint_rent=..., start=..., duration=780)` as `build`. Supply only public keys, in fixed buyer order. Rent is for the classic 82-byte mint. Start and duration are whole seconds. The adapter has no RPC or signing functionality. Python independently reconstructs every proposed instruction and compares its address, account order, signer and writable flags, and payload against the [SDK output](adapter.mjs).

- `build("setup")` returns `addresses`, `rows`, `mint` and `initialize`. The last two lists are separate transactions. All subsequent calls take `state` as 1,272 raw sale bytes and `now` as the integer cluster Clock time.
- `admit` takes 1–5 ascending buyer `indices`, without position data. `sponsored` and `deposit` take 1–3 ascending indices with the matching 200-byte `escrows` list. The latter uses buyer-funded deposits. The signed success controls use the sponsored form.
- `open` and `inspect` take all 40 escrow accounts in roster order without indices. For opening, keep the complete instruction group indivisible. Inspect returns the aggregate `claimed` amount with no instructions.
- `claimSponsored` and `claim` take one index and one escrow. They expect a first claim after the deadline, a funded position and a creator withdrawal already recorded. The caller must separately verify the locked pool and recipient balances. The sponsored variant expects a fresh destination. The signed controls use this form.
- Decode each instruction group with `instructions(result["packets"])`. The caller must bind each snapshot to the actual account address, owner, finalized slot and network, verify the source and destination accounts, and reconstruct the intended signer set from the final message. Reconcile any uncertain outcome before retrying. Never treat a proposal, an RPC simulation or a local replay as a confirmed transfer.

The adapter checks fixed instructions and supplied state. It cannot prevent a different client from choosing a different creator action, guarantee the completeness of off-chain observations, or prove that the token and SOL policies work in the other seven books. Keep the [production decision](../../../../docs/10X_PRODUCTION_READINESS.md) separate from this control.
