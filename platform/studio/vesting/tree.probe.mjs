import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { encode58 } from '../../server/base58.mjs';
import { allocations } from './allocations.mjs';
import { buildPlan } from './tree.mjs';
import { close, example } from './scenario.mjs';

test('a vesting tree commits to the exact beneficiary, amount and interval in every payload', () => {
  const wallets = Array.from({ length: 41 }, () =>
    encode58(generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32)));
  const snapshot = allocations(example(wallets), wallets);
  const build = data => buildPlan(data, close, 6);
  const plan = build(snapshot);
  assert.equal(plan.leaves.length, 41);
  for (const offset of [0, 32, 40, 41, 49]) {
    const copy = structuredClone(snapshot);
    const row = copy.rows.at(-1);
    const bytes = Buffer.from(row.payload, 'hex');
    bytes[offset] ^= 1;
    row.payload = bytes.toString('hex');
    assert.throws(() => build(copy), /Mismatched vesting leaf/);
  }
  const substituted = structuredClone(snapshot);
  substituted.rows[0].payload = substituted.rows[1].payload;
  assert.throws(() => build(substituted), /Mismatched vesting leaf/);
  assert.throws(() => build({ ...snapshot, start: plan.start + 1, end: plan.end + 1 }), /Mismatched vesting leaf/);
  assert.deepEqual(build(snapshot), plan);
});
