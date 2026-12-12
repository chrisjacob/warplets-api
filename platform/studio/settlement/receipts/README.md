# Check one proposed allocation privately

An offline rehearsal with fictional addresses. A participant can verify a single proposed allocation against a root obtained independently from the reviewer. The receipt contains that wallet's simulated commitment, admission at close, allocation, excess or full refund and token units. It does not contain the other wallets. It still reveals the sale, cutoff, wallet label, position, number of rows and whether the proposed sale passed. Treat every receipt as private.

**Scope.** Inclusion in one reviewed file does not establish that deposits were complete, the reviewer was honest, the eligibility policy was enforced, liquidity was locked or a payment landed. The figures describe a proposal at close. A refund can be conditional or already paid. Never use these files to authorize funds or infer current balances. There is no HTTP, transaction or public wallet lookup path.

## Rehearse with Node 22

Run from the transition checkout in PowerShell. Use a new private label for each synthetic exercise. No npm dependencies are needed. In this demonstration both original digests are computed locally. In an independent review obtain the ledger and proposed manifest hashes separately from the operator being checked.

```powershell
$lab='platform/studio/settlement'
$tool="$lab/receipts/cli.mjs"
$name='demo-'+[guid]::NewGuid().ToString('N')
$dir=New-Item -ItemType Directory -Path "platform/.local/$name"
$ledger=Join-Path $dir.FullName 'source.tsv'
$manifest=Join-Path $dir.FullName 'allocation.tsv'
node "$lab/review.mjs" fixture 100000 $ledger
node "$lab/review.mjs" propose $ledger $manifest
$sourcePin=(Get-FileHash $ledger -Algorithm SHA256).Hash
$filePin=(Get-FileHash $manifest -Algorithm SHA256).Hash
$review=node $tool begin $name $manifest $sourcePin $filePin | ConvertFrom-Json
if($LASTEXITCODE){throw 'Review failed'}
$review
```

Retain the root, sale and cut outside the submitted files and authenticate them independently. Losing that reference breaks trust. The reviewer can rerun `recompute` with the original four inputs to compare against it. A new `begin` produces a different root. The random 32-byte blinding seed is local review material, unrelated to any signing key. Keep it and the source files in trusted private storage. Existing outputs cannot be overwritten.

```powershell
'buyer050000' | node $tool issue $name $manifest $sourcePin $filePin $review.root $name
if($LASTEXITCODE){throw 'No receipt issued'}
$receipt="platform/.local/receipts/receipt-$name.json"
'buyer050000' | node $tool check $receipt $review.root demo cut1
if($LASTEXITCODE){throw 'Unverified receipt'}
```

The last command needs only the receipt, the independently verified root, the expected sale, cutoff and the expected wallet on standard input. There is no need to disclose any other input. The private CLI accepts short labels of 1–48 letters, digits, underscores or hyphens. Its stdout does not echo the wallet. Amounts are canonical decimal integers in lamports or billionths of a token. Empty sales have a root but no valid wallet receipts.

## What is checked

The [reviewer](review.mjs) streams the same [independent allocation arithmetic](../verify.mjs) as the uninterrupted verifier. It requires both file pins, including for issuance. Every row is validated, all totals reconcile and no receipt is released before the final digest checks. Distinct HMAC-derived nonces bind the original two file hashes, private seed and row position. Adjacent SHA-256 hashes combine in order, promoting an odd last node unchanged. The root binds the source commitment, successful or failed result, sale, cutoff and count. Siblings reveal digests only. These hashes are specific to the offline example and have no smart-contract claim semantics.

The [checker](check.mjs) verifies a bounded canonical JSON line, exact identity, position, integer amounts and the entire ordered proof. Keep the final LF. Do not reformat it. One altered amount or transplanted proof invalidates the receipt. There is no proof of absence when a label is missing. Retain the original deposit evidence for dispute resolution.

Run `node --test platform/studio/settlement/receipts/review.test.mjs`. A separate materialized tree checks the streaming root. Tests include both price formats, a one-lamport shortfall, exclusions, full withdrawals, modified later rows, altered paths and checking a receipt after removing every other private input from the temporary test directory.

## Independent Python check

[check.py](check.py) is a second implementation using only the Python standard library. Copying that file to an isolated directory suffices. No Node installation, private seed, manifest or network is needed for checking. The same receipt must validate against the separately retained root and expected identity. The command prints the checked amounts. Protect terminal output.

```powershell
'buyer050000' | python -I -B "$lab/receipts/check.py" $receipt $review.root demo cut1
```

Run `python -I -B platform/studio/settlement/receipts/check_python.py` for the interoperability tests and repeat with `-O`. Only those tests also require Node. Python 3.14.10 passed four tests in each mode, including isolated standalone execution, malformed input and mismatched independent references.

## Batch issuance

One private review can serve 1–128 distinct requested labels. Supply one per line on standard input. The review uses the original manifest, seed, ledger pin and independent root. No directory is created if any request fails verification. Output numbers follow request order, starting at 001. Check the expected recipient separately before using each file. Never share the batch directory. A storage failure can leave a partial directory. Treat it as unusable if `complete.json` is missing, preserve it and use a fresh output label. The completion flag cannot authenticate any file.

```powershell
@('buyer099999','buyer000101','buyer050000') | node $tool batch $name $manifest $sourcePin $filePin $review.root $name
if($LASTEXITCODE){throw 'Incomplete private batch'}
'buyer099999' | node $tool check "platform/.local/receipts/batch-$name/receipt-001.json" $review.root demo cut1
```

Local scale check on Windows with Node 22.22.3, 32 MiB of V8 old space and the existing 100,000-row manifest ending in `d70db`. Singles measured 1.62–1.75 s each across four separate processes. One batch of 128 evenly spaced labels took 1.844 s including file writes after establishing the root. Total receipt size was 196,385 bytes. The standalone Python implementation verified all 128 and matched their amounts to the original rows in 39.42 ms in one process. These are observations from a single local drill, excluding manifest creation and root setup. The issuer rechecks every allocation once per batch.

## Compare private receipts with signed local payments

The [reconciler](reconcile.mjs) checks every wallet in the small VM exercises, including a fully withdrawn buyer with a zero balance. It records the original private review and a fresh root before learning whether the pool will open. After settlement it requires the same close digest, including the mint, access history and price evidence, and the exact reviewed sequence of payment observations. The [reviewer](../clearance.mjs) must have issued both reports in the same process against the same inputs. Recreate them from preserved evidence after a restart. The comparison rejects copied reports and generates no new permission to release funds.

| Local scenario | Receipt rows | Refund payments | Vested claims | Expected result |
| --- | ---: | ---: | ---: | --- |
| [Failed close](../transfers/README.md) | 41 | 41 | 0 | 40 SOL returned to 40 wallets, including one split refund |
| [Pool rollback](../../activation/cycle.py) | 100 | 100 | 0 | All 1,090 SOL returned and conditional token amounts cancelled |
| Regular activation | 100 | 10 | 102 | 970 SOL returned, 120 SOL accepted and 400M tokens paid over time |
| Founding activation | 100 | 10 | 102 | Same totals under founding admission rules |

The counts exclude deposits, earlier withdrawals, activation and recovery. The Community continuation repeats the founding exercise. These are separate synthetic cases. The [smaller unit tests](reconcile.test.mjs) use different payment splits and additionally reject a changed mint with otherwise identical inputs, reused IDs, missing rows and moving one unit between two wallets while preserving totals.

Run from the checkout root with the [offline VM prerequisites](../../VM_CHECKS.md).

```powershell
node --test platform/studio/settlement/receipts/reconcile.test.mjs
$python='platform/studio/cards/probes/.local/lab/Scripts/python.exe'
& $python -I -B platform/studio/settlement/transfers/replay.py
& $python -I -B platform/studio/activation/cycle.py
```

Each run generates disposable blinding material, so the evidence digests change. The cycle now includes the receipt commitment in its v4 close and v2 completion records. The failed-close exercise uses a v2 completion record. The per-wallet check relies on the existing movement, timing and distribution reviews. Matching every receipt still cannot show that a program enforces these rules, that the original input list was complete, or that anyone received a live payment.

## Check all eight synthetic books independently

```powershell
python -I -B platform/studio/settlement/receipts/check_examples.py
python -I -O -B platform/studio/settlement/receipts/check_examples.py
```

The [cross-check](check_examples.py) requires Node 22 and Python. It generates private receipts for every row of the [eight comparison cases](../../../../docs/10X_SETTLEMENT_OPTIONS.md#reusable-arithmetic-checks-for-a-candidate) in memory. Python checks the pinned inputs, verifies all 379 proofs and calculates the expected amounts directly from the simple structures of these cases. It consumes no JavaScript reference output file. In particular, it checks exactly which 30 of 90 equally sized small bids get one extra token unit. The test uses the same process group for issuance and root delivery. Real participants would need an independently authenticated root. These calculations cover the named cases only.
