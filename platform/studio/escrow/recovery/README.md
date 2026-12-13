# Recovery experiment in LiteSVM

This directory contains **custom Solana smart contract code**. It is an unaudited experiment with fixed dates in the past. The standalone runner loads the compiled bytes into an in-memory VM. There is no deployment, RPC client, production program ID, web integration or usable live sale. Do not send funds.

## What ran

The [Rust program](lab.rs) uses [Pinocchio](https://github.com/anza-xyz/pinocchio), the Solana clock and System Program. It creates a program-owned sale account holding synthetic SOL and a [program-derived address](https://solana.com/docs/core/pda) per admitted wallet. A single admission key pays account rent, can add buyers after funding begins and can close a viable book after a fixed test time. It cannot choose an alternative payout address. The program has six operations.

| Operation | Required signer | Effect |
| --- | --- | --- |
| Initialize | Admission key | Create one book per admission key during the day before 1 January 2024 UTC |
| Admit | Admission key | Create a zero-balance record bound to the sale and wallet |
| Deposit | Buyer | Transfer the exact amount and update the sequence, principal, funded count and clipped sum |
| Withdraw | Buyer | Pay the buyer before close. Preserve the record and sequence across a full withdrawal |
| Close early | Admission key | Freeze a viable book once the illustrative three days have elapsed |
| Recover | Any fee payer | After failure or expiry, clear the balance once and pay only the original buyer |

The fixed anniversary is 1 January 2025 UTC, 366 days after opening. For these fixtures US$100 per SOL makes the position limits 0.1–100 SOL. Minimum viability requires 40 funded buyers and at least 40 SOL summed after clipping each balance to 1 SOL. This is only a feasibility test at that exact price. A below-minimum book refunds at the deadline. A viable book waits an illustrative hour after close. No transaction is needed to advance the clock. Pre-existing account funding never counts as a buyer deposit. Excess gifts and rent stay behind.

The same command also runs the [stateful accounting tests](PROPERTIES.md) against the same pinned bytes. These independently recalculate running totals and check recovery through different transaction orders.

## Results and limits

[check.py](check.py) verifies both [fixture hashes](../../settlement/cases.mjs) and replays all eight books twice. Each pass returns **9,498,999,999,999 lamports** of net principal across 379 synthetic positions after no opening. Withdrawals are reconciled separately. The deadline pass uses the buyer alone. The early-close pass tries to close each book, waits for the anniversary where required and uses an independent sponsor alone for refunds. A sponsor cannot redirect the payment. One buyer per book waits another year. The two passes recorded 2,299 successes and 98 expected rejections with 11,985,000 lamports of simulated fees, excluding setup airdrops and separate boundary tests.

The boundary tests include an unauthorized change, stale sequence, out-of-range balance, prefunded address, duplicate enrollment, full withdrawal and reentry, malformed instruction, wrong recipient, duplicate refund and atomic rollback. Signatures are verified. Each failed transaction must preserve writable accounts apart from the fee.

**The founding-only minimum gives the wrong answer for regular `lostAccess`.** The program sees 40 funded positions even after one loses eligibility. It would permit an early close and delay recovery at deadline. The comparison deliberately requires this discrepancy to stay visible. Seven matching minimum decisions do not establish any successful settlement. Every book here unwinds. The [full allocation model and separate payments](../README.md) test a different question.

Missing pieces include a trusted price and general integer thresholds, authenticated roster and notice, Card history, the dynamic 1% cap, allocation verification, successful activation, locked liquidity, vesting, rent reclamation and authority review. There is no successful release, creator payout, fee collection or sweep instruction. No real key, sponsor or trading venue participated. The fixed three days and one hour are test inputs only.

## Reproduce on Windows x64

Use Node 22.22.3 with the existing [solders 0.29.0 lab](../../VM_CHECKS.md#local-inputs). Keep the MSVC runtime available through Windows, Node or the base Python directory. The separate Rust toolchain is optional for the ordinary Studio checks.

If the checkout has no toolchain cache, first obtain the public [Anza v1.58 Windows x86-64 archive and verify the published digest](https://github.com/anza-xyz/platform-tools/releases/expanded_assets/v1.58). Place the original archive in the ignored directory below. This one-time setup fetches the six locked crates. Run in a dedicated PowerShell session from the checkout root. It requires no global tool installation.

```powershell
$ErrorActionPreference = 'Stop'
$base = Join-Path $PWD 'platform/.local/anza-1.58'
$archive = Join-Path $base 'platform-tools-windows-x86_64.tar.bz2'
if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne '4e13969c0e291e59db4a4514c28383598d78f8aa9a3f0e221423c1554d2f0f8d') { throw 'Archive mismatch' }
tar.exe -xf $archive -C $base
if ($LASTEXITCODE) { throw 'Extraction failed' }
$env:CARGO_HOME = Join-Path $base 'cache'
$env:RUSTC = Join-Path $base 'rust/bin/rustc.exe'
& "$base/rust/bin/cargo.exe" fetch --locked --target sbpf-solana-solana --manifest-path platform/studio/escrow/recovery/Cargo.toml
if ($LASTEXITCODE) { throw 'Locked dependencies unavailable' }
```

The repeatable command uses only local inputs.

```powershell
node --no-addons platform/studio/escrow/recovery/verify.mjs
```

[verify.mjs](verify.mjs) checks the archive and executable digests, remaps the checkout path, builds twice in fresh directories with Cargo 1.95.0 and rustc 1.95.0-dev `1e20dd0d5` using `--offline --locked`, compares the bytes, then pipes them into Python. The 27,208-byte image must hash to `45bb28064f3f3524c5c592c07570ea57957f0ded248b823dc6566039f1c22ced` before VM execution. No program image or private keys are checked in. This demonstrates repeatability on this prepared host. It trusts the checkout, extracted dependencies and local runtime. Independent builds, an audit and deployment verification remain outstanding.
