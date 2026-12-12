import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encode58 } from '../../../server/base58.mjs';
import { RESERVES, sum } from '../../economics.mjs';
import { RewardBook } from '../../rewards/book.mjs';
import { BatchLedger } from './ledger.mjs';
import { accountsFor, buildTree, claimFor, verifyProof } from './tree.mjs';

const digest = name => createHash('sha256').update(name).digest();
const key = name => encode58(digest(name));
const meme = 'fixture', mint = key('mint'), authority = key('authority');
const start = 1_800_000_000, first = start + 60, second = start + 181;
const priceLamports = 10_000_000n;
const attributes = { model: 'Test', backdrop: 'Night', symbol: 'Star' };

function example(size) {
  const book = new RewardBook();
  let slot = 0;
  const apply = (kind, at, fields) => book.apply({ kind, at, slot: ++slot, order: 0, eventId: 'event' + slot, ...fields });
  apply('open', start, { id: meme, priceLamports, founding: true, opensAt: start });
  apply('launch', start, { id: meme, successful: true });
  const assets = Array.from({ length: size }, (_, i) => key('asset' + i));
  for (const [i, assetId] of assets.entries()) {
    apply('mint', start, { id: meme, assetId, owner: key('owner' + Math.floor(i / 10)), paidLamports: priceLamports,
      draw: { proofId: digest(assetId).toString('hex'), ticket: 0, attributes } });
  }
  const batch = new BatchLedger(book, { meme, mint, authority, assets });
  function cut(at, seed) {
    const tree = batch.preview(at);
    const account = { at, slot: ++slot, order: 0, seed, mint, authority, ...accountsFor(mint, authority, seed),
      root: tree.root, total: tree.total, balance: tree.total, claimed: 0n };
    return { account, proofs: new Map(tree.leaves.map(leaf => [leaf.assetId, leaf])) };
  }
  function receipt({ account, proofs }, assetId, at, amount) {
    const { distribution, vault } = account;
    const proof = proofs.get(assetId);
    const { owner, version } = book.card(assetId);
    const { claim, distributionPaid } = batch.counters(distribution, assetId);
    const { liquid } = book.stakeBalance(meme, owner, at);
    const snapshot = x => ({ claim: claim + x, distributionPaid: distributionPaid + x,
      vault: account.total - distributionPaid - x, wallet: liquid + x });
    return { at, slot: ++slot, order: 0, signature: 'receipt' + slot, mint, distribution, vault,
      claimAccount: claimFor(distribution, proof.claimant), proof, owner, signer: owner, recipient: owner, version,
      amount, before: snapshot(0n), after: snapshot(amount) };
  }
  return { assets, book, batch, cut, receipt, apply };
}

test('three-Card vector uses Core signer PDAs, u64 LE, immediate schedule and sorted Keccak pairs', () => {
  const address = i => encode58(Buffer.alloc(32, i));
  const positions = [1, 2, 3].map(i => ({ assetId: address(i), amount: 100n * BigInt(i) }));
  const tree = buildTree(positions);
  assert.deepEqual(tree, buildTree([...positions].reverse()));
  assert.equal(tree.root, 'fa8d22f3c136ae5562f9d0fb47d12c1f185ea320825deb2760bfc8f4cd89650f');
  assert.equal(tree.total, 600n);
  const [leaf] = tree.leaves;
  assert.equal(leaf.claimant, 'P5WY7PATeyzwpMWWN4kBqKEnBw5wt95LCxKLm36xoWS');
  const { distribution, vault } = accountsFor(address(4), address(5), address(6));
  assert.equal(distribution, 'Bf5fhM8wdhRzrJZvZXYey2Dt474s3jApucjJhuA2S9sK');
  assert.equal(vault, '6WTUUgbYn9RvgJEG8LVKRUGd98gG2JHRt4UGoSATtUTz');
  assert.equal(claimFor(distribution, leaf.claimant), '8ecYNMGXLdtcLqnZmc68RhyxpnXVdeGLiFfoRtBF6ngy');
  for (const proof of tree.leaves) assert.equal(verifyProof(tree.root, proof), true);
  for (const change of [{ amount: 101n }, { assetId: address(2) }, { claimant: address(3) },
    { siblings: [] }, { siblings: ['ab'] }, { siblings: [...leaf.siblings].reverse() }]) {
    assert.throws(() => verifyProof(tree.root, { ...leaf, ...change }));
  }
  for (const bad of [[], [...positions, positions[0]], Array(1001).fill(positions[0]),
    [{ ...positions[0], amount: 0n }], [{ ...positions[0], amount: RESERVES.cards }, positions[1]]]) {
    assert.throws(() => buildTree(bad));
  }
});

test('registration validates the full roster, funding accounts, root and amount before changing history', () => {
  const { book, batch, assets, cut } = example(3);
  const { account } = cut(first, key('one'));
  const context = { mint, authority, meme };
  assert.throws(() => new BatchLedger(book, { ...context, assets: [assets[0], assets[0]] }), /Duplicate/);
  const incomplete = new BatchLedger(book, { ...context, assets: assets.slice(1) });
  assert.throws(() => incomplete.register(account), /Incomplete/);
  for (const patch of [{ mint: key('other') }, { authority: key('other') }, { seed: key('other') },
    { vault: key('other') }, { distribution: key('other') }, { total: account.total - 1n },
    { balance: account.total - 1n }, { claimed: 1n }, { root: 'f'.repeat(64) }]) {
    assert.throws(() => batch.register({ ...account, ...patch }));
  }
  batch.register(account);
  assert.throws(() => batch.register(account), /Duplicate/);
  const seed = key('two');
  assert.throws(() => batch.register({ ...account, seed, ...accountsFor(mint, authority, seed),
    slot: account.slot + 1 }), /No new allocation/);
  const next = cut(second, seed);
  const repeated = next.account.total + account.total;
  assert.throws(() => batch.register({ ...next.account, total: repeated, balance: repeated }), /incremental/);
  batch.register(next.account);
});

test('skip zero increments after expiry and keep the previous entitlement available', () => {
  const { book, batch, assets, cut, receipt, apply } = example(2);
  const one = cut(first, key('one'));
  batch.register(one.account);
  const [primary, secondary] = assets;
  apply('upgrade', first, { owner: book.card(primary).owner, primary, secondary,
    primaryVersion: 1, secondaryVersion: 1, paidUsd: 1n,
    draw: { proofId: digest('upgrade').toString('hex'), ticket: 0 } });
  apply('open', first, { id: 'next', priceLamports });
  apply('launch', first, { id: 'next', successful: true });
  const two = cut(second, key('two'));
  assert.equal(two.proofs.size, 1);
  assert.deepEqual(two.proofs.get(primary).siblings, []);
  batch.register(two.account);
  assert.throws(() => batch.counters(two.account.distribution, secondary), /Unknown/);
  batch.accept(receipt(one, secondary, second, one.proofs.get(secondary).amount));
  assert.equal(book.cardBalance(meme, secondary, second).claimable, 0n);
  batch.accept(receipt(two, primary, second, two.proofs.get(primary).amount));
  assert.equal(book.cardBalance(meme, primary, second).claimable, one.proofs.get(primary).amount);
});

test('same digest on two equal accrual intervals still uses separate distributions and claim counters', () => {
  const { assets, batch, cut, receipt } = example(2);
  const one = cut(first, key('one'));
  batch.register(one.account);
  const two = cut(first + 60, key('two'));
  assert.equal(two.account.root, one.account.root);
  batch.register(two.account);
  const r = receipt(one, assets[0], first + 60, 100n);
  batch.accept(r);
  const other = receipt(two, assets[0], first + 60, 100n);
  assert.notEqual(r.claimAccount, other.claimAccount);
  assert.equal(other.before.claim, 0n);
  assert.throws(() => batch.accept({ ...other, claimAccount: r.claimAccount }), /claim account/);
  assert.throws(() => batch.accept({ ...other, signature: r.signature }), /Duplicate/);
  batch.accept(other);
  assert.equal(batch.counters(one.account.distribution, assets[0]).claim, 100n);
  assert.equal(batch.counters(two.account.distribution, assets[0]).claim, 100n);
});

test('reject stale, misdirected and inconsistent receipts without consuming signatures or funds', () => {
  const { batch, assets, cut, receipt } = example(3);
  const one = cut(first, key('one'));
  batch.register(one.account);
  const a = receipt(one, assets[0], first, 123n);
  batch.accept(a);
  const b = receipt(one, assets[1], first, 17n);
  assert.equal(b.before.distributionPaid, 123n);
  assert.equal(b.before.claim, 0n);
  for (const change of [{ slot: a.slot }, { at: first - 1 }, { distribution: key('other') },
    { mint: key('other') }, { vault: key('other') }, { claimAccount: a.claimAccount }, { proof: a.proof },
    { owner: 'other' }, { recipient: 'other' }, { signer: 'other' }, { version: 2 }, { amount: 0n },
    { signature: a.signature }, { signature: 'event1' }]) {
    assert.throws(() => batch.accept({ ...b, ...change }));
  }
  for (const side of ['before', 'after']) {
    for (const field of ['claim', 'distributionPaid', 'wallet', 'vault']) {
      const altered = structuredClone(b);
      altered[side][field] += 1n;
      assert.throws(() => batch.accept(altered), /Inconsistent/);
    }
  }
  assert.equal(batch.accept(b).executable, false);
  assert.equal(batch.counters(one.account.distribution, assets[0]).distributionPaid, 140n);
});

test('1,000 distinct funded Cards in each of two cuts reconcile across partial payout and transfer', t => {
  const { book, batch, assets, cut, receipt, apply } = example(1000);
  const [asset] = assets;
  const one = cut(first, key('one'));
  batch.register(one.account);
  const partial = one.proofs.get(asset).amount / 3n;
  const paid = receipt(one, asset, first, partial);
  batch.accept(paid);
  const buyer = key('buyer');
  apply('transfer', first, { assetId: asset, from: paid.owner, to: buyer, version: 1 });
  const current = receipt(one, asset, first, partial);
  assert.throws(() => batch.accept({ ...current, owner: paid.owner, signer: paid.owner,
    recipient: paid.owner, version: 1 }), /owner/);

  const two = cut(second, key('two'));
  const earned = book.audit(meme, second).cards.earned;
  assert.equal(one.account.total + two.account.total, earned);
  assert.notEqual(one.account.root, two.account.root);
  batch.register(two.account);
  const outstanding = one.proofs.get(asset).amount - partial;
  assert.throws(() => batch.accept(receipt(one, asset, second, outstanding + 1n)), /Overclaim/);
  const wrong = receipt(two, asset, second, 1n);
  assert.throws(() => batch.accept({ ...wrong, proof: one.proofs.get(asset) }), /Merkle/);

  for (const cut of [two, one]) {
    const leaves = [...cut.proofs.values()];
    assert.equal(new Set(leaves.map(leaf => leaf.claimant)).size, 1000);
    assert.ok(leaves.every(leaf => leaf.siblings.length === 10));
    assert.equal(sum(leaves.map(leaf => leaf.amount)), cut.account.total);
    for (const leaf of leaves) {
      const prior = cut === one && leaf.assetId === asset ? partial : 0n;
      batch.accept(receipt(cut, leaf.assetId, second, leaf.amount - prior));
    }
    const state = batch.counters(cut.account.distribution, asset);
    assert.equal(state.claim, cut.proofs.get(asset).amount);
    assert.equal(state.distributionPaid, cut.account.total);
    t.diagnostic(cut.account.root + ' ' + cut.account.total + ' base units');
  }
  assert.equal(book.stakeBalance(meme, buyer, second).liquid, outstanding + two.proofs.get(asset).amount);
  assert.equal(book.audit(meme, second).cards.paid, earned);
  assert.equal(book.audit(meme, second).cards.claimable, 0n);
  assert.throws(() => batch.accept(receipt(one, asset, second, 1n)), /Overclaim/);
});

test('one clock admits ordered funding, partial claim, transfer, remainder and a second Card', () => {
  const { batch, book, assets: [a, b], cut, receipt, apply } = example(2);
  const one = cut(first, key('one'));
  const { slot, distribution, total } = one.account;
  assert.throws(() => batch.register({ ...one.account, slot: slot - 1, order: 1 }), /Stale/);
  assert.throws(() => batch.register({ ...one.account, order: -1 }));
  batch.register(one.account);
  const firstClaim = { ...receipt(one, a, first, 100n), slot, order: 1 };
  for (const patch of [{ at: first + 1 }, { order: 0 }, { order: undefined }]) {
    assert.throws(() => batch.accept({ ...firstClaim, ...patch }));
  }
  batch.accept(firstClaim);
  const rest = one.proofs.get(a).amount - 100n;
  const stale = { ...receipt(one, a, first, rest), slot, order: 3 };
  apply('transfer', first, { slot, order: 2, from: firstClaim.owner, to: key('buyer'), assetId: a, version: 1 });
  assert.throws(() => batch.accept(stale), /Current owner/);
  const buyer = { ...receipt(one, a, first, rest), slot, order: 3, signature: stale.signature };
  assert.throws(() => batch.accept({ ...buyer, order: 2 }), /Stale/);
  batch.accept(buyer);
  const last = { ...receipt(one, b, first, one.proofs.get(b).amount), slot, order: 4 };
  assert.equal(last.before.wallet, 100n);
  batch.accept(last);
  assert.equal(batch.counters(distribution, a).distributionPaid, total);
  assert.equal(book.audit(meme, first).cards.paid, total);
  assert.equal(book.stakeBalance(meme, key('buyer'), first).liquid, rest);
});
