# Recovering one offline Card draw

Run from the repository root with Node 22, built-in SQLite and the existing pinned `platform/beacon` dependencies.

```sh
node --no-addons --test --test-reporter=spec platform/studio/cards/recovery/replay.spec.mjs platform/studio/cards/integration/journal.spec.mjs platform/studio/cards/verified-draw.spec.mjs
```

This experiment uses a separate SQLite recovery log for **one request and one reviewed reward prefix**. It exercises `openDrawJournal` unchanged. Use one offline writer and keep each returned checkpoint independently of the databases. Never infer a trusted checkpoint from the files being recovered.

1. Call `recordIntent(db, log, checkpoint, request, founder)` with the independently retained reward checkpoint `{count, head}`, an empty recovery database and the same input as `openDrawJournal().commit`. The founder defaults to null. Save the returned `pin` before providing a proof. The first canonical row binds the journal prefix, founder, event, integer payment, trait table when applicable, UTC commitment time, request digest and target round.
2. Call `await bindReveal(db, log, intent.pin, proof, {at, slot, order})`. Retain its returned reveal pin before posting. The adapter verifies the signed round and applies the exact request to a disposable copy of the reviewed prefix. The second row binds the proof, observation order and the full expected successor, including its ticket, selected traits when drawn and journal head. The real reward journal is still unchanged.
3. Call `await reconcileDraw(db, log, revealPin)`. This independently replays the request and proof. If the journal still equals the reviewed prefix, it posts through the same verified adapter. If the exact successor already exists, it skips posting. Any other successor, missing prefix, changed history or intervening observation stops recovery. A third log row confirms the resulting reward checkpoint. Retain both `pin` and `checkpoint` from the result.

After interruption, reopen both files and repeat the pending step using the last independently retained pin. The reveal pin also recognizes an exact confirmation if the response was lost. A confirmation pin requires all three rows. Missing evidence, a lost pin between steps or a different journal history requires independent review. Do not create a replacement intent or select another round.

## Evidence and limits

Before saving an intent, the adapter checks every weighted Model, Backdrop and Symbol against the Card ledger’s naming rules. Leading or trailing whitespace invalidates the whole catalog. It preserves accepted names exactly. Reused event IDs and target rounds beyond the journal’s UTC range also fail before commitment. An older invalid intent must remain on hold for review. Editing its names would change the draw.

Nine recovery tests cover preflight, restart from disk, a failed mint insert, loss of confirmation after a successful paired upgrade, invalid entropy and ordering, competing requests, altered logs and prefixes, a different result carrying the same event and proof IDs, deletion of a confirmed posting and the optional private evidence gate. The paired test assumes two earlier synthetic 1X issues. The other mint tests start with no Cards.

The [local Core replay](../probes/README.md) supplies an optional fourth argument to `reconcileDraw`. For a missing successor it receives a private copy of the verified result and must return exactly `true` before posting. On an interrupted write, recheck the retained evidence without charging again. The gate is skipped if the exact successor already exists. Keep the gate and its inputs private. Existing trusted callers still operate without VM evidence.

Quicknet round 30,000,000 is historical and public. It authenticates entropy only. The supplied time, payment, owner, prior history and independently retained pins are trusted fixtures. Pre-publication, fair ordering, enforced completion and real asset or money movement remain outside scope. A privileged operator can inspect staged outcomes, create another log or roll back both files. Local triggers and hashes cannot prevent this. Independent retention of the latest pin is essential to detect coordinated rollback.

Recovery replays the full prefix in memory. It has no concurrent queue, migration, remote publication, signing, billing or live service path.
