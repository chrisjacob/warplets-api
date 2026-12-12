import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { roundTime, leadMs } from '../../../randomness/request-plan.mjs';
import { budget, DAY, emitted, TOKEN } from '../../economics.mjs';
import { mondayUtc } from '../../earn/awards.mjs';
import { address, submission } from '../../earn/fixtures.mjs';
import { openCombinedJournal } from '../../rewards/journal.mjs';
import { LEVEL_QUOTAS, MINT_LIMIT, SUPPLY, DEFAULT_MINT_DELAY } from '../cards.mjs';
import { openDrawJournal } from './journal.mjs';

const proof = JSON.parse(readFileSync(new URL('../../../beacon/fixtures/round-30000000.json', import.meta.url)));
const at = roundTime(proof.round) / 1000;
const committedAt = at - leadMs / 1000;
const launch = committedAt - DAY;
const start = mondayUtc(launch);
const id = '10X', priceLamports = 10_000_000n;
const cut = (time, order = 0) => ({ at: time, slot: time, order });
const base = [
  { kind: 'earn', eventId: 'week', action: 'open', body: { at: start, start }, slot: start, order: 1 },
  { kind: 'open', eventId: 'founding', id, founding: true, opensAt: launch, priceLamports, ...cut(launch) },
  { kind: 'launch', eventId: 'live', id, successful: true, ...cut(launch, 1) },
];
const choices = () => Object.fromEntries(['model', 'backdrop', 'symbol'].map(k =>
  [k, [{ name: 'Red', weight: 1 }, { name: 'Blue', weight: 3 }]]));
const mint = (assetId, extra = {}) => ({
  kind: 'mint', committedAt, traitChoices: choices(),
  event: { eventId: 'mint-' + assetId, id, assetId, owner: 'Ada', paidLamports: priceLamports, ...extra },
});
const upgrade = () => ({
  kind: 'upgrade', committedAt, traitChoices: choices(),
  event: { eventId: 'upgrade', owner: 'M0', primary: 'C0', secondary: 'C1',
    primaryVersion: 1, secondaryVersion: 1, rerollArtwork: true, paidUsd: 2n },
});
function memory(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  return db;
}

// A single historical signed beacon round is available. Only draws through
// openDrawJournal are proof checked. These earlier rows exercise recovery of
// explicitly trusted inventory and must not be presented as verified mints.
function seed(db, count, nextLaunch = false) {
  const prior = openCombinedJournal(db);
  prior.append(base);
  const rows = Array.from({ length: count }, (_, i) => ({
    kind: 'mint', ...mint('C' + i, { owner: 'M' + Math.floor(i / MINT_LIMIT) }).event,
    ...cut(launch + 1, i),
    draw: { proofId: (i + 1).toString(16).padStart(64, '0'), ticket: 0,
      attributes: { model: 'Old', backdrop: 'Old', symbol: 'Old' } },
  }));
  prior.append(rows);
  if (nextLaunch) {
    const opened = committedAt - DEFAULT_MINT_DELAY;
    prior.append([
      { kind: 'open', eventId: 'other', id: 'next', priceLamports, ...cut(opened) },
      { kind: 'launch', eventId: 'second', id: 'next', successful: true, ...cut(opened, 1) },
    ]);
  }
  return openDrawJournal(db, { expectedHead: prior.checkpoint().head });
}

test('only a proof-bound draw posts the Card and starts its share at reveal', async t => {
  const db = memory(t);
  const j = openDrawJournal(db);
  j.append(base);
  const before = j.checkpoint();
  const input = mint('A');
  for (const kind of ['mint', 'upgrade'])
    assert.throws(() => j.append([{ kind }]), /verified Card draw/);
  for (const extra of [{ at }, { ticket: 0 }, { draw: {} }, { proofId: 'a'.repeat(64) }])
    assert.throws(() => j.commit(mint('A', extra)), /fields/);
  assert.throws(() => j.commit(mint('A', { paidLamports: priceLamports - 1n })), /price/);
  assert.throws(() => j.commit({ ...input, committedAt: launch - 1 }), /Backdated/);

  const handle = j.commit(input);
  assert.equal(j.commit(input), handle);
  assert.equal(handle.targetRound, proof.round);
  input.event.owner = 'Altered';
  input.traitChoices.model[0].name = 'Altered';
  assert.throws(() => j.commit(input), /Conflicting/);
  await assert.rejects(handle.settle(proof, cut(at - 1)), /unavailable/);
  await assert.rejects(handle.settle(proof, { ...cut(at), ticket: 0 }), /fields/);
  const invalid = Buffer.alloc(48);
  for (const patch of [
    { chain: 'other' }, { round: proof.round + 1 }, { randomness: '0'.repeat(64) },
    { signature: invalid.toString('hex'), randomness: createHash('sha256').update(invalid).digest('hex') },
  ]) await assert.rejects(handle.settle({ ...proof, ...patch }, cut(at)));
  assert.deepEqual(j.checkpoint(), before);

  const settled = await handle.settle(proof, cut(at));
  const card = j.card('A');
  assert.equal(card.owner, 'Ada');
  // Same vector as the standalone CardLedger for this order and trait table.
  assert.equal(handle.requestDigest, '23d755b649d3a4833485278587d5eb9c0b6a9f3505a116e6bd5f2e8e6cb7b88c');
  assert.equal(settled.proofId, createHash('sha256')
    .update(JSON.stringify([handle.requestDigest, proof.randomness])).digest('hex'));
  assert.equal(card.level, 1);
  assert.deepEqual(card.attributes, { model: 'Red', backdrop: 'Blue', symbol: 'Blue' });
  assert.deepEqual(settled.receipt.result, card);
  assert.equal(settled.executable, false);
  assert.equal(settled.requestDigest, handle.requestDigest);
  const stored = db.prepare("SELECT request FROM studio_rewards WHERE event_id='mint-A'").get();
  assert.equal(JSON.parse(stored.request).draw.proofId, settled.proofId);
  assert.equal(j.checkpoint().count, before.count + 1);
  assert.equal(j.audit(id, at).cards.toBurn, emitted('cards', launch, at));
  assert.equal(j.cardBalance(id, 'A', at).earned, 0n);
  assert.equal(j.cardBalance(id, 'A', at).weight, BigInt(card.level));
  assert.equal(await handle.settle(proof, cut(at)), settled);
  await assert.rejects(handle.settle({ ...proof, chain: 'other' }, cut(at)));
  await assert.rejects(handle.settle(proof, cut(at, 1)), /Conflicting/);
  assert.throws(() => j.commit(mint('A')), /Backdated|recorded/);

  const owner = address(42), amount = budget('cards', launch, at, at + 60);
  j.append([{ kind: 'transfer', eventId: 'swap', assetId: 'A', version: 1,
    from: 'Ada', to: owner, ...cut(at + 60) }]);
  const balance = j.cardBalance(id, 'A', at + 60);
  assert.equal(balance.claimable, amount);
  assert.equal(balance.owner, owner);
  const claim = { kind: 'claimCard', eventId: 'pay', wallet: owner, amount, assetId: 'A',
    version: 2, meme: id, ...cut(at + 60, 1) };
  const paid = j.append([claim]);
  const restored = openDrawJournal(db, { expectedHead: paid.head });
  assert.deepEqual(restored.append([claim]), paid);
  assert.equal(restored.cardBalance(id, 'A', at + 60).claimable, 0n);
  assert.equal(restored.stakeBalance(id, owner, at + 60).liquid, amount);
  assert.equal(restored.mintCount(id, 'Ada'), 1);
});

test('founding issue before launch waits for activation, with no backdated reveal after an observation', async t => {
  const j = openDrawJournal(memory(t));
  j.append(base.slice(0, 2));
  const draw = j.commit(mint('A'));
  j.append([{ kind: 'launch', eventId: 'failed', id, successful: false, ...cut(at + 1) }]);
  await assert.rejects(draw.settle(proof, cut(at)), /Stale/);
  const { receipt } = await draw.settle(proof, cut(at + 2));
  assert.equal(receipt.result.launchIndex, null);
  assert.equal(j.latestIndex, 0);
  assert.throws(() => j.cardBalance(id, 'A', at + 2), /No successful launch/);
  const activated = at + 60;
  j.append([{ kind: 'launch', eventId: 'launched', id, successful: true, ...cut(activated) }]);
  assert.equal(j.latestIndex, 1);
  assert.equal(j.card('A').launchedAt, activated);
  assert.equal(j.cardBalance(id, 'A', activated).earned, 0n);
  assert.equal(j.cardBalance(id, 'A', activated + 10).earned, emitted('cards', activated, activated + 10));
});

test('one inventory snapshot cannot be applied twice while two proofs verify', async t => {
  const j = openDrawJournal(memory(t));
  j.append(base);
  const a = j.commit(mint('A')), b = j.commit(mint('B'));
  const results = await Promise.allSettled([a.settle(proof, cut(at)), b.settle(proof, cut(at, 1))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /Inventory changed|Stale reveal/);
  assert.equal(j.collection(id).minted, 1);
  assert.equal(j.mintCount(id, 'Ada'), 1);
  assert.equal(j.ownedCards('Ada').length, 1);
});

test('999 trusted issues leave one exact level, with lifetime limits isolated by collection', async t => {
  const j = seed(memory(t), SUPPLY - 1, true);
  j.append([{ kind: 'transfer', eventId: 'gift', assetId: 'C0', version: 1,
    from: 'M0', to: 'someone', ...cut(committedAt - 1) }]);
  assert.equal(j.mintCount(id, 'M0'), MINT_LIMIT);
  assert.throws(() => j.commit(mint('extra', { owner: 'someone', minter: 'M0' })), /limit/);
  assert.deepEqual(j.collection(id).remaining, [0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
  const final = j.commit(mint('C999', { owner: 'M0', minter: 'M99' }));
  const first = j.commit(mint('N0', { id: 'next', owner: 'M0' }));
  await final.settle(proof, cut(at));
  await first.settle(proof, cut(at, 1));
  assert.equal(j.card('C999').level, 10);
  const levels = LEVEL_QUOTAS.map(() => 0);
  for (let i = 0; i < SUPPLY; ++i) levels[j.card('C' + i).level - 1]++;
  assert.deepEqual(levels, LEVEL_QUOTAS);
  assert.deepEqual(j.collection(id).remaining, levels.map(() => 0));
  assert.equal(j.mintCount(id, 'M99'), MINT_LIMIT);
  assert.equal(j.ownedCards('M0').length, 11);
  assert.equal(j.mintCount('next', 'M0'), 1);
  assert.equal(j.collection('next').minted, 1);
  assert.throws(() => j.commit({ ...mint('full'), committedAt: at }), /sold out/);
});

test('paired reveal changes both weights prospectively and supplies Earn the transferred Card', async t => {
  const j = seed(memory(t), 2);
  const inventory = j.collection(id);
  const prior = j.cardBalance(id, 'C0', at);
  const request = upgrade();
  assert.throws(() => j.commit({ ...request, event: { ...request.event, paidUsd: 1n } }), /fee/);
  const { receipt } = await j.commit(request).settle(proof, cut(at));
  const { primary, secondary } = receipt.result;
  assert.equal(primary.level, 2);
  assert.equal(primary.attributes.model, 'Old');
  assert.notEqual(secondary.attributes.model, 'Old');
  assert.equal(primary.version, 2);
  assert.equal(secondary.version, 2);
  assert.deepEqual(j.collection(id), inventory);
  assert.equal(j.cardBalance(id, 'C0', at).earned, prior.earned);
  assert.equal(j.cardBalance(id, 'C1', at).earned, prior.earned);
  assert.equal(j.audit(id, at).cards.weight, 2n + BigInt(secondary.level));
  const wallet = address(42), position = { wallet, meme: id, amount: 100n * TOKEN };
  const body = submission(42, { at: at + 2 });
  delete body.cards;
  const { receipts } = j.append([
    { kind: 'transfer', eventId: 'gift', from: 'M0', to: wallet, version: 2, assetId: 'C0', ...cut(at + 1) },
    { kind: 'credit', eventId: 'fund', ...position, source: 'received', evidence: 'fixture', ...cut(at + 1, 1) },
    { kind: 'stake', eventId: 'stake', ...position, ...cut(at + 1, 2) },
    { kind: 'earn', action: 'submit', eventId: 'post', body, slot: body.at, order: 0 },
  ]);
  assert.equal(receipts.at(-1).result.level, 2);
  assert.equal(j.cardBalance(id, 'C0', body.at).owner, wallet);
});

test('transfer during proof verification rejects the entire pair without poisoning the journal', async t => {
  const j = seed(memory(t), 2);
  const pending = j.commit(upgrade()).settle(proof, cut(at));
  j.append([{ kind: 'transfer', eventId: 'swap', assetId: 'C1', version: 1,
    from: 'M0', to: 'M1', ...cut(committedAt + 1) }]);
  const afterMove = j.checkpoint();
  await assert.rejects(pending, /Owner or version/);
  assert.deepEqual(j.checkpoint(), afterMove);
  assert.equal(j.card('C0').version, 1);
  assert.equal(j.card('C1').owner, 'M1');
  assert.equal(j.audit(id, at).cards.weight, 2n);
});

test('upgrading two inactive 1X Cards keeps their launch index and applies new weights to both reserves', async t => {
  const j = seed(memory(t), 2, true);
  const request = upgrade();
  delete request.traitChoices;
  request.event.rerollArtwork = false;
  request.event.paidUsd = 1n;
  const prior = j.cardBalance(id, 'C0', at);
  assert.equal(prior.weight, 0n);
  assert.ok(prior.earned > 0n);
  assert.equal(j.audit('next', at).cards.weight, 0n);
  const { receipt } = await j.commit(request).settle(proof, cut(at));
  const { primary, secondary } = receipt.result;
  assert.equal(primary.launchIndex, 1);
  assert.equal(secondary.launchIndex, 1);
  assert.equal(secondary.attributes.model, 'Old');
  assert.equal(j.latestIndex, 2);
  for (const meme of [id, 'next']) {
    assert.equal(j.cardBalance(meme, 'C0', at).weight, 2n);
    assert.equal(j.cardBalance(meme, 'C1', at).weight, secondary.level > 1 ? BigInt(secondary.level) : 0n);
    assert.ok(j.cardBalance(meme, 'C0', at + 60).earned > j.cardBalance(meme, 'C0', at).earned);
  }
  assert.equal(j.cardBalance(id, 'C0', at).earned, prior.earned);
  assert.equal(j.cardBalance('next', 'C0', at).earned, 0n);
});

test('SQLite interruption rolls back issue and rewards, deterministic retry uses the reviewed prefix', async t => {
  const db = memory(t);
  const j = openDrawJournal(db);
  const { head } = j.append(base);
  const draw = j.commit(mint('A'));
  db.exec("CREATE TEMP TRIGGER offline BEFORE INSERT ON studio_rewards BEGIN SELECT RAISE(ABORT,'offline'); END");
  await assert.rejects(draw.settle(proof, cut(at)), /offline/);
  assert.throws(() => j.collection(id), /Reopen/);
  db.exec('DROP TRIGGER offline');
  const restored = openDrawJournal(db, { expectedHead: head });
  assert.equal(restored.collection(id).minted, 0);
  assert.equal(restored.audit(id, at).cards.weight, 0n);
  const retry = restored.commit(mint('A'));
  assert.equal(retry.requestDigest, draw.requestDigest);
  await retry.settle(proof, cut(at));
  assert.equal(restored.collection(id).minted, 1);
  assert.equal(restored.audit(id, at).cards.weight, BigInt(restored.card('A').level));
});
