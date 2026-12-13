# Arithmetic evidence for the recovery experiment

[arithmetic.py](arithmetic.py) checks a hand-written model of [lab.rs](lab.rs) with Z3. It requires the reviewed source SHA-256 `edbf3d1a46b2bae0cbd805b8008c7e784c34f3c51c5f7287f8bf6154d0ee366f` after normalizing CRLF. This pin detects source changes. The solver never executes the Rust source or compiled program.

## Results on 13 December 2026

All **29** claims had satisfiable preconditions and no counterexample. All **seven** controls had witnesses, including an intentionally incorrect one-lamport payout in a separate formula that broke the reserve invariant. The script fails on an unknown solver result, a timeout, unsatisfiable preconditions or a counterexample.

- [64-bit vectors](https://microsoft.github.io/z3guide/docs/theories/Bitvectors/) check carry and borrow against 65-bit results. The transaction model uses [mathematical integers](https://microsoft.github.io/z3guide/docs/theories/Arithmetic/) with explicit unsigned bounds at each modeled checked operation. Exact capacity fits. An extra lamport or an exhausted sequence rejects a change.
- Initial liabilities are zero. The sponsor covers only missing rent. Split any open book into one buyer and the unchanged remainder. A valid deposit or withdrawal changes the vault, the total owed and the buyer's recorded balance by the same signed amount. Coverage and funded count stay consistent. The transaction consumes the submitted sequence. External gifts can only increase the surplus.
- With the book frozen, a refund reduces unpaid principal by the original position, credits the same amount, preserves unpaid plus already refunded and clears that position. Two distinct refunds commute. By induction on the number of remaining funded positions, any order of successful refunds ends with zero principal and the original surplus, assuming no further gifts. Each success removes at least 100,000,000 lamports of liability. The surplus includes the rent reserve.
- A below-minimum book unlocks at the anniversary. A viable book waits the full illustrative hour. The time guard opens for all books by deadline plus one hour with no administrator action.

## Assumptions and limits

This is a conditional proof of arithmetic and timing in an expired, refund-only exercise. It assumes correct unique account binding and authorization, an initially valid ledger, correct Solana transfers, separate fee accounting, stable rent requirements, atomic rollback, a nondecreasing clock that eventually advances and a fixed cutoff after close. For each positive position a valid transaction must eventually be submitted, funded and executed. The recipient must have room for the credit. A combined vault and recipient balance within `u64` suffices. A recipient already at `u64::MAX` fails the modeled credit check.

No automatic equivalence to the source or bytecode, security audit, network liveness, Card history, price accuracy, successful release or production safety follows. See the separate [signed VM checks](PROPERTIES.md).

## Reproduce offline

From the checkout root with the prepared Windows x64 environment, run the following.

```powershell
& '.\platform\.local\recovery-proof\venv\Scripts\python.exe' -I -B platform/studio/escrow/recovery/arithmetic.py
```

For a fresh checkout the one-time setup below downloads only the [PyPI z3-solver 4.15.4.0 Windows x64 wheel](https://pypi.org/project/z3-solver/4.15.4.0/#files). It verifies the published digest before installing into ignored local storage. The digest authenticates the downloaded bytes relative to that index. The test used Python 3.14.10 and pip 26.2.2.

```powershell
$ErrorActionPreference = 'Stop'
$dir = Join-Path $PWD 'platform/.local/recovery-proof'
if (Test-Path -LiteralPath $dir) { throw 'Use a fresh ignored directory' }
[void](New-Item -ItemType Directory -Path $dir)
$url = 'https://files.pythonhosted.org/packages/03/d6/a0b135e4419df475177ae78fc93c422430b0fd8875649486f9a5989772e6/z3_solver-4.15.4.0-py3-none-win_amd64.whl'
$wheel = Join-Path $dir 'z3_solver-4.15.4.0-py3-none-win_amd64.whl'
$pin = '00e35b02632ed085ea8199fb230f6015e6fc40554a6680c097bd5f060e827431'
Invoke-WebRequest -Uri $url -OutFile $wheel -MaximumRedirection 0 -TimeoutSec 90
if ((Get-FileHash -LiteralPath $wheel -Algorithm SHA256).Hash -ne $pin) { throw 'Z3 wheel mismatch' }
python -I -B -m venv --without-pip "$dir/venv"
if ($LASTEXITCODE) { throw 'Missing venv' }
$envPython = Join-Path $dir 'venv/Scripts/python.exe'
python -I -B -m pip --isolated --python $envPython install --no-index --no-deps --only-binary=:all: --no-compile --no-cache-dir --disable-pip-version-check $wheel
if ($LASTEXITCODE) { throw 'Missing Z3' }
```
