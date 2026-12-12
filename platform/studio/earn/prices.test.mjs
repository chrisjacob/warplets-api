import test from 'node:test';
import assert from 'node:assert/strict';
import { openingTerms } from '../presale.mjs';
import { address, start } from './fixtures.mjs';
import { decodeJupiterPrice, decodePythSolUsd } from './prices.mjs';

const policy = { feedId: 901, at: start, maxAgeSeconds: 30, maxConfidenceBps: 50, minPublishers: 5 };
const now = BigInt(start) * 1_000_000n;
function fixture(fields = {}) {
  return { type: 'streamUpdated', parsed: { timestampUs: String(now), priceFeeds: [{
    priceFeedId: 901, price: '10000000000', confidence: 50_000_000, publisherCount: 5, exponent: -8,
    marketSession: 'regular', updateMarketSession: 'regular', feedUpdateTimestamp: Number(now), ...fields,
  }] } };
}

test('Pyth Pro spot reference uses the feed clock, signed magnitude bounds and explicit micros rounding', () => {
  const value = decodePythSolUsd(fixture(), policy);
  assert.equal(value.usdMicrosPerSol, 100_000_000n);
  assert.equal(value.observedAt, start);
  assert.equal(value.rounded, false);
  assert.equal(value.signatureVerified, false);
  assert.equal(openingTerms(value.usdMicrosPerSol, value.observedAt).minRaise, 40_000_000_000n);
  const fine = decodePythSolUsd(fixture({ price: '10000000050',
    feedUpdateTimestamp: String(now - 30_000_000n) }), policy);
  assert.equal(fine.observedAt, start - 30);
  assert.equal(fine.rounded, true);
  assert.equal(fine.usdMicrosPerSol, 100_000_001n);
  assert.equal(decodePythSolUsd(fixture({ exponent: 0, price: '100', confidence: 0 }),
    policy).usdMicrosPerSol, value.usdMicrosPerSol);
});

test('Pyth decoder defers stale, conflicting, unsigned-quality and non-representable input', () => {
  for (const patch of [
    { feedUpdateTimestamp: String(now - 30_000_001n) }, { feedUpdateTimestamp: String(now + 1n) },
    { priceFeedId: 902 }, { publisherCount: 4 }, { confidence: 50_000_001 }, { marketSession: 'closed' },
    { updateMarketSession: 'closed' }, { exponent: 100 }, { price: '-1' }, { price: '0', confidence: 0 },
    { price: '9223372036854775808' }, { confidence: null }, { price: Number.MAX_SAFE_INTEGER + 1 },
  ]) assert.throws(() => decodePythSolUsd(fixture(patch), policy));
  const duplicate = fixture();
  duplicate.parsed.priceFeeds.push(duplicate.parsed.priceFeeds[0]);
  assert.throws(() => decodePythSolUsd(duplicate, policy), /ambiguous/);
  assert.throws(() => decodePythSolUsd(fixture(), { feedId: 901 }), /fields/);
});

test('Jupiter parser preserves exact decimals and scientific notation, never substitutes an omitted mint', () => {
  const mint = address(1);
  const response = (number, decimals = 9) =>
    '{"' + mint + '":{"usdPrice":' + number + ',"decimals":' + decimals + ',"blockId":400}}';
  for (const [input, expected] of [['0.099999999999999999', '0.099999999999999999'],
    ['1.2345e-7', '0.00000012345'], ['1e-18', '0.000000000000000001'], ['0.150e2', '15'], ['1e+1', '10']]) {
    assert.deepEqual(decodeJupiterPrice(response(input), mint), { usd: expected, blockId: 400, source: 'jupiter-v3' });
  }
  assert.throws(() => decodeJupiterPrice(response('1'), address(2)), /without cache/);
  assert.throws(() => decodeJupiterPrice(response('1', 6), mint), /precision/);
  for (const bad of ['0', 'null', '"0.1"', '-1', '1e-19', '1e+888']) {
    assert.throws(() => decodeJupiterPrice(response(bad), mint));
  }
});
