// Single-request local rehearsal. The caller retains each pin independently.
// The reward journal and this private recovery log use separate SQLite files.
import { DatabaseSync } from 'node:sqlite';
import { canonicalJson } from '../../../security/canonical.mjs';
import { transaction } from '../../../storage/database.mjs';
import { validateTraitChoices } from '../../../randomness/draw-protocol.mjs';
import { digest, fields, integer, requireInput as check } from '../../access/validation.mjs';
import { copyPages } from '../../rewards/pages.mjs';
import { openDrawJournal } from '../integration/journal.mjs';

const scope = '10x.studio.draw.recovery.v1';
const empty = Object.freeze({ count: 0, head: digest([scope]) });
const phases = ['intent', 'reveal', 'confirmed'];
const equal = (a, b) => canonicalJson(a) === canonicalJson(b);
const next = (pin, body) => Object.freeze({
  count: pin.count + 1, head: digest([scope, pin.head, phases[pin.count], body]),
});

function initialize(log) {
  check(!log.isTransaction, 'Recovery log requires an independent commit');
  const tables = log.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
  check(tables.every(t => t.name === 'card_recovery'), 'Use a separate recovery database');
  log.exec(`
    CREATE TABLE IF NOT EXISTS card_recovery (
      seq INTEGER PRIMARY KEY CHECK(seq BETWEEN 1 AND 3),
      body TEXT NOT NULL, head TEXT NOT NULL UNIQUE
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS consecutive BEFORE INSERT ON card_recovery
      WHEN NEW.seq <> (SELECT COUNT(*) + 1 FROM card_recovery)
      BEGIN SELECT RAISE(ABORT,'Out-of-order recovery entry'); END;
    CREATE TRIGGER IF NOT EXISTS no_edit BEFORE UPDATE ON card_recovery
      BEGIN SELECT RAISE(ABORT,'Append only'); END;
    CREATE TRIGGER IF NOT EXISTS no_remove BEFORE DELETE ON card_recovery
      BEGIN SELECT RAISE(ABORT,'Append only'); END;
  `);
}

function readLog(log, expected, allowConfirmation = false) {
  fields(expected, ['count', 'head']);
  integer(expected.count, 0, 3);
  const rows = log.prepare('SELECT * FROM card_recovery ORDER BY seq').all();
  check(rows.length === expected.count || (allowConfirmation && expected.count === 2 && rows.length === 3),
    'Missing or conflicting recovery entries');
  const entries = [];
  let pin = empty;
  for (const row of rows) {
    const body = JSON.parse(row.body);
    pin = next(pin, body);
    check(row.seq === pin.count && row.body === canonicalJson(body) && row.head === pin.head,
      'Invalid recovery chain');
    entries.push(body);
  }
  check((rows[expected.count - 1]?.head ?? empty.head) === expected.head, 'Recovery pin mismatch');
  const [intent, reveal, confirmed] = entries;
  return { intent, reveal, confirmed, pin };
}

function append(log, prior, body) {
  check(!log.isTransaction, 'Recovery log requires an independent commit');
  return transaction(log, () => {
    readLog(log, prior);
    const pin = next(prior, body);
    log.prepare('INSERT INTO card_recovery VALUES(?,?,?)').run(pin.count, canonicalJson(body), pin.head);
    return pin;
  });
}

function reviewed(db, checkpoint, founder) {
  fields(checkpoint, ['count', 'head']);
  const journal = openDrawJournal(db, { expectedHead: checkpoint.head, founder });
  check(equal(journal.checkpoint(), checkpoint), 'Reward checkpoint mismatch');
  return journal;
}

const amountField = kind => kind === 'mint' ? 'paidLamports' : 'paidUsd';

export function recordIntent(db, log, checkpoint, input, founder = null) {
  const prefix = structuredClone(checkpoint);
  const request = structuredClone(input);
  const { requestDigest, targetRound } = reviewed(db, prefix, founder).commit(request);
  const { kind, event } = request;
  if (kind === 'mint') event.minter ??= event.owner;
  else event.rerollArtwork ??= false;
  if (kind === 'mint' || event.rerollArtwork) {
    check(equal(validateTraitChoices(request.traitChoices), request.traitChoices), 'Unbound trait fields');
  } else check(!Object.hasOwn(request, 'traitChoices'), 'Unused trait catalog');
  const key = amountField(kind);
  event[key] = String(event[key]);
  initialize(log);
  const pin = append(log, empty, { prefix, founder, request, requestDigest, targetRound });
  return Object.freeze({ pin, requestDigest, targetRound });
}

function restore(journal, intent) {
  const request = structuredClone(intent.request);
  const key = amountField(request.kind);
  request.event[key] = BigInt(request.event[key]);
  const handle = journal.commit(request);
  check(handle.requestDigest === intent.requestDigest && handle.targetRound === intent.targetRound,
    'Changed draw preimage');
  return handle;
}

// Replay the reviewed prefix, including its receipt hashes, through the same
// adapter in disposable storage. Even after an interrupted confirmation we
// can derive the sole acceptable successor independently of the actual tail.
async function simulate(db, intent, proof, cut) {
  const scratch = new DatabaseSync(':memory:');
  try {
    openDrawJournal(scratch);
    const insert = scratch.prepare('INSERT INTO studio_rewards VALUES(?,?,?,?)');
    const prefix = db.prepare('SELECT * FROM studio_rewards WHERE seq<=? ORDER BY seq');
    transaction(scratch, () => {
      for (const row of prefix.iterate(intent.prefix.count))
        insert.run(row.seq, row.event_id, row.request, row.head);
      copyPages(db, scratch, intent.prefix.count);
    });
    const journal = reviewed(scratch, intent.prefix, intent.founder);
    const result = await restore(journal, intent).settle(proof, cut);
    const expected = tip(scratch);
    check(expected.seq === intent.prefix.count + 1 && expected.head === result.head, 'Invalid draw replay');
    return { expected, result };
  } finally {
    scratch.close();
  }
}

function tip(db) {
  return db.prepare('SELECT * FROM studio_rewards ORDER BY seq DESC LIMIT 1').get();
}

export async function bindReveal(db, log, expectedIntent, beacon, observation) {
  const pin = structuredClone(expectedIntent);
  check(pin?.count === 1, 'An independent intent pin is required');
  const { intent } = readLog(log, pin);
  const proof = structuredClone(beacon), cut = structuredClone(observation);
  const { expected } = await simulate(db, intent, proof, cut);
  reviewed(db, intent.prefix, intent.founder);
  return append(log, pin, { proof, cut, expected });
}

export async function reconcileDraw(db, log, expectedReveal, beforePost = undefined) {
  const prior = structuredClone(expectedReveal);
  check(prior?.count === 2 || prior?.count === 3, 'An independent reveal or confirmation pin is required');
  check(!log.isTransaction && !db.isTransaction, 'Recovery requires committed history');
  const { intent, reveal } = readLog(log, prior, true);
  const { expected, result } = await simulate(db, intent, reveal.proof, reveal.cut);
  check(equal(expected, reveal.expected), 'Draw replay changed');
  const checkpoint = Object.freeze({ count: expected.seq, head: expected.head });
  const { confirmed, pin } = readLog(log, prior, true);
  if (pin.count === 3) check(equal(confirmed, checkpoint), 'Invalid confirmation');

  if (tip(db)?.seq === intent.prefix.count) {
    check(pin.count === 2, 'Confirmed reward row missing');
    // Optional private VM evidence gate. Never expose staged results as a
    // preview or submit a payment on recovery. An exact successor skips it.
    if (beforePost !== undefined) {
      check(await beforePost(structuredClone(result)) === true, 'Unverified Card settlement');
      check(!db.isTransaction && !log.isTransaction, 'Recovery requires committed history');
      readLog(log, prior);
    }
    const journal = reviewed(db, intent.prefix, intent.founder);
    await restore(journal, intent).settle(reveal.proof, reveal.cut);
  }
  // A committed observation can survive a crash before the separate marker.
  // Never post again, infer success from event ID alone, or accept later rows.
  const actual = tip(db);
  check(actual && equal(actual, expected), 'Unexpected journal successor');
  reviewed(db, checkpoint, intent.founder);
  const finalPin = pin.count === 3 ? pin : append(log, pin, checkpoint);
  return Object.freeze({ pin: finalPin, checkpoint, result, executable: false });
}
