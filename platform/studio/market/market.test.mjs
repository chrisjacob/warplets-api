import assert from 'node:assert/strict';
import test from 'node:test';
import { encode58 } from '../../server/base58.mjs';
import { marketView } from './market.mjs';
import { marketExample } from './example.mjs';

const key = n => encode58(new Uint8Array(32).fill(n));
const collection = key(1), asset = key(2), owner = key(3), other = key(4);
const observedAt = 1_835_708_400;
const slug = 'synthetic_fixture';
const routes = {
  opensea: 'https://opensea.io/collection/',
  magiceden: 'https://magiceden.io/marketplace/',
  tensor: 'https://tensor.trade/trade/',
};

function fixture(venues = ['tensor']) {
  const shared = { chain: 'solana', slot: 101, collection };
  const links = venues.map(venue => ({
    venue, collection, reviewedAt: observedAt - 1, expiresAt: observedAt + 7200,
    slug, href: routes[venue] + slug, evidence: 'review-only',
  }));
  const review = { ...shared, mode: 'reviewed', evidence: 'fixture-only', issued: [{ asset, level: 3 }], links };
  const assets = [{
    id: asset, interface: 'MplCoreAsset', burnt: false, compression: { compressed: false },
    ownership: { owner, ownership_model: 'single', frozen: false },
    grouping: [{ group_key: 'collection', group_value: collection }],
  }];
  const orders = [{ venue: venues[0], orderId: 'one', public: true, active: true, currency: 'SOL', lamports: '1000000001',
    seller: owner, asset, expiresAt: observedAt + 3600 }];
  const listings = { complete: true, observedAt, slot: shared.slot, venues, orders };
  const observation = { ...shared, observedAt, complete: true, assets, listings };
  return { review, observation, now: observedAt + 60, asset };
}

test('synthetic display states keep private fixture data and venue URLs out of the browser response', () => {
  const fresh = marketExample('fresh');
  assert.deepEqual([fresh.status, fresh.observedAt, fresh.minted, fresh.listed, fresh.floorSol],
    ['fresh', observedAt, 8, 2, '0.02']);
  assert.equal(fresh.asset.askSol, '0.035');
  assert.equal(fresh.asset.level, 4);
  for (const state of ['fresh', 'stale', 'unavailable']) {
    const result = marketExample(state);
    assert.equal(result.status, state);
    assert.equal(result.executable, false);
    assert.deepEqual(result.links, []);
    assert.doesNotMatch(JSON.stringify(result), /https?:|[a-z0-9]{32}|private/i);
  }
  const input = fixture();
  input.review.mode = 'fixture';
  assert.deepEqual(marketView(input).links, []);
  assert.equal(marketView(input).listed, null);
});

test('a complete inventory at the reviewed slot accepts Core variants and ignores untrusted metadata', () => {
  const input = fixture(Object.keys(routes));
  const row = input.observation.assets[0];
  row.content = { metadata: { Level: 10, name: 'untrusted' }, links: { external_url: 'https://example.invalid/' } };
  row.url = 'https://example.invalid';
  input.observation.listings.orders[0].href = row.url;
  const view = marketView(input);
  assert.equal(view.asset.level, 3);
  assert.equal(view.asset.askSol, '1.000000001');
  assert.equal(view.asset.ownerLabel, owner.slice(0, 5) + '…' + owner.slice(-5));
  assert.deepEqual(view.links.map(link => link.label), ['OpenSea', 'Magic Eden', 'Tensor']);
  assert.deepEqual(view.links.map(link => link.href), input.review.links.map(link => link.href));
  assert.equal(JSON.stringify(view).includes(owner), false);
  assert.doesNotMatch(JSON.stringify(view), /untrusted|invalid|evidence|review-only|fixture-only/);
  row.interface = 'MplCore';
  assert.deepEqual(marketView(input), view);
});

test('no link for an unreviewed, expired, ambiguous or mismatched destination', () => {
  const base = routes.tensor;
  const clean = fixture();
  const original = clean.review.links[0];
  for (const patch of [
    { href: 'http://tensor.trade/trade/' + slug }, { href: base + 'other' }, { venue: 'other' },
    { href: 'https://tensor.trade.evil.invalid/trade/' + slug }, { href: base + slug + '?ref=1' },
    { href: base + slug + '#more' }, { href: base + slug + '/' }, { href: 'https://tensor.trade:443/trade/' + slug },
    { href: 'https://tensor.trade@evil.invalid/trade/' + slug }, { slug: '../escape', href: base + '../escape' },
    { slug: '%2f', href: base + '%2f' }, { slug: 'example\n', href: base + 'example\n' },
    { evidence: '' }, { collection: other }, { reviewedAt: clean.now + 1 }, { expiresAt: clean.now },
    { expiresAt: clean.now * 1000 },
  ]) {
    const input = fixture();
    input.review.links[0] = { ...original, ...patch };
    assert.deepEqual(marketView(input).links, []);
    assert.equal(marketView(input).listed, null);
  }
  clean.review.links.push(original);
  assert.deepEqual(marketView(clean).links, []);
  clean.review.links = [];
  assert.deepEqual(marketView(clean).links, []);
});

test('stale observations suppress links and quotes, invalid evidence suppresses even historical data', () => {
  const input = fixture();
  assert.equal(marketView({ ...input, now: observedAt + 599 }).status, 'fresh');
  const stale = marketView({ ...input, now: observedAt + 600 });
  assert.equal(stale.status, 'stale');
  assert.equal(stale.observedAt, observedAt);
  assert.equal(stale.minted, 1);
  assert.equal(stale.asset.level, 3);
  assert.deepEqual([stale.links, stale.listed, stale.floorSol, stale.asset.askSol], [[], null, null, null]);
  const unavailable = marketExample('unavailable');
  for (const patch of [
    { complete: false }, { chain: 'base' }, { slot: 100 }, { collection: other },
    { assets: [] }, { assets: [...input.observation.assets, ...input.observation.assets] },
    { observedAt: input.now + 1 }, { observedAt: input.now * 1000 },
  ]) assert.deepEqual(marketView({ ...input, observation: { ...input.observation, ...patch } }), unavailable);
  assert.deepEqual(marketView({ ...input, asset: other }), unavailable);
  assert.deepEqual(marketView(null), unavailable);
  input.review.issued[0].level = 11;
  assert.deepEqual(marketView(input), unavailable);
});

test('missing, duplicate or ineligible Core identity cannot enter the collection', () => {
  const group = { group_key: 'collection', group_value: collection };
  for (const patch of [
    { interface: 'MplCoreCollection' }, { burnt: true }, { compression: { compressed: true } },
    { grouping: [{ ...group, group_value: other }] }, { grouping: [] }, { grouping: [group, group] },
    { ownership: { owner: 'invalid', ownership_model: 'single', frozen: false } },
    { ownership: { owner, ownership_model: 'token', frozen: false } }, { id: other },
  ]) {
    const input = fixture();
    Object.assign(input.observation.assets[0], patch);
    assert.equal(marketView(input).status, 'unavailable');
  }
  const input = fixture();
  input.observation.assets.push(input.observation.assets[0]);
  input.review.issued.push(input.review.issued[0]);
  assert.equal(marketView(input).status, 'unavailable');
});

test('only eligible, unexpired owner listings count once per asset across reviewed venues', () => {
  const input = fixture(['tensor', 'opensea']);
  const order = input.observation.listings.orders[0];
  const second = { ...order, venue: 'opensea', lamports: '1' };
  input.observation.listings.orders.push(second);
  const view = marketView(input);
  assert.equal(view.listed, 1);
  assert.equal(view.floorSol, '0.000000001');
  assert.equal(view.floorSol, view.asset.askSol);
  second.seller = other;
  assert.equal(marketView(input).floorSol, '1.000000001');
  order.expiresAt = input.now;
  assert.equal(marketView(input).listed, 0);
  second.seller = owner;
  second.public = false;
  assert.equal(marketView(input).listed, 0);
  second.public = true;
  second.active = false;
  assert.equal(marketView(input).listed, 0);
  second.active = true;
  input.observation.assets[0].ownership.frozen = true;
  assert.equal(marketView(input).listed, 0);
  input.observation.assets[0].ownership.frozen = false;
  second.lamports = '18446744073709551615';
  assert.equal(marketView(input).floorSol, '18446744073.709551615');
});

test('unknown coverage or malformed orders suppress prices and counts without losing valid Card data', () => {
  const input = fixture();
  const { listings } = input.observation;
  const [order] = listings.orders;
  const bad = [
    { venues: [] }, { venues: ['magiceden'] }, { complete: false }, { orders: [order, order] },
    { observedAt: observedAt - 1 }, { slot: input.review.slot - 1 }, { orders: [{ ...order, public: null }] },
    ...['1.2', '01', '-1', '0', '1e9', '18446744073709551616', 100].map(lamports => ({ orders: [{ ...order, lamports }] })),
    ...[{ asset: other }, { venue: 'unknown' }, { currency: 'USDC' }, { expiresAt: null }]
      .map(fields => ({ orders: [{ ...order, ...fields }] })),
  ];
  for (const patch of bad) {
    input.observation.listings = { ...listings, ...patch };
    const view = marketView(input);
    assert.equal(view.status, 'fresh');
    assert.equal(view.asset.level, 3);
    assert.deepEqual([view.listed, view.floorSol, view.asset.askSol], [null, null, null]);
  }
  input.observation.listings = { ...listings, orders: [] };
  assert.equal(marketView(input).listed, 0);
  delete input.observation.listings;
  assert.equal(marketView(input).listed, null);
});
