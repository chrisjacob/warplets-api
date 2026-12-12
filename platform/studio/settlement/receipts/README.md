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
