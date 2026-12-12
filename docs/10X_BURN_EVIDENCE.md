# SPL reserve burns · 13 December 2026

**Evidence level — local simulation and independent decoding.** No devnet transaction, mainnet read, production signing key, live token or paid RPC. Local virtual balances and signatures cannot establish a public burn.

## Program contract

The [Solana burn guide](https://solana.com/docs/tokens/basics/burn-tokens) describes removing units from a token account and reducing mint supply. Use the classic Token Program `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA`. A transfer to an inaccessible address does not meet this accounting requirement. [Authority revocation](https://solana.com/docs/tokens/basics/set-authority) and verified pre/post balances remain separate assertions.

- Source revision [ba7df652e568bce66cd36410d4782c37aca47791](https://github.com/solana-program/token/tree/ba7df652e568bce66cd36410d4782c37aca47791) identifies spl-token 9.0.0, spl-token-interface 3.0.0, [IDL](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/idl.json) 3.3.0 and [generated client](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/clients/js/src/generated/instructions/burnChecked.ts) 0.18.0.
- [Instruction layout](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/interface/src/instruction.rs) uses tag 15, unsigned 64-bit little-endian amount and one decimal byte. The [processor](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/program/src/processor.rs) checks mint, source, decimals and authority, then decrements source amount and supply. [Account layouts](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/interface/src/state.rs) define the 165-byte source and 82-byte mint. Authority COption tags determine revocation even when inactive key bytes remain.
- The simulator uses the classic SPL program included with [solders 0.29.0](https://kevinheavey.github.io/solders/tutorials/litesvm.html). SHA-256 after the 45-byte ProgramData header is `53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc`. No reproducible source build or deployment parity is claimed.

## Replay results

[replay.py](../platform/studio/burn/replay.py) created one synthetic 9-decimal mint and five separate accounts with 400M presale, 400M pool, 100M Cards, 50M Stake, 50M Earn. It revoked mint and freeze powers. Further issuance, freezing, wrong decimal count, wrong signer and insufficient balance all failed with [program errors](https://github.com/solana-program/token/blob/ba7df652e568bce66cd36410d4782c37aca47791/interface/src/error.rs) 5, 16, 18, 4 and 1 respectively. Account and mint bytes remained unchanged. Duplicate signed submissions failed AlreadyProcessed.

The no-recipient example starts 4 January 2027 at 00:00 UTC with 304 days of emissions. These are base units. The local verifier matched the complete reserve debit against the exact supply reduction and the studio emission function for every row.

| Simulated slot | Unallocated interval | Source before | Burned | Source after | Mint supply after |
| ---: | --- | ---: | ---: | ---: | ---: |
| 435888001 | Cards 12h | 100000000000000000 | 164473684210526 | 99835526315789474 | 999835526315789474 |
| 435888002 | Stake 24h | 50000000000000000 | 164473684210526 | 49835526315789474 | 999671052631578948 |
| 435888003 | Earn 7d | 50000000000000000 | 1151315789473684 | 48848684210526316 | 998519736842105264 |

The [synthetic fixture](../platform/studio/burn/synthetic.json) holds only disposable public evidence. Each [signed legacy transaction](https://solana.com/docs/core/transactions/transaction-structure) has a single owner/payer, a single BurnChecked instruction and no extra accounts. [verifyBurn](../platform/studio/burn/verify.mjs) requires a separately trusted obligation with globally unique id, category, source, mint, authority, decimals, positive BigInt amount and minimum slot. Reject unsupported accounts, incoherent balance cuts, altered signatures, changed supply or unrelated metadata mutations. The journal compares exact replay digests, credits each signature and ID once, checks monotone mint history and enforces the reserve cap. It returns a frozen simulated receipt. No transaction creation or network API is exposed by this verifier.

For integration derive obligations from a frozen per-mint settlement, including only positive unallocated amounts. Never infer burnable funds from reserve balance alone. Persist obligation and receipt separately. Serialize finalization across categories for each mint, journal a unique chain/signature/instruction index and globally unique obligation ID in one transaction, and reconcile unknown outcomes before any retry. Do not reduce supply twice on delayed evidence. Wait for confirmed irreversible execution before counting a live burn.

## Reproduction

From the transition repository root the dependency-free tests passed 5/5. The optional independent SDK checks passed 3/3 using the existing isolated @solana/spl-token 0.4.15 and @solana/web3.js 1.99.0. The latter uses the pure JS fallback with native addons disabled. Python replay passed with fresh in-memory signers and no RPC. The existing [Core probe environment](10X_CORE_EVIDENCE.md) supplies hashed Windows x64 Python requirements. No Core binary download is needed.

```powershell
node --test platform/studio/burn/verify.test.mjs
pnpm --dir platform/studio/meteora install --frozen-lockfile --ignore-scripts
node --no-addons --test platform/studio/burn/sdk.probe.mjs
python -m venv platform/studio/cards/probes/.local/lab
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -m pip install --only-binary=:all: --require-hashes -r platform/studio/cards/probes/requirements-win64.txt
.\platform\studio\cards\probes\.local\lab\Scripts\python.exe -I platform/studio/burn/replay.py
```

**Remaining gates.** Simulated finality and snapshots are trusted fixture inputs. The signature binds the instruction bytes, leaving RPC status and account images outside its coverage. [RPC metadata](https://solana.com/docs/rpc/json-structures) includes pre/post token balances but cannot by itself prove exact per-instruction mint supply deltas amid concurrent burns. Require trusted ordered account writes or independently replayed finalized execution. Verify the real funding PDA or multisig path, signer policy, audit logs, recovery, concurrent burns, cluster identity and production program versions separately. This narrow verifier rejects delegated, multisig, CPI, Token-2022, wrapped SOL, batched and versioned transactions. Keep execution disabled pending independent review. Discard the local VM for rollback.
