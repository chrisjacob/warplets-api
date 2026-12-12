import assert from 'node:assert/strict';
import test from 'node:test';
import { encode58 } from '../../server/base58.mjs';
import { rankHolders } from './holders.mjs';

const day = 86_400_000;
const at = 2_000 * day;
const wallet = encode58(Buffer.alloc(32, 2));
const other = encode58(Buffer.alloc(32, 3));
const event = (age, balance, stake = 0, unvested = 0) => ({
  atMs: at - age * day,
  walletUnits: String(balance),
  stakedUnits: String(stake),
  unvestedUnits: String(unvested),
});
const history = (events, data = {}) => ({
  wallet, meme: 'first', decimals: 0, registeredAtMs: at, throughMs: at, complete: true, events, ...data,
});
const rank = (...events) => rankHolders([history(events)], at)[0];

test('holder clock includes backfill and claimed stake, excludes unvested and resets immediately below 10K', () => {
  assert.equal(rank(event(10, 9_999, 0, 1_000_000)), undefined);
  assert.equal(rank(event(10, 4_000, 6_000)).days, 10);
  assert.equal(rank({ ...event(10, 10_000), atMs: at - 10 * day + 1 }), undefined);
  assert.equal(rank(event(90, 40_000), event(11, 9_999), event(10, 10_000)).days, 10);
  assert.equal(rank(event(90, 40_000), event(1, 9_999), event(1, 40_000)), undefined);
  assert.equal(rank(event(90, 40_000), event(1, 0, 40_000), event(1, 40_000)).days, 90);
  assert.equal(rank(event(1_120, 10_000_000)).scoreQuarters, 7_000);
  const scale = 10 ** 9;
  const balances = [{ ...event(10, 0), walletUnits: String(10_000 * scale) }];
  assert.equal(rankHolders([history(balances, { decimals: 9 })], at)[0].days, 10);
});

test('minimum qualifying balance over exactly ten days changes tiers without resetting the clock', () => {
  for (const [floor, boosterQuarters] of [
    [10_000, 4], [99_999, 4], [100_000, 5], [999_999, 5], [1_000_000, 6], [9_999_999, 6], [10_000_000, 7],
  ]) {
    const actual = rank(event(20, 10_000_000), event(4, floor), event(2, 10_000_000));
    assert.equal(actual.days, 20);
    assert.equal(actual.boosterQuarters, boosterQuarters);
    assert.equal(actual.scoreQuarters, 20 * boosterQuarters);
  }
  assert.equal(rank(event(30, 10_000), event(10, 10_000_000)).boosterQuarters, 7);
  assert.equal(rank(event(30, 10_000), { ...event(10, 10_000_000), atMs: at - 10 * day + 1 }).boosterQuarters, 4);
  assert.equal(rank(event(30, 10_000_000), event(10, 10_000), event(10, 10_000_000)).boosterQuarters, 4);
});

test('best historical meme wins, earlier qualification breaks ties, final order is independent of input', () => {
  const histories = [
    history([event(365, 10_000)]),
    history([event(250, 1_000_000)], { meme: 'second' }),
    history([event(375, 10_000)], { wallet: other }),
  ];
  const ranked = rankHolders(histories, at);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].wallet, other);
  assert.equal(ranked[1].meme, 'second');
  assert.equal(ranked[1].scoreQuarters, 1_500);
  assert.equal(ranked[1].qualifiedAtMs, at - 240 * day);
  const equal = [history([event(20, 10_000)]), history([event(20, 10_000)], { wallet: other })];
  assert.deepEqual(rankHolders(equal, at), rankHolders(equal.reverse(), at));
});

test('reject duplicate, non-final, stale, inconsistent, future and malformed holder evidence', () => {
  const events = [event(10, 10_000)];
  const h = history(events);
  for (const item of [
    [h, h], [{ ...h, complete: false }], [{ ...h, throughMs: at - 1 }], [{ ...h, registeredAtMs: at + 1 }],
    [history([event(-1, 10_000)])], [history([event(1, 20_000), event(3, 20_000)])],
    [h, history(events, { wallet: other, decimals: 1 })], [history([event(10, 1_000_000_001)])],
    [history([event(10, '0.1')])], [history([event(10, -1)])], [history([event(10, '010000')])],
    [history([], { wallet: 'junk' })], [h, history(events, { meme: 'second', registeredAtMs: 1 })],
  ]) assert.throws(() => rankHolders(item, at), TypeError);
});
