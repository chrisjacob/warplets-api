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
    for (const name of ['A', 'B']) ledger.mint({
      ...mint(name), at: committedAt - 1,
      draw: { proofId: name.toLowerCase().repeat(64), ticket: 0,
        attributes: { model: 'Old', backdrop: 'Old', symbol: 'Old' } },
    });
    const request = commitCardDraw(ledger, {
      kind: 'upgrade', committedAt, traitChoices: traitChoices(),
      event: { eventId: 'upgrade', primary: 'A', secondary: 'B', primaryVersion: 1,
        secondaryVersion: 1, owner: 'Ada', rerollArtwork: true, paidUsd: 2n },
    });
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
