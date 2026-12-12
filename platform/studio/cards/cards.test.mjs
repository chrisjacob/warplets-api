import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  CardLedger, cardWeight, cardStatus, DEFAULT_MINT_DELAY, LEVEL_QUOTAS,
  MINT_LIMIT, SUPPLY, upgradeFeeUsd,
} from './cards.mjs';

const priceLamports = 10_000_000n;
const attributes = { model: 'Comet', backdrop: 'Night', symbol: 'Star' };
const digest = input => createHash('sha256').update(input).digest('hex');
const launch = (id, at, successful = true) => ({ id, at, successful, eventId: 'launch-' + id });
function founding() {
  const ledger = new CardLedger();
  ledger.open({ id: 'one', founding: true, priceLamports, opensAt: 10 });
  return ledger;
}
function mint(assetId, at, ticket = 0, owner = 'Ada', id = 'one') {
  return {
    eventId: 'mint-' + assetId, id, at, assetId, owner, paidLamports: priceLamports,
    draw: { proofId: digest('mint-' + assetId), ticket, attributes: { ...attributes } },
  };
}
function pair(ticket = 0, at = 40) {
  return {
    eventId: 'pair', primary: 'A', secondary: 'B', primaryVersion: 1, secondaryVersion: 1,
    at, owner: 'Ada', paidUsd: 1n, draw: { proofId: digest('pair'), ticket },
  };
}
function nextLaunch(ledger, id, at) {
  ledger.open({ id, priceLamports });
  return ledger.launch(launch(id, at));
}

test('successful launch index alone advances the Card clock across all levels', () => {
  for (let level = 1; level <= 10; level++) {
    const card = { level, mintedAt: 12, launchIndex: 3, launchedAt: 13 };
    for (let latest = 0; latest <= 14; latest++) {
      assert.equal(cardWeight(card, latest, 11), 0);
      assert.equal(cardWeight(card, latest, 12), 0);
      assert.equal(cardWeight(card, latest, 13), latest >= 3 && latest < 3 + level ? level : 0);
    }
    assert.equal(cardWeight({ ...card, mintedAt: null }, 3, 100), 0);
    assert.equal(cardWeight({ ...card, launchIndex: null }, 3, 100), 0);
    assert.equal(cardStatus(card, 3 + level, 15), 'Reward Period Complete');
  }
  assert.throws(() => cardWeight({ level: 11, mintedAt: 1, launchIndex: 1 }, 1, 1));
  assert.throws(() => cardWeight({ level: 1, mintedAt: 1, launchIndex: 0 }, 1, 1));
  assert.throws(() => cardWeight({ level: 1, mintedAt: 1, launchIndex: 1 }, 1, 1.5));
});

test('founding mint, failed attempt, retries and regular failures never create extra cycles', () => {
  const ledger = founding();
  assert.throws(() => ledger.mint(mint('A', 9)), /unavailable/);
  assert.throws(() => ledger.open({ id: 'second-founder', founding: true, priceLamports, opensAt: 20 }));
  const pending = ledger.mint(mint('A', 10));
  assert.equal(cardStatus(pending, 0, 9), 'Unminted');
  assert.equal(cardStatus(pending, 0, 10), 'Awaiting launch');
  ledger.mint(mint('B', 10));
  assert.throws(() => ledger.upgrade(pair(0, 10)), /outside/);
  ledger.launch({ ...launch('one', 11, false), eventId: 'failed-founding-sale' });
  assert.equal(ledger.latestIndex, 0);
  assert.deepEqual(ledger.activeCards(11), []);
  ledger.open({ id: 'two', priceLamports });
  assert.throws(() => ledger.launch(launch('two', 12)), /pending/);
  ledger.launch(launch('one', 20));
  assert.equal(ledger.activeCards(20).length, 2);
  assert.equal(ledger.launch(launch('one', 20)).launchIndex, 1);
  assert.throws(() => ledger.launch({ ...launch('one', 20), eventId: 'second-launch' }), /Invalid/);
  assert.throws(() => ledger.launch(launch('one', 20, false)), /Conflicting/);
  assert.equal(ledger.launch(launch('two', 21, false)).cancelled, true);
  assert.equal(ledger.latestIndex, 1);
  assert.throws(() => ledger.mint(mint('C', 90_000, 0, 'Ada', 'two')), /unavailable/);
  assert.throws(() => ledger.launch({ ...launch('two', 22), eventId: 'retry' }), /Invalid/);
  assert.equal(ledger.activeCards(500_000).length, 2);
  nextLaunch(ledger, 'three', 600_000);
  assert.equal(ledger.activeCards(600_000).length, 0);
});

test('default and custom mint delays leave only existing eligible Cards active, never reserve pre-mint rewards', () => {
  const ledger = founding();
  ledger.launch(launch('one', 1));
  ledger.mint(mint('A', 11, 999));
  const { opensAt } = nextLaunch(ledger, 'two', 100);
  assert.equal(opensAt, 100 + DEFAULT_MINT_DELAY);
  assert.equal(DEFAULT_MINT_DELAY, 43_200);
  assert.throws(() => ledger.mint(mint('B', opensAt - 1, 0, 'Ada', 'two')), /unavailable/);
  assert.deepEqual(ledger.activeCards(opensAt - 1).map(c => c.level), [10]);
  const card = ledger.mint(mint('B', opensAt, 0, 'Ada', 'two'));
  assert.equal(cardWeight(card, 2, opensAt - 1), 0);
  assert.equal(cardWeight(card, 2, opensAt), 1);
  assert.deepEqual(ledger.activeCards(opensAt).map(c => c.level), [10, 1]);
  assert.throws(() => ledger.activeCards(opensAt - 1), /historical/);
  ledger.open({ id: 'three', priceLamports, delaySeconds: 8 });
  assert.equal(ledger.launch(launch('three', opensAt)).opensAt, opensAt + 8);
  for (let i = 4; i <= 11; i++) nextLaunch(ledger, 'drop-' + i, opensAt + i);
  const late = ledger.mint(mint('late', 5_000_000, 0, 'Ada', 'three'));
  assert.equal(late.launchIndex, 3);
  assert.equal(cardStatus(late, 11, 5_000_000), 'Reward Period Complete');
  assert.equal(ledger.activeCards(5_000_000).length, 0);
});

test('lifetime primary limit follows signing minter, independent of payer/owner, secondary transfers and other drops', () => {
  const ledger = founding();
  for (let i = 0; i < MINT_LIMIT; i++) ledger.mint(mint('A' + i, 10));
  ledger.mint({ ...mint('B', 11), minter: 'Bea' });
  assert.equal(ledger.mintCount('one', 'Ada'), 10);
  assert.equal(ledger.mintCount('one', 'Bea'), 1);
  ledger.transfer({ eventId: 'transfer', assetId: 'A0', from: 'Ada', to: 'Bea', version: 1, at: 12 });
  assert.throws(() => ledger.mint({ ...mint('C', 13, 0, 'Bea'), minter: 'Ada' }), /limit/);
  assert.equal(ledger.getCard('A0').owner, 'Bea');
  assert.equal(ledger.getCard('A0').minter, 'Ada');
  assert.equal(ledger.mintCount('one', 'Ada'), 10);
  ledger.launch(launch('one', 20));
  nextLaunch(ledger, 'two', 21);
  ledger.mint(mint('C', 50_000, 0, 'Ada', 'two'));
  assert.equal(ledger.mintCount('two', 'Ada'), 1);
});

test('all initial tickets draw without replacement, including the very last Card', () => {
  const ledger = founding();
  const counts = Array(10).fill(0);
  for (let i = 0; i < SUPPLY; i++) {
    const owner = 'wallet' + Math.floor(i / 10);
    const card = ledger.mint(mint(String(i), 10, SUPPLY - i - 1, owner));
    counts[card.level - 1]++;
  }
  assert.deepEqual(counts, [489, 256, 128, 64, 32, 16, 8, 4, 2, 1]);
  assert.deepEqual(counts, LEVEL_QUOTAS);
  assert.equal(ledger.collection('one').minted, 1000);
  assert.deepEqual(ledger.collection('one').remaining, Array(10).fill(0));
  assert.throws(() => ledger.mint(mint('extra', 11)), /sold out/);
});

test('mint validates fixed payment, immutable traits, uniqueness, replay and draw bounds before mutation', () => {
  const ledger = founding();
  const input = mint('A', 10);
  assert.throws(() => ledger.open({ id: 'one', priceLamports: priceLamports * 2n }));
  assert.throws(() => ledger.open({ id: 'bad', priceLamports: 0n }));
  assert.throws(() => ledger.open({ id: 'bad', priceLamports, opensAt: 100 }));
  assert.throws(() => ledger.mint({ ...input, paidLamports: priceLamports - 1n }), /price/);
  assert.throws(() => ledger.mint(mint('A', 10, 1000)), /ticket/);
  assert.equal(ledger.collection('one').minted, 0);
  const card = ledger.mint(input);
  assert.equal(ledger.mint(input), card);
  input.draw.attributes.model = 'Forged';
  assert.deepEqual(card.attributes, attributes);
  assert.throws(() => { card.attributes.model = 'Tampered'; });
  assert.throws(() => { ledger.collection('one').remaining[0] = 0; });
  assert.throws(() => ledger.mint(input), /replay/);
  assert.throws(() => ledger.mint({ ...input, eventId: 'fresh' }), /Duplicate/);
  assert.throws(() => ledger.mint({ ...mint('B', 11), draw: input.draw }), /Reused/);
  assert.equal(ledger.collection('one').minted, 1);
});

test('inactive material can reactivate, preserving launch index, identity and primary artwork', () => {
  const ledger = founding();
  ledger.mint(mint('A', 10));
  ledger.mint(mint('B', 10));
  ledger.launch(launch('one', 11));
  nextLaunch(ledger, 'two', 20);
  assert.deepEqual(ledger.activeCards(20), []);
  const before = ledger.collection('one');
  const command = pair(999);
  command.paidUsd = 2n;
  command.rerollArtwork = true;
  command.draw.attributes = { model: 'New', backdrop: 'Sky', symbol: 'Sun' };
  const result = ledger.upgrade(command);
  assert.equal(ledger.upgrade(command), result);
  assert.deepEqual(ledger.collection('one'), before);
  assert.equal(result.primary.level, 2);
  assert.equal(result.secondary.level, 10);
  assert.deepEqual(result.primary.attributes, attributes);
  assert.deepEqual(result.secondary.attributes, command.draw.attributes);
  assert.deepEqual(ledger.activeCards(40).map(c => [c.assetId, c.launchIndex]), [['A', 1], ['B', 1]]);
  nextLaunch(ledger, 'three', 41);
  assert.deepEqual(ledger.activeCards(41).map(c => c.assetId), ['B']);
});

test('secondary rerolls independently to a lower, equal or higher Level without resetting age', () => {
  for (const [ticket, expected] of [[0, 1], [489, 2], [999, 10]]) {
    const ledger = founding();
    ledger.launch(launch('one', 10));
    ledger.mint(mint('A', 11, 489));
    ledger.mint(mint('B', 12, 489));
    nextLaunch(ledger, 'two', 20);
    const result = ledger.upgrade({ ...pair(ticket), paidUsd: 2n });
    assert.equal(result.primary.level, 3);
    assert.equal(result.secondary.level, expected);
    assert.deepEqual(result.secondary.attributes, attributes);
    assert.equal(cardWeight(result.secondary, 2, 40), expected === 1 ? 0 : expected);
  }
  for (let level = 1; level <= 9; level++) {
    assert.equal(upgradeFeeUsd(level), BigInt(level));
    assert.equal(upgradeFeeUsd(level, true), BigInt(level * 2));
  }
  assert.throws(() => upgradeFeeUsd(10));
});

test('wrong owner, same-card, mismatched Level, cross-collection, stale or reused operations fail atomically', () => {
  const ledger = founding();
  ledger.launch(launch('one', 10));
  ledger.mint(mint('A', 11));
  ledger.mint(mint('B', 11));
  ledger.mint(mint('C', 11, 999 - 2));
  ledger.open({ id: 'two', priceLamports, delaySeconds: 0 });
  ledger.launch(launch('two', 30));
  ledger.mint(mint('D', 30, 0, 'Ada', 'two'));
  const before = ledger.getCard('A');
  for (const patch of [
    { owner: 'Bea' }, { secondary: 'A' }, { secondary: 'C' }, { secondary: 'D' }, { paidUsd: 2n },
    { primaryVersion: 0 }, { secondaryVersion: 2 }, { at: 29 }, { rerollArtwork: true, paidUsd: 2n },
    { draw: { ...pair().draw, attributes } }, { draw: { ticket: 0, proofId: digest('mint-B') } },
  ]) assert.throws(() => ledger.upgrade({ ...pair(), ...patch }));
  assert.deepEqual(ledger.getCard('A'), before);
  ledger.transfer({ eventId: 'out', assetId: 'B', from: 'Ada', to: 'Bea', version: 1, at: 35 });
  assert.throws(() => ledger.upgrade(pair()), /Owner/);
  ledger.transfer({ eventId: 'back', assetId: 'B', from: 'Bea', to: 'Ada', version: 2, at: 36 });
  assert.throws(() => ledger.upgrade(pair()), /version/);
  ledger.upgrade({ ...pair(489), secondaryVersion: 3 });
  assert.throws(() => ledger.upgrade({ ...pair(), eventId: 'race' }), /version/);
  assert.throws(() => ledger.upgrade({ ...pair(), eventId: 'reused', primaryVersion: 2,
    secondaryVersion: 4, paidUsd: 2n }), /Reused/);
});

test('age nine still permits paired upgrades, age ten closes them but leaves late mint open', () => {
  const ledger = founding();
  ledger.launch(launch('one', 10));
  for (let i = 2; i <= 10; i++) nextLaunch(ledger, 'month-' + i, 10 + i);
  ledger.mint(mint('A', 20));
  ledger.mint(mint('B', 20));
  ledger.upgrade(pair(999));
  assert.deepEqual(ledger.activeCards(40).map(c => c.level), [10]);
  nextLaunch(ledger, 'month-11', 41);
  ledger.mint(mint('C', 100));
  ledger.mint(mint('D', 100));
  assert.throws(() => ledger.upgrade({ ...pair(0, 100), primary: 'C', secondary: 'D', eventId: 'late' }), /window/);
  assert.deepEqual(ledger.activeCards(100), []);
});

test('ten fully minted, unpaired cohorts match the analytical count and weight', async () => {
  const { simulateOccupancy } = await import('./occupancy.mjs');
  const baseline = simulateOccupancy({ mints: 1000, wallets: 100, participatePct: 0 });
  const sum = power => LEVEL_QUOTAS.reduce((n, quota, i) => n + quota * (i + 1) ** power, 0);
  assert.equal(baseline.active, sum(1));
  assert.equal(baseline.totalWeight, sum(2));
  assert.equal(baseline.activeOwners, 100);
  const paired = simulateOccupancy({ mints: 1000, wallets: 100, participatePct: 100 });
  assert.equal(paired.pairs, baseline.eligiblePairs);
  assert.equal(paired.pairs, 3825);
  assert.equal(paired.active, 2497);
  assert.equal(paired.feesUsd, '6316');
  assert.throws(() => simulateOccupancy({ mints: 1000, wallets: 99, participatePct: 1 }));
});
