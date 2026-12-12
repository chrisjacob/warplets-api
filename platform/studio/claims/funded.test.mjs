import test from 'node:test';
import assert from 'node:assert/strict';
import { example, first, second } from './scenario.mjs';

function setup() {
  const assetId = 'card';
  const mint = 'token';
  const { book, position, balance, a, b, partial } = example({ assetId, mint, alice: 'A' });
  function fund(distribution, at, amount) {
    position.fund({ distribution, at, amount, mint, assetId });
  }
  fund('one', first, a);
  function payment(owner, signature, slot, distribution, amount, priorPaid = 0n, priorWallet = 0n) {
    const total = distribution === 'one' ? a : b;
    const snapshot = x => ({ claim: priorPaid + x, vault: total - priorPaid - x, wallet: priorWallet + x });
    return { signature, slot, order: 0, distribution, assetId, mint, owner, signer: owner,
      recipient: owner, version: owner === 'A' ? 1 : 2, amount, at: slot === 4 ? first : second,
      before: snapshot(0n), after: snapshot(amount) };
  }
  const alice = payment('A', 'part', 4, 'one', partial);
  function transfer(slot = 5, order = 0) {
    book.apply({ kind: 'transfer', assetId, at: first, slot, order,
      from: 'A', to: 'B', eventId: 'send', version: 1 });
  }
  return { book, position, balance, a, b, partial, payment, fund, alice, transfer };
}

test('fund only incremental earnings, transfer then claim newer and older distributions in either order', () => {
  for (const newestFirst of [true, false]) {
    const { position, book, balance, a, b, partial, alice, transfer, payment, fund } = setup();
    position.accept(alice);
    transfer();
    assert.throws(() => fund('one', second, b), /Duplicate/);
    for (const amount of [a + b, a + b - partial, b - 1n]) {
      assert.throws(() => fund('two', second, amount), /incremental/);
    }
    fund('two', second, b);
    const old = ['one', a - partial, partial];
    const recent = ['two', b, 0n];
    const [x, y] = newestFirst ? [recent, old] : [old, recent];
    position.accept(payment('B', 'next', 6, ...x));
    assert.equal(balance(second).claimable, y[1]);
    position.accept(payment('B', 'last', 7, ...y, x[1]));
    assert.equal(balance(second).claimable, 0n);
    assert.equal(book.stakeBalance('fixture', 'A', second).liquid, partial);
    assert.equal(book.stakeBalance('fixture', 'B', second).liquid, a + b - partial);
    assert.equal(book.audit('fixture', second).cards.paid, a + b);
  }
});

test('reject duplicate signatures and stale claim counters even with a fresh event ID', () => {
  const { position, alice, balance, partial, payment, a } = setup();
  position.accept(alice);
  assert.throws(() => position.accept(alice), /Duplicate/);
  assert.throws(() => position.accept({ ...alice, signature: 'new', slot: 5 }), /Inconsistent/);
  assert.throws(() => position.accept(payment('A', 'new', 5, 'one', a - partial + 1n, partial, partial)), /Overclaim/);
  assert.equal(balance(first).paid, partial);
  position.accept(payment('A', 'new', 5, 'one', a - partial, partial, partial));
  // Further accrual exists at the second cut. The first distribution is exhausted.
  assert.ok(balance(second).claimable > 0n);
  assert.throws(() => position.accept(payment('A', 'extra', 6, 'one', 1n, a, a)), /Overclaim/);
});

test('previous owner, stale version and misdirected claims fail after transfer', () => {
  const { position, book, balance, a, partial, payment, alice, transfer } = setup();
  position.accept(alice);
  transfer();
  const r = payment('B', 'next', 6, 'one', a - partial, partial);
  for (const patch of [{ signer: 'A' }, { version: 1 }, { owner: 'A' }, { recipient: 'A' },
    { owner: 'A', signer: 'A', recipient: 'A', version: 1 }]) {
    assert.throws(() => position.accept({ ...r, ...patch }), /current Card/);
  }
  assert.equal(balance(second).paid, partial);
  assert.equal(book.stakeBalance('fixture', 'B', second).liquid, 0n);
  position.accept(r);
});

test('wrong context, ordering, inexact amounts and inconsistent account deltas are atomic failures', () => {
  const { position, alice, balance, partial } = setup();
  for (const patch of [{ distribution: 'other' }, { mint: 'other' }, { assetId: 'other' }, { amount: 0n },
    { at: first - 1 }, { slot: 3 }, { amount: Number(partial) }, { unexpected: true }]) {
    assert.throws(() => position.accept({ ...alice, ...patch }));
  }
  for (const key of ['before', 'after']) {
    for (const field of ['wallet', 'claim', 'vault']) {
      const bad = structuredClone(alice);
      bad[key][field] += 1n;
      assert.throws(() => position.accept(bad), /Inconsistent/);
    }
  }
  assert.equal(balance(first).paid, 0n);
  assert.equal(position.accept(alice).executable, false);
  assert.equal(balance(first).paid, partial);
});

test('the same slot can contain a partial claim, transfer and new owner claim in that order', () => {
  for (const withFirst of [true, false]) {
    const { position, balance, a, partial, alice, transfer, payment } = setup();
    const paid = withFirst ? partial : 0n;
    if (withFirst) position.accept(alice);
    const order = Number(withFirst);
    transfer(4, order);
    const next = { ...payment('B', 'next', 4, 'one', a - paid, paid), order: order + 1 };
    const { order: missing, ...unordered } = next;
    assert.throws(() => position.accept(unordered));
    for (const patch of [{ order }, { order: -1 }, { order: 1.1 }, { at: first + 1 },
      { signer: 'A' }, { version: 1 }, { before: { ...next.before, wallet: 7n },
        after: { ...next.after, wallet: next.amount + 7n } }]) {
      assert.throws(() => position.accept({ ...next, ...patch }));
    }
    assert.equal(balance(first).paid, paid);
    position.accept(next);
    assert.equal(balance(first).paid, a);
    assert.throws(() => position.accept(next), /Duplicate/);
  }
});
