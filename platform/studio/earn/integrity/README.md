# Private Earn similarity rehearsal

Run `node --test platform/studio/earn/integrity/screen.test.mjs` from the repository root. Everything is synthetic and local.

The existing Earn ledger still handles exact post aliases, X edit chains, normalized text and sorted image hashes at admission. This optional check looks for near matches across the same week's admitted X and Farcaster captures before assessment.

1. Pass `screenCohort(batch, table, approvedImagePin)` the synthetic source label, week start, round, review time, 48-hour signals and minimal captured fields demonstrated in the test. It recomputes each admission content hash. Each captured image needs a precomputed 64-bit fingerprint keyed by its SHA-256 digest and covered by an independently retained table pin. The fixture uses `imageTablePin` to simulate that approval.
2. Review the private flags against the original evidence. Call `screen.resolve({pin, reviewer, decisions})` with exactly one explicit `clear` or `plagiarism` decision and a private evidence reference for each flagged admission. A match alone changes nothing. Existing exclusions stay intact.
3. Pass only the resulting `signals` into the existing plan for `ledger.jobs(plan)`. The ledger checks the complete roster and observations again. Keep the screen, decisions and digests private. The test follows synthetic assessments through QA, settlement and redacted reports.

## Bounds and limitations

The experiment stops above 4,096 entries, 1,024 UTF-16 units or 64 normalized words per snippet. It accepts up to four image digests per post. These are fixture bounds. Splitting a week into independent subsets could miss matches.

Text uses NFKC, lowercase and Unicode word pairs after removing format characters. A candidate needs six distinct adjacent pairs and Jaccard overlap of at least 3/5. Images use Hamming distance at most three across 64 bits. Such a match must share one of four 16-bit bands. The thresholds are uncalibrated examples.

An inverted index holds at most eight posts per key. A crowded key generates no pairs. A post goes to private review if crowded terms alone could meet the overlap threshold or any image band is crowded. Each post has at most 63 text keys and 16 image keys, each with at most seven other candidates. The screen retains one strongest example per modality and entry.

Common templates can trigger review. Short phrases, paraphrases, unsegmented text and transformations can evade detection. The tool does not decode images, verify the fingerprint producer, authenticate a reviewer, establish ownership or enforce a production gate. No model call, public finding, account ban or score override occurs.
