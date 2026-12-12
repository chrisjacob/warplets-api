import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { decodeRecordedLeafPayload } from '../../claims/recorded-codecs.mjs';
import { encode58 } from '../../server/base58.mjs';
import { DAY, SOL, TOKEN, RESERVES, vested } from '../economics.mjs';
import { allocations } from './allocations.mjs';
import { close, example, launch, saleId } from './scenario.mjs';

const address = () => encode58(generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32));
const wallets = Array.from({ length: 41 }, address);

test('wallet payloads require actual activation and exactly the complete capped allocation', () => {
  const pending = example(wallets, false);
  assert.equal(pending.demand().status, 'awaiting-pool');
  assert.equal(pending.balance(wallets[0], launch).claimable, 0n);
  assert.throws(() => allocations(pending, wallets), /activation/);
  const failed = example(wallets.slice(1), false);
  assert.equal(failed.demand().status, 'refunding');
  assert.throws(() => allocations(failed, wallets.slice(1)), /activation/);
  const sale = example(wallets);
  assert.equal(sale.demand().accepted, 40n * SOL);
  assert.equal(sale.balance(wallets[0], launch).refundable, SOL);
  const plan = allocations(sale, wallets);
  assert.deepEqual(plan, allocations(sale, [...wallets].reverse()));
  assert.equal(plan.total, RESERVES.presale);
  for (const { wallet, tokens, payload } of plan.rows) {
    assert.equal(tokens, (wallet === wallets[0] ? 10_000_000n : 9_750_000n) * TOKEN);
    const leaf = decodeRecordedLeafPayload(Buffer.from(payload, 'hex'));
    assert.equal(encode58(Buffer.from(leaf.claimantHex, 'hex')), wallet);
    assert.equal(leaf.amountUnits, String(tokens));
    assert.deepEqual(leaf.schedule, { kind: 'linear', startsAtSeconds: String(launch),
      endsAtSeconds: String(launch + 30 * DAY) });
  }
  assert.throws(() => allocations(sale, wallets.slice(1)), /Incomplete/);
  assert.throws(() => allocations(sale, [...wallets, wallets[0]]), /unique/);
  assert.throws(() => allocations(sale, [address(), ...wallets.slice(1)]), /allocation/);
});

test('cumulative integer unlock matches Sale through 30 days, with no extra tranches or deadline', () => {
  const sale = example(wallets);
  const wallet = wallets[0];
  const total = sale.balance(wallet, launch).tokens;
  assert.ok(vested(total, close, launch) > 0n); // The wrong start would prematurely unlock units.
  assert.equal(sale.balance(wallet, launch).claimable, 0n);
  let paid = 0n;
  for (const seconds of [1, 2, 60, DAY, 15 * DAY, 30 * DAY - 1, 30 * DAY, 365 * DAY]) {
    const at = launch + seconds;
    const expected = total * BigInt(Math.min(seconds, 2592000)) / 2592000n;
    const { released, claimable } = sale.balance(wallet, at);
    assert.equal(released, expected);
    assert.equal(claimable, expected - paid);
    const claim = { saleId, kind: 'claim', at, wallet, eventId: 'part' + seconds };
    assert.throws(() => sale.observe({ ...claim, amount: claimable + 1n }), /Insufficient/);
    if (claimable > 0n) {
      const amount = seconds < 30 * DAY ? claimable / 2n : claimable;
      paid += sale.observe({ ...claim, amount }).delta;
    }
  }
  assert.equal(paid, total);
  assert.equal(sale.balance(wallets[1], launch + 365 * DAY).claimable, 9_750_000n * TOKEN);
});
