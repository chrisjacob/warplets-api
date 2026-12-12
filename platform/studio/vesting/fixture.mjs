// Public addresses and verified local observations only. Never receive keys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { digest } from '../access/validation.mjs';
import { REWARDS_PROGRAM } from '../../claims/recorded-codecs.mjs';
import { allocations } from './allocations.mjs';
import { close, example, saleId } from './scenario.mjs';

const { keccak_256 } = createRequire(new URL('../cards/probes/package.json', import.meta.url))('@noble/hashes/sha3');
const hash = (...parts) => Buffer.from(keccak_256(Buffer.concat(parts)));
const { wallets, claims, depth } = JSON.parse(readFileSync(0, 'utf8'));
assert.ok(depth === 6 || depth === 14);
const sale = example(wallets);
const { rows, start, end, total } = allocations(sale, wallets);
const leaves = rows.map(({ wallet, tokens, payload }) => ({
  wallet, amount: String(tokens), payload, proof: [],
}));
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

if (!claims) {
  process.stdout.write(JSON.stringify({ program: REWARDS_PROGRAM, start, close, end, total: String(total), root, leaves }));
} else {
  let paid = 0n;
  const signatures = new Set();
  for (const { signature, at, wallet, amount, claimed, distributionPaid, balance } of claims) {
    assert.ok(!signatures.has(signature));
    signatures.add(signature);
    const eventId = digest(['vesting-local-v1', saleId, root, signature]);
    const event = { kind: 'claim', eventId, at, saleId, wallet, amount: BigInt(amount) };
    const receipt = sale.observe(event);
    assert.equal(sale.observe(event), receipt);
    paid += receipt.delta;
    assert.equal(sale.balance(wallet, at).claimed, BigInt(claimed));
    assert.equal(paid, BigInt(distributionPaid));
    assert.equal(total - paid, BigInt(balance));
  }
  assert.equal(paid, total);
  for (const wallet of wallets) assert.equal(sale.balance(wallet, claims.at(-1).at).claimable, 0n);
  console.log('Sale reconciled', claims.length, 'signed local claims for', wallets.length, 'wallets and', String(paid), 'units');
}
