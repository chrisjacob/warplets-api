// Optional integration with the existing pinned BLS library and public round.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roundTime, leadMs } from '../../randomness/request-plan.mjs';
import { CardLedger } from './cards.mjs';
import { commitCardDraw } from './verified-draw.mjs';

const proof = JSON.parse(readFileSync(new URL('../../beacon/fixtures/round-30000000.json', import.meta.url)));
const at = roundTime(proof.round) / 1000;
const committedAt = at - leadMs / 1000;
const traitChoices = () => Object.fromEntries(['model', 'backdrop', 'symbol'].map(k =>
  [k, [{ name: 'Red', weight: 2 }, { name: 'Blue', weight: 1 }]]));
const mint = assetId => ({ eventId: 'mint-' + assetId, assetId, owner: 'Ada', paidLamports: 10_000_000n, id: 'one' });
function collection() {
  const ledger = new CardLedger();
  ledger.open({ id: 'one', founding: true, opensAt: committedAt - 10, priceLamports: 10_000_000n });
  ledger.launch({ id: 'one', successful: true, eventId: 'launch', at: committedAt - 10 });
  return ledger;
}

function issuedPair(ledger) {
  for (const name of ['A', 'B']) ledger.mint({
    ...mint(name), at: committedAt - 1,
    draw: { proofId: name.toLowerCase().repeat(64), ticket: 0,
      attributes: { model: 'Old', backdrop: 'Old', symbol: 'Old' } },
  });
  return { kind: 'upgrade', committedAt, traitChoices: traitChoices(),
    event: { eventId: 'upgrade', primary: 'A', secondary: 'B', primaryVersion: 1,
      secondaryVersion: 1, owner: 'Ada', rerollArtwork: true, paidUsd: 2n } };
}

test('every potential artwork result must pass the Card check before a mint or upgrade commitment', async () => {
  const ledger = collection();
  const pair = issuedPair(ledger);
  const issue = { kind: 'mint', committedAt, event: mint('C'), traitChoices: traitChoices() };
  const initial = ledger.collection('one');
  for (const input of [issue, pair]) {
    for (const field of ['model', 'backdrop', 'symbol']) {
      for (const name of [' Red', 'Blue ', '\u00a0Blue']) {
        const catalog = traitChoices();
        catalog[field] = [{ name: 'Valid', weight: 1_000_000 }, { name, weight: 1 }];
        assert.throws(() => commitCardDraw(ledger, { ...input, traitChoices: catalog }), /invalid_id/);
      }
    }
  }
  assert.deepEqual(ledger.collection('one'), initial);
  assert.equal(ledger.getCard('A').version, 1);
  assert.equal(ledger.getCard('B').version, 1);
  pair.traitChoices.model = [{ name: 'Blue Sky', weight: 1 }];
  const approved = await commitCardDraw(ledger, pair).settle(proof, at);
  assert.equal(approved.result.secondary.attributes.model, 'Blue Sky');
  assert.equal(approved.result.primary.attributes.model, 'Old');
});

test('preflight rejects reused event IDs, invalid option types and unreachable reveal times', () => {
  const ledger = collection();
  const pair = issuedPair(ledger);
  const issue = { kind: 'mint', committedAt, event: mint('C'), traitChoices: traitChoices() };
  const change = (input, patch) => () => commitCardDraw(ledger, { ...input, event: { ...input.event, ...patch } });
  assert.throws(change(issue, { eventId: 'launch' }), /already recorded/);
  assert.throws(change(pair, { eventId: 'mint-A' }), /already recorded/);
  assert.throws(change(issue, { minter: null }), /invalid_id/);
  assert.throws(change(pair, { rerollArtwork: null, paidUsd: 1n }), /Invalid upgrade/);
  assert.throws(() => commitCardDraw(ledger, { ...issue, committedAt: 253370764799 }), /UTC second/);
});

test('real BLS proof binds the committed Card request, round, trait catalog and remaining inventory', async () => {
  const ledger = collection();
  const params = { kind: 'mint', event: mint('A'), committedAt, traitChoices: traitChoices() };
  const request = commitCardDraw(ledger, params);
  const other = commitCardDraw(ledger, { ...params, event: mint('B') });
  const replay = commitCardDraw(collection(), params);
  assert.equal(request.targetRound, proof.round);
  assert.notEqual(request.requestDigest, other.requestDigest);
  assert.equal(request.requestDigest, replay.requestDigest);
  params.event.owner = 'Altered';
  params.traitChoices.model[0].name = 'Altered';
  await assert.rejects(request.settle(proof, at - 1), /unavailable/);
  for (const patch of [
    { chain: 'wrong' }, { round: proof.round - 1 }, { randomness: '0'.repeat(64) },
    { signature: '0'.repeat(96) },
  ]) await assert.rejects(request.settle({ ...proof, ...patch }, at));
  assert.equal(ledger.collection('one').minted, 0);
  const result = await request.settle(proof, at);
  assert.equal(result.result.owner, 'Ada');
  assert.notEqual(result.result.attributes.model, 'Altered');
  assert.deepEqual(result, await replay.settle(proof, at));
  assert.equal(result, await request.settle(proof, at + 1));
  await assert.rejects(other.settle(proof, at), /Inventory changed/);
  assert.equal(ledger.collection('one').minted, 1);
});

test('paired reveal uses the original odds and updates both versions only if ownership survives the draw', async () => {
  const issue = () => {
    const ledger = collection();
    const request = commitCardDraw(ledger, issuedPair(ledger));
    return { ledger, request };
  };
  const { ledger, request } = issue();
  const { result } = await request.settle(proof, at);
  assert.equal(result.primary.level, 2);
  assert.equal(result.primary.attributes.model, 'Old');
  assert.notEqual(result.secondary.attributes.model, 'Old');
  assert.equal(ledger.collection('one').minted, 2);
  const changed = issue();
  changed.ledger.transfer({ eventId: 'move', from: 'Ada', to: 'Bea', assetId: 'B', version: 1, at: committedAt + 1 });
  await assert.rejects(changed.request.settle(proof, at), /Owner/);
  assert.equal(changed.ledger.getCard('A').version, 1);
});
