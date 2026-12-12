import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalJson } from '../../../security/canonical.mjs';
import { roundTime, leadMs } from '../../../randomness/request-plan.mjs';
import { mondayUtc } from '../../earn/awards.mjs';
import { decodeEvent } from '../../rewards/book.mjs';
import { openCombinedJournal } from '../../rewards/journal.mjs';
import { openDrawJournal } from '../integration/journal.mjs';
import { recordIntent, bindReveal, reconcileDraw } from './replay.mjs';

const proof = JSON.parse(readFileSync(new URL('../../../beacon/fixtures/round-30000000.json', import.meta.url)));
const at = roundTime(proof.round) / 1000;
const cut = { at, slot: at, order: 0 };
const committedAt = at - leadMs / 1000, start = mondayUtc(committedAt);
const id = '10X', priceLamports = 10_000_000n;
const choices = () => Object.fromEntries(['model', 'backdrop', 'symbol'].map(k =>
  [k, [{ name: 'Red', weight: 1 }, { name: 'Blue', weight: 3 }]]));
const mint = (owner = 'Ada') => ({ kind: 'mint', committedAt, traitChoices: choices(),
  event: { id, owner, assetId: 'A', eventId: 'mint-A', paidLamports: priceLamports } });
const entry = (log, seq) => JSON.parse(log.prepare('SELECT body FROM card_recovery WHERE seq=?').get(seq).body);

function fixture(t, { pair = false, disk = false } = {}) {
  const dir = disk && mkdtempSync(join(tmpdir(), 'card-replay-'));
  const path = file => disk ? join(dir, file) : ':memory:';
  const files = [path('journal.sqlite'), path('log.sqlite')];
  let db = new DatabaseSync(files[0]), log = new DatabaseSync(files[1]);
  t.after(() => {
    db.close();
    log.close();
    if (disk) { for (const file of files) unlinkSync(file); rmdirSync(dir); }
  });
  const initial = openCombinedJournal(db);
  initial.append([
    { kind: 'earn', eventId: 'week', action: 'open', body: { at: start, start }, slot: start, order: 0 },
    { kind: 'open', eventId: 'founding', id, founding: true, opensAt: start, priceLamports,
      at: start, slot: start, order: 1 },
    { kind: 'launch', eventId: 'live', id, successful: true, at: start, slot: start, order: 2 },
  ]);
  // The pair test assumes two earlier trusted 1X issues. Only its upgrade
  // uses the signed round. The ordinary mint tests start with no Cards.
  if (pair) initial.append(['A', 'B'].map((assetId, i) => ({
    ...mint().event, kind: 'mint', eventId: 'seed-' + i, assetId, at: start, slot: start, order: i + 3,
    draw: { ticket: 0, proofId: assetId.toLowerCase().repeat(64),
      attributes: { model: 'Old', backdrop: 'Old', symbol: 'Old' } },
  })));
  const prefix = initial.checkpoint();
  return { db, log, prefix, restart() {
    db.close(); log.close();
    db = new DatabaseSync(files[0]); log = new DatabaseSync(files[1]);
    return { db, log };
  } };
}

async function staged(t) {
  const { db, log, prefix } = fixture(t);
  const { pin } = recordIntent(db, log, prefix, mint());
  const reveal = await bindReveal(db, log, pin, proof, cut);
  return { db, log, prefix, pin, reveal };
}

test('private evidence gate must explicitly accept, and is skipped on an exact retry', async t => {
  const { db, log, prefix, reveal } = await staged(t);
  for (const objection of [false, null, undefined, 'truthy']) {
    await assert.rejects(reconcileDraw(db, log, reveal, result => {
      assert.equal(result.receipt.result.assetId, 'A');
      result.receipt.result.level = -1;
      return objection;
    }), /Unverified Card/);
    assert.deepEqual(openDrawJournal(db, { expectedHead: prefix.head }).checkpoint(), prefix);
  }
  const done = await reconcileDraw(db, log, reveal, async result => result.receipt.result.level >= 1);
  assert.deepEqual(await reconcileDraw(db, log, reveal, () => assert.fail('already confirmed')), done);
});

test('invalid requests leave no pending event or recovery entry', async t => {
  const { db, log, prefix } = fixture(t);
  const j = openDrawJournal(db, { expectedHead: prefix.head });
  const broken = mint();
  broken.traitChoices.symbol.push({ name: ' Unusable ', weight: 1 });
  for (const input of [broken, { ...mint(), committedAt: 253370764799 }]) {
    assert.throws(() => j.commit(input), /invalid_id|UTC second/);
    assert.throws(() => recordIntent(db, log, prefix, input), /invalid_id|UTC second/);
    assert.deepEqual(j.checkpoint(), prefix);
    if (log.prepare("SELECT 1 FROM sqlite_schema WHERE name='card_recovery'").get())
      assert.equal(log.prepare('SELECT 1 FROM card_recovery LIMIT 1').get(), undefined);
  }
  const valid = j.commit(mint());
  const intent = recordIntent(db, log, prefix, mint());
  assert.equal(intent.requestDigest, valid.requestDigest);
  const pin = await bindReveal(db, log, intent.pin, proof, cut);
  const done = await reconcileDraw(db, log, pin);
  assert.equal(done.checkpoint.count, prefix.count + 1);
  assert.equal(done.result.receipt.eventId, broken.event.eventId);
});

test('file restart after commitment and before posting preserves the exact request, proof and cut', async t => {
  const { prefix, restart, ...handles } = fixture(t, { disk: true });
  let { db, log } = handles;
  const command = mint();
  const { pin, requestDigest, targetRound } = recordIntent(db, log, prefix, command);
  command.event.owner = 'Altered';
  command.traitChoices.model[0].weight = 999;
  ({ db, log } = restart());
  const intent = entry(log, 1);
  assert.deepEqual(intent.prefix, prefix);
  assert.equal(intent.requestDigest, requestDigest);
  assert.equal(targetRound, proof.round);
  assert.equal(intent.request.event.paidLamports, String(priceLamports));
  assert.equal(intent.request.event.minter, 'Ada');
  assert.deepEqual(intent.request.traitChoices, choices());
  assert.equal(log.prepare('SELECT body FROM card_recovery').get().body, canonicalJson(intent));
  const signature = { ...proof }, observation = { ...cut };
  const pending = bindReveal(db, log, pin, signature, observation);
  signature.signature = 'bad';
  observation.order = 999;
  const reveal = await pending;
  assert.deepEqual(entry(log, 2).proof, proof);
  assert.deepEqual(entry(log, 2).cut, cut);
  db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON studio_rewards BEGIN SELECT RAISE(ABORT,'offline'); END");
  await assert.rejects(reconcileDraw(db, log, reveal), /offline/);
  assert.deepEqual(openDrawJournal(db, { expectedHead: prefix.head }).checkpoint(), prefix);
  ({ db, log } = restart());
  const done = await reconcileDraw(db, log, reveal);
  assert.equal(done.result.requestDigest, requestDigest);
  assert.equal(done.result.receipt.result.owner, 'Ada');
  assert.equal(done.checkpoint.count, prefix.count + 1);
  assert.equal(done.executable, false);
  ({ db, log } = restart());
  assert.deepEqual(await reconcileDraw(db, log, done.pin), done);
  const journal = openDrawJournal(db, { expectedHead: done.checkpoint.head });
  assert.equal(journal.collection(id).minted, 1);
  assert.equal(journal.audit(id, at).cards.weight, BigInt(journal.card('A').level));
});

test('crash after posting a paired upgrade and before confirmation never writes the pair again', async t => {
  const { db, log, prefix, restart } = fixture(t, { pair: true, disk: true });
  const { pin } = recordIntent(db, log, prefix, { kind: 'upgrade', committedAt, traitChoices: choices(),
    event: { eventId: 'pair', owner: 'Ada', primary: 'A', secondary: 'B', primaryVersion: 1,
      secondaryVersion: 1, rerollArtwork: true, paidUsd: 2n } });
  const reveal = await bindReveal(db, log, pin, proof, cut);
  log.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON card_recovery WHEN NEW.seq=3 BEGIN SELECT RAISE(ABORT,'lost confirmation'); END");
  await assert.rejects(reconcileDraw(db, log, reveal), /lost confirmation/);
  const expected = entry(log, 2).expected;
  assert.equal(db.prepare('SELECT head FROM studio_rewards WHERE event_id=?').get('pair').head, expected.head);
  const recovered = restart();
  recovered.db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON studio_rewards BEGIN SELECT RAISE(ABORT,'duplicate'); END");
  const done = await reconcileDraw(recovered.db, recovered.log, reveal);
  assert.deepEqual(await reconcileDraw(recovered.db, recovered.log, reveal), done);
  const j = openDrawJournal(recovered.db, { expectedHead: done.checkpoint.head });
  assert.equal(j.card('A').version, 2);
  assert.equal(j.card('A').level, 2);
  assert.equal(j.card('B').version, 2);
  assert.equal(j.collection(id).minted, 2);
  assert.equal(j.audit(id, at).cards.weight, 2n + BigInt(j.card('B').level));
});

test('conflicts, unknown pins, wrong entropy and stale ordering cannot advance the log', async t => {
  const { db, log, prefix } = fixture(t);
  assert.throws(() => recordIntent(db, log, { ...prefix, count: 99 }, mint()), /checkpoint/);
  const { pin } = recordIntent(db, log, prefix, mint());
  assert.throws(() => recordIntent(db, log, prefix, mint('Bea')), /conflicting/);
  assert.throws(() => log.exec('UPDATE card_recovery SET body=body'), /Append only/);
  assert.throws(() => log.exec('DELETE FROM card_recovery'), /Append only/);
  assert.throws(() => log.exec('INSERT OR REPLACE INTO card_recovery SELECT * FROM card_recovery'), /Out-of-order/);
  await assert.rejects(reconcileDraw(db, log, pin), /pin/);
  await assert.rejects(bindReveal(db, log, { ...pin, head: '0'.repeat(64) }, proof, cut), /pin/);
  await assert.rejects(bindReveal(db, log, pin, { ...proof, randomness: '0'.repeat(64) }, cut), /entropy/);
  await assert.rejects(bindReveal(db, log, pin, proof, { ...cut, at: at - 1 }), /unavailable/);
  await assert.rejects(bindReveal(db, log, pin, proof, { ...cut, slot: start }), /Stale/);
  const reveal = await bindReveal(db, log, pin, proof, cut);
  await assert.rejects(bindReveal(db, log, pin, proof, { ...cut, order: 1 }), /conflicting/);
  await assert.rejects(reconcileDraw(db, log, { ...reveal, head: pin.head }), /pin/);
  assert.deepEqual(openDrawJournal(db, { expectedHead: prefix.head }).checkpoint(), prefix);
});

test('lost, changed or reordered recovery entries fail independent validation even if triggers are removed', async t => {
  for (const sql of [
    'DELETE FROM card_recovery WHERE seq=2',
    "UPDATE card_recovery SET body=replace(body,'Ada','Bea') WHERE seq=1",
    'UPDATE card_recovery SET body=(SELECT body FROM card_recovery WHERE seq=2) WHERE seq=1',
    "UPDATE card_recovery SET body=replace(body,'\"order\":0','\"order\":1') WHERE seq=2",
  ]) {
    const { db, log, reveal, prefix } = await staged(t);
    log.exec('DROP TRIGGER no_edit; DROP TRIGGER no_remove; ' + sql);
    await assert.rejects(reconcileDraw(db, log, reveal), /entries|chain/);
    assert.deepEqual(openDrawJournal(db, { expectedHead: prefix.head }).checkpoint(), prefix);
  }
});

test('lost and edited reward prefixes, or an intervening valid observation, do not permit a rebase', async t => {
  for (const sql of ["DELETE FROM studio_rewards WHERE seq=3",
    "UPDATE studio_rewards SET request=replace(request,'10000000','10000001') WHERE seq=2"]) {
    const { db, log, reveal } = await staged(t);
    db.exec(sql);
    await assert.rejects(reconcileDraw(db, log, reveal), /journal|receipt/i);
    assert.equal(db.prepare("SELECT 1 FROM studio_rewards WHERE event_id='mint-A'").get(), undefined);
  }
  const { db, log, reveal, prefix } = await staged(t);
  openDrawJournal(db, { expectedHead: prefix.head }).append([
    { kind: 'open', id: 'next', eventId: 'next', priceLamports, ...cut },
  ]);
  await assert.rejects(reconcileDraw(db, log, reveal), /successor/);
});

test('a valid journal row matching event ID and proof ID but changing the result cannot confirm', async t => {
  const { db, log, reveal, prefix } = await staged(t);
  const event = decodeEvent(JSON.parse(entry(log, 2).expected.request));
  event.draw.attributes.model = 'Changed';
  const altered = openCombinedJournal(db, { expectedHead: prefix.head }).append([event]);
  await assert.rejects(reconcileDraw(db, log, reveal), /successor/);
  assert.equal(openDrawJournal(db, { expectedHead: altered.head }).checkpoint().count, prefix.count + 1);
});

test('loss of an already confirmed observation cannot silently trigger another posting', async t => {
  const { db, log, reveal } = await staged(t);
  const done = await reconcileDraw(db, log, reveal);
  db.exec("DELETE FROM studio_rewards WHERE event_id='mint-A'");
  for (const pin of [reveal, done.pin]) await assert.rejects(reconcileDraw(db, log, pin), /missing/);
});
