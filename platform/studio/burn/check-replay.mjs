import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { budget, DAY, SUPPLY } from '../economics.mjs';
import { BurnJournal } from './verify.mjs';

const journal = new BurnJournal();
const rows = JSON.parse(readFileSync(0, 'utf8'));
const launch = Date.UTC(2027, 0, 4) / 1000;
let supply = SUPPLY;
assert.deepEqual(rows.map(r => r.plan.category), ['cards', 'stake', 'earn']);
for (const { plan, record } of rows) {
  const duration = { cards: DAY / 2, stake: DAY, earn: 7 * DAY }[plan.category];
  const amount = budget(plan.category, launch, launch, launch + duration);
  assert.equal(plan.amount, String(amount));
  assert.equal(plan.mint, rows[0].plan.mint);
  const receipt = journal.record({ ...plan, amount }, record);
  assert.equal(receipt.supplyBefore, supply);
  supply -= amount;
  assert.equal(receipt.supplyAfter, supply);
  assert.equal(journal.record({ ...plan, amount }, record), receipt);
  assert.equal(journal.total(plan.category, plan.mint), amount);
}
console.log('PASS signed local burn records, emission budgets and replay reconciliation');
