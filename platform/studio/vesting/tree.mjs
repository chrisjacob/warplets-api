// Local proof construction only. Reuse the existing Card lab's pinned Keccak.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { REWARDS_PROGRAM } from '../../claims/recorded-codecs.mjs';
import { DAY, RESERVES, requireTime } from '../economics.mjs';
import { vestingPayload } from './allocations.mjs';

const { keccak_256 } = createRequire(new URL('../cards/probes/package.json', import.meta.url))('@noble/hashes/sha3');
const hash = (...parts) => Buffer.from(keccak_256(Buffer.concat(parts)));

export function buildPlan({ start, end, total, rows }, close, depth) {
  assert.ok(Number.isInteger(depth) && depth >= 6 && depth <= 14);
  assert.ok(rows.length >= 40 && rows.length <= 2 ** depth);
  assert.ok(requireTime(close) <= requireTime(start) && end === start + 30 * DAY);
  assert.equal(total, RESERVES.presale);
  assert.equal(rows.reduce((sum, row) => sum + row.tokens, 0n), total);
  const leaves = rows.map(({ wallet, tokens, payload }, i) => {
    assert.ok(!i || rows[i - 1].wallet < wallet, 'Use the sorted, unique allocation snapshot');
    assert.equal(payload, vestingPayload(wallet, tokens, start, end), 'Mismatched vesting leaf bytes');
    return { wallet, amount: String(tokens), payload, proof: [] };
  });
  let layer = leaves.map(leaf => hash(Buffer.of(0), hash(Buffer.from(leaf.payload, 'hex'))));
  const empty = hash(Buffer.from('10x.vesting.fixture.empty'));
  while (layer.length < 2 ** depth) layer.push(empty);
  for (let level = 0; layer.length > 1; level++) {
    for (const [i, leaf] of leaves.entries()) leaf.proof.push(layer[(i >> level) ^ 1].toString('hex'));
    const next = [];
    for (let i = 0; i < layer.length; i += 2) next.push(hash(...[layer[i], layer[i + 1]].sort(Buffer.compare)));
    layer = next;
  }
  const root = layer[0].toString('hex');
  return { program: REWARDS_PROGRAM, start, close, end, total: String(total), root, leaves, depth };
}

// Verify every path before funding in the shared VM. The Python caller checks
// each binary payload against its public beneficiary, amount and times.
if (import.meta.main) {
  const plan = JSON.parse(readFileSync(0, 'utf8'));
  const rows = plan.leaves.map(({ wallet, amount, payload }) => ({ wallet, tokens: BigInt(amount), payload }));
  const rebuilt = buildPlan({ ...plan, rows, total: BigInt(plan.total) }, plan.close, plan.depth);
  assert.deepEqual(rebuilt, plan);
}
