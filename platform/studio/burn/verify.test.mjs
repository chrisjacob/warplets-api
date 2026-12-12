import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { DAY, RESERVES, SUPPLY, budget } from '../economics.mjs';
import { BurnJournal, verifyBurn } from './verify.mjs';

const samples = JSON.parse(readFileSync(new URL('./synthetic.json', import.meta.url), 'utf8'));
function sample(index = 0) {
  const { plan, record } = structuredClone(samples[index]);
  plan.amount = BigInt(plan.amount);
  return { plan, record };
}
function edit(value, change) {
  const bytes = Buffer.from(value, 'base64');
  change(bytes);
  return bytes.toString('base64');
}

test('signed synthetic receipts reconcile exact unused Cards, Stake and Earn budgets', () => {
  const journal = new BurnJournal();
  const launch = Date.UTC(2027, 0, 4) / 1000;
  let supply = SUPPLY;
  for (const [index, duration] of [DAY / 2, DAY, DAY * 7].entries()) {
    const { plan, record } = sample(index);
    const { category, mint } = plan;
    const amount = budget(category, launch, launch, launch + duration);
    assert.equal(plan.amount, amount);
    const result = journal.record(plan, record);
    assert.equal(result.simulated, true);
    assert.equal(result.instructionIndex, 0);
    assert.equal(result.balanceBefore, RESERVES[category]);
    assert.equal(result.balanceAfter, RESERVES[category] - amount);
    assert.equal(result.supplyBefore, supply);
    supply -= amount;
    assert.equal(result.supplyAfter, supply);
    assert.equal(journal.record(structuredClone(plan), structuredClone(record)), result);
    assert.equal(journal.total(category, mint), amount);
    assert.ok(Object.isFrozen(result));
  }
  assert.equal(supply, 998_519_736_842_105_264n);
});

test('duplicate signatures, conflicting IDs and reversed history never advance totals', () => {
  const journal = new BurnJournal();
  const { plan, record } = sample(1), first = sample(0), last = sample(2);
  journal.record(plan, record);
  assert.throws(() => journal.record({ ...plan, id: 'renamed', category: 'earn' }, record), /already credited/);
  assert.throws(() => journal.record({ ...last.plan, id: plan.id }, last.record), /Conflicting/);
  assert.throws(() => journal.record(plan, { ...record, slot: record.slot + 1 }), /Conflicting/);
  assert.throws(() => journal.record(first.plan, first.record), /history/);
  first.record.slot = record.slot + 2;
  assert.throws(() => journal.record(first.plan, first.record), /history/);
  assert.equal(journal.total('earn', plan.mint), 0n);
  assert.equal(journal.total('cards', plan.mint), 0n);
  assert.equal(journal.total('stake', plan.mint), plan.amount);
  assert.equal(journal.record(last.plan, last.record).amount, last.plan.amount);
});

test('reject missing finality, stale slots, other networks and failed or mismatched obligations', () => {
  const { plan, record } = sample(0);
  for (const patch of [
    { err: 'insufficient funds' }, { err: false }, { simulatedFinality: 'confirmed' },
    { network: 'devnet' }, { slot: 0 }, { slot: plan.minSlot - 1 }, { extra: true },
  ]) assert.throws(() => verifyBurn(plan, { ...record, ...patch }));
  for (const patch of [
    { amount: 0n }, { amount: -1n }, { amount: Number(plan.amount) }, { amount: plan.amount + 1n },
    { amount: RESERVES.cards + 1n }, { category: 'presale' }, { decimals: 8 }, { decimals: 11 },
    { mint: plan.source }, { authority: plan.mint }, { source: plan.authority }, { id: '' },
  ]) assert.throws(() => verifyBurn({ ...plan, ...patch }, record));
});

test('a signature alone, unchecked Burn, different program, changed account order or an extra instruction cannot pass', () => {
  const { plan, record } = sample();
  for (const offset of [0, 1, 64, 65, 66, 67, 68, 69, 101, 133, 165, 197, 229, 230, 231, 232, 233, 234, 235, 236, 237, 245]) {
    const transaction = edit(record.transaction, bytes => { bytes[offset] ^= 1; });
    assert.throws(() => verifyBurn(plan, { ...record, transaction }), 'Byte ' + offset);
  }
  const unchecked = edit(record.transaction, bytes => { bytes[236] = 8; });
  assert.throws(() => verifyBurn(plan, { ...record, transaction: unchecked }), /BurnChecked/);
  const wrongHash = edit(record.transaction, bytes => { bytes[197] ^= 1; });
  assert.throws(() => verifyBurn(plan, { ...record, transaction: wrongHash }), /signature/);
  for (const transaction of [record.transaction + 'AAAA', record.transaction.slice(4), null]) {
    assert.throws(() => verifyBurn(plan, { ...record, transaction }));
  }
});

test('independent mint supply and reserve deltas, ownership and authority state are mandatory', () => {
  for (const when of ['before', 'after']) {
    for (const [account, offsets] of [['mint', [0, 36, 44, 45, 46]], ['source', [0, 32, 64, 72, 108, 109, 121, 129]]]) {
      for (const n of offsets) {
        const { plan, record } = sample();
        const cut = record[when][account];
        cut.data = edit(cut.data, b => { b[n] ^= 1; });
        assert.throws(() => verifyBurn(plan, record), when + ' ' + account + ' ' + n);
      }
      for (const key of ['address', 'program', 'data']) {
        const { plan, record } = sample();
        record[when][account][key] = plan.authority;
        assert.throws(() => verifyBurn(plan, record));
      }
    }
  }
  const { plan, record } = sample();
  record.after.mint.data = edit(record.after.mint.data, b => { b[4] ^= 1; });
  assert.throws(() => verifyBurn(plan, record), /Other account data changed/);
});
