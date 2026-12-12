// Public addresses and verified local observations only. Never receive keys.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest } from '../access/validation.mjs';
import { allocations } from './allocations.mjs';
import { close, example, saleId } from './scenario.mjs';
import { buildPlan } from './tree.mjs';

const { wallets, claims, depth } = JSON.parse(readFileSync(0, 'utf8'));
assert.ok(depth === 6 || depth === 14);
const sale = example(wallets);
const allocation = allocations(sale, wallets);
const { total } = allocation;
const plan = buildPlan(allocation, close, depth);

if (!claims) {
  process.stdout.write(JSON.stringify(plan));
} else {
  let paid = 0n;
  const signatures = new Set();
  for (const { signature, at, wallet, amount, claimed, distributionPaid, balance } of claims) {
    assert.ok(!signatures.has(signature));
    signatures.add(signature);
    const eventId = digest(['vesting-local-v1', saleId, plan.root, signature]);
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
