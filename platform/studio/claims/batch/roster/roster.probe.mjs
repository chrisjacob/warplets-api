// Local accounting fixtures only. Signatures, clock and mints are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encode58 } from '../../../../server/base58.mjs';
import { claimFor, verifyProof } from '../tree.mjs';
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openRoster } from './journal.mjs';
import { RosterLedger } from './ledger.mjs';

const hash = s => createHash('sha256').update(s).digest();
const key = s => encode58(hash(s));
const config = { meme: 'A', mint: key('mint'), authority: key('authority') };
const start = 1_800_000_000, priceLamports = 10_000_000n;
const a = key('A-0'), b = key('B-0'), buyer = key('buyer');

function example() {
  let book = new RosterLedger(config), index = 0;
  const point = at => ({ at, slot: at, order: ++index });
  const post = (kind, at, body) => book.append({ kind, ...point(at), eventId: 'e' + index, ...body });
  function launch(id, at) {
    post('open', at, { id, priceLamports, ...(id === 'A' && { founding: true, opensAt: at }) });
    post('launch', at, { id, successful: true });
  }
  function mint(id, i, at) {
    const assetId = key(id + '-' + i);
    post('mint', at, { id, assetId, owner: key('owner-' + Math.floor(i / 10)), paidLamports: priceLamports,
      draw: { proofId: hash(assetId).toString('hex'), ticket: 0,
        attributes: { model: 'Test', backdrop: 'Night', symbol: 'Star' } } });
    return assetId;
  }
  function cut(at, bindings) {
    const seeds = bindings ?? book.preview(at).map(({ collectionId }) =>
      ({ collectionId, seed: key(collectionId + '-' + at) }));
    book.append({ kind: 'cut', ...point(at), seeds });
    return book.pending().map(row => row.account);
  }
  const fund = (account, at) => book.append({ kind: 'fund', ...point(at),
    ...account, claimed: 0n, balance: account.total });
  function receipt({ distribution, vault, total }, assetId, at, amount) {
    const proof = book.proof(distribution, assetId);
    const { owner, version } = book.cardBalance(assetId, at);
    const { claim, distributionPaid } = book.counters(distribution, assetId);
    const liquid = book.liquid(owner, at);
    const state = delta => ({ claim: claim + delta, distributionPaid: distributionPaid + delta,
      wallet: liquid + delta, vault: total - distributionPaid - delta });
    amount ??= proof.amount - claim;
    return { kind: 'claim', ...point(at), signature: 'sig' + index, distribution, vault, mint: config.mint,
      proof, owner, version, signer: owner, recipient: owner, claimAccount: claimFor(distribution, proof.claimant),
      amount, before: state(0n), after: state(amount) };
  }
  launch('A', start);
  return { get book() { return book; }, launch, mint, cut, fund, receipt, post,
    restore: (events, pin) => { book = RosterLedger.restore(config, events, pin); } };
}

test('late mint extends the same funding history before anyone has claimed', () => {
  const { book, mint, cut, fund, receipt } = example();
  mint('A', 0, start);
  const [one] = cut(start + 60);
  fund(one, start + 60);
  assert.equal(one.total, 228435672514n);
  const late = mint('A', 1, start + 90);
  assert.equal(book.cardBalance(late, start + 90).earned, 0n);
  const at = start + 120;
  assert.throws(() => cut(at, [{ collectionId: 'A', seed: one.seed }]), /Reused/);
  const [two] = cut(at);
  const { earned, reserved, funded, unassigned } = book.audit(at);
  assert.equal(earned, 456871345029n);
  assert.equal(funded, one.total);
  assert.equal(reserved, earned - one.total);
  assert.equal(unassigned, 0n);
  assert.throws(() => fund({ ...two, total: earned }, at), /incremental/);
  assert.throws(() => book.proof(two.distribution, late), /unfunded/);
  fund(two, at);
  assert.throws(() => cut(at), /No new allocation/);
  assert.equal(book.proof(two.distribution, late).amount, book.cardBalance(late, at).earned);
  for (const [root, asset] of [[two, a], [one, a], [two, late]]) book.append(receipt(root, asset, at));
  assert.equal(book.audit(at).paid, earned);
  assert.equal(book.audit(at).outstanding, 0n);
});

test('a cut and its later funding both advance the shared clock and cannot authorize a direct credit', () => {
  const s = example(), at = start + 60;
  s.mint('A', 0, start);
  const [one] = s.cut(at);
  const pin = s.book.checkpoint();
  const wallet = s.book.cardBalance(a, at).owner;
  const bypass = { meme: 'A', assetId: a, wallet, version: 1, amount: 1n };
  assert.throws(() => s.post('transfer', at - 1, { assetId: a, from: wallet, to: buyer, version: 1 }), /Stale/);
  assert.throws(() => s.post('claimCard', at, bypass), /verified/);
  assert.throws(() => s.fund({ ...one, vault: key('altered') }, at), /funding accounts/);
  assert.deepEqual(s.book.checkpoint(), pin);
  s.fund(one, at + 4);
  const events = s.book.events(), settled = s.book.checkpoint();
  assert.throws(() => s.restore(events, pin), /Incomplete/);
  s.restore(events, settled);
  assert.deepEqual(s.book.pending(), []);
  assert.throws(() => s.post('claimCard', at + 4, bypass), /verified/);
  assert.throws(() => s.mint('A', 1, at + 3), /Stale/);
  assert.throws(() => s.book.audit(at), /Stale/);
  assert.throws(() => s.fund(one, at + 5), /Duplicate/);
  assert.deepEqual(s.book.checkpoint(), settled);
  const payment = s.receipt(one, a, at + 5);
  s.book.append(payment);
  assert.throws(() => s.book.append({ ...payment, order: payment.order + 1 }), /Duplicate/);
  const next = s.book.audit(at + 5);
  assert.equal(next.paid, one.total);
  assert.equal(next.unassigned, next.earned - one.total);
  assert.ok(next.unassigned > 0n);
});

test('a 1,001-leaf cut survives interrupted funding, a new mint and a sale of an inactive Card', () => {
  const s = example();
  for (let i = 0; i < 1000; i++) s.mint('A', i, start);
  const [old] = s.cut(start + 60);
  s.fund(old, start + 60);
  const seller = s.book.cardBalance(a, start + 60).owner;
  const part = s.book.proof(old.distribution, a).amount / 3n;
  s.book.append(s.receipt(old, a, start + 60, part));
  const launch = start + 120, at = launch + 12 * 3600 + 60;
  s.launch('B', launch);
  const retiredAmount = s.book.cardBalance(a, launch).earned;
  s.mint('B', 0, at - 60);
  assert.equal(s.book.cardBalance(a, at).weight, 0n);
  assert.deepEqual(s.book.preview(at).map(g => [g.collectionId, g.count]), [['A', 1000], ['B', 1]]);
  const seed = key('reuse');
  const prior = s.book.checkpoint();
  assert.throws(() => s.cut(at, [{ collectionId: 'B', seed }]), /Missing/);
  assert.throws(() => s.cut(at, ['A', 'A'].map(collectionId => ({ collectionId, seed }))), /repeated/);
  assert.throws(() => s.cut(at, ['A', 'B'].map(collectionId => ({ collectionId, seed }))), /Reused/);
  assert.deepEqual(s.book.checkpoint(), prior);
  const [first, next] = s.cut(at);
  const before = s.book.audit(at);
  assert.equal(before.funded + first.total + next.total, before.earned);
  assert.equal(before.reserved, first.total + next.total);
  assert.equal(before.outstanding, old.total - part);
  assert.throws(() => s.fund({ ...first, root: next.root }, at), /Wrong root/);
  s.fund(first, at);
  assert.equal(s.book.proof(first.distribution, a).siblings.length, 10);
  assert.equal(s.book.proof(first.distribution, a).amount + s.book.proof(old.distribution, a).amount, retiredAmount);
  assert.throws(() => s.fund(first, at), /Duplicate/);
  const events = s.book.events(), pin = s.book.checkpoint();
  assert.throws(() => s.restore(events.slice(0, -1), pin), /Incomplete transcript/);
  const altered = structuredClone(events);
  altered[2].draw.attributes.symbol = 'Changed';
  assert.throws(() => s.restore(altered, pin), /checkpoint mismatch/);
  s.restore(events, pin);
  assert.deepEqual(s.book.pending(), [{ collectionId: 'B', cutAt: at, account: next }]);
  assert.throws(() => s.fund(first, at), /Duplicate/);
  const late = s.mint('B', 1, at + 1);
  assert.throws(() => s.cut(at + 2), /Complete prior/);
  s.post('transfer', at + 2, { assetId: a, from: seller, to: buyer, version: 1 });
  const valid = s.receipt(first, a, at + 2);
  assert.throws(() => s.book.append({ ...valid, owner: seller, signer: seller,
    recipient: seller, version: 1 }), /owner/);
  s.book.append(valid);
  assert.equal(s.book.audit(at + 2).reserved, next.total);
  s.fund(next, at + 3);
  assert.equal(s.book.proof(next.distribution, b).siblings.length, 0);
  assert.throws(() => s.book.proof(next.distribution, late), /Unknown/);
  const [surviving, growing] = s.cut(at + 4);
  s.fund(growing, at + 4);
  s.fund(surviving, at + 4);
  assert.throws(() => s.book.proof(surviving.distribution, a), /Unknown/);
  assert.equal(s.book.proof(growing.distribution, late).amount, s.book.cardBalance(late, at + 4).earned);
  assert.equal(s.book.audit(at + 4).unassigned, 0n);
  s.book.append(s.receipt(old, a, at + 4));
  assert.equal(s.book.liquid(buyer, at + 4), retiredAmount - part);
  assert.equal(s.book.liquid(seller, at + 4), part);
  assert.equal(s.book.cardBalance(a, at + 4).claimable, 0n);
  assert.equal(s.book.audit(at + 4).outstanding, s.book.audit(at + 4).claimable);
});

test('ten full launch cohorts keep 10,000 historical positions and old proofs after collection retirement', t => {
  const s = example();
  const month = i => Date.UTC(2027, i, 1, 15) / 1000;
  for (let i = 0; i < 10; i++) {
    const id = String.fromCharCode(65 + i);
    if (i) s.launch(id, month(i));
    const at = i ? month(i) + 43200 : start;
    for (let j = 0; j < 1000; j++) s.mint(id, j, at);
  }
  const at = month(9) + 86400;
  assert.deepEqual(s.book.preview(at).map(g => g.count), Array(10).fill(1000));
  const roots = s.cut(at);
  for (const root of roots) s.fund(root, at);
  const { earned, funded, reserved } = s.book.audit(at);
  assert.equal(earned, funded);
  assert.equal(reserved, 0n);
  for (const [i, root] of roots.entries()) {
    const sample = s.book.proof(root.distribution, key(String.fromCharCode(65 + i) + '-0'));
    assert.equal(sample.siblings.length, 10);
    assert.equal(verifyProof(root.root, sample), true);
  }
  const final = month(10);
  s.launch('K', final);
  const seller = s.book.cardBalance(a, final).owner;
  s.post('transfer', final, { from: seller, to: buyer, assetId: a, version: 1 });
  const payment = s.receipt(roots[0], a, final);
  s.book.append(payment);
  assert.equal(s.book.liquid(buyer, final), payment.amount);
  assert.equal(s.book.cardBalance(a, final).claimable, 0n);
  assert.equal(s.book.audit(final).funded, funded);
  t.diagnostic('10,000 funded positions in ten roots, total ' + funded + ' base units');
});

function interrupted() {
  const s = example();
  s.mint('A', 0, start);
  s.launch('B', start + 120);
  const at = start + 120 + 43200 + 60;
  s.mint('B', 0, at - 60);
  const [one, two] = s.cut(at);
  s.fund(one, at);
  const before = s.book.checkpoint();
  const seller = s.book.cardBalance(a, at).owner;
  s.post('transfer', at + 1, { assetId: a, from: seller, to: buyer, version: 1 });
  const payment = s.receipt(one, a, at + 1);
  s.book.append(payment);
  const after = s.book.checkpoint();
  s.fund(two, at + 2);
  s.book.append(s.receipt(two, b, at + 2));
  const events = s.book.events();
  return { at, one, two, before, after, seller, payment, s,
    first: events.slice(0, before.count), middle: events.slice(before.count, after.count),
    last: events.slice(after.count) };
}

test('roster journal restores pending funding and paid ownership after two database closes', t => {
  const dir = mkdtempSync(join(tmpdir(), '10x-roster-'));
  const file = join(dir, 'synthetic.sqlite');
  let db = new DatabaseSync(file);
  t.after(() => { db.close(); unlinkSync(file); rmdirSync(dir); });
  const { at, first, middle, last, one, two, before, after, seller, payment, s } = interrupted();
  const writer = openRoster(db, config);
  assert.deepEqual(writer.append(...first), before);
  db.close();
  db = new DatabaseSync(file);
  assert.throws(() => openRoster(db, config), /checkpoint/);
  assert.throws(() => openRoster(db, config, after), /checkpoint/);
  assert.throws(() => openRoster(db, { ...config, mint: key('wrong') }, before));
  const recovered = openRoster(db, config, before);
  assert.deepEqual(recovered.pending(), [{ collectionId: 'B', cutAt: at, account: two }]);
  assert.deepEqual(recovered.append(first.at(-1)), before);
  assert.equal(recovered.proof(one.distribution, a).amount, payment.amount);
  assert.throws(() => recovered.proof(two.distribution, b), /unfunded/);
  assert.deepEqual(recovered.append(...middle), after);
  db.close();
  db = new DatabaseSync(file);
  assert.throws(() => openRoster(db, config, before), /Unconfirmed/);
  assert.throws(() => openRoster(db, config, before, [payment]), /Unconfirmed/);
  assert.throws(() => openRoster(db, config, before, [...middle, ...last]), /checkpoint/);
  assert.throws(() => openRoster(db, config, { ...before, head: after.head }, middle), /checkpoint/);
  const paid = openRoster(db, config, before, middle);
  assert.deepEqual(paid.checkpoint(), after);
  assert.deepEqual(paid.append(...middle, payment), after);
  assert.throws(() => paid.append({ ...payment, amount: 1n }), /Conflicting/);
  assert.equal(paid.liquid(buyer, at + 1), payment.amount);
  assert.equal(paid.liquid(seller, at + 1), 0n);
  assert.equal(paid.audit(at + 1).reserved, two.total);
  assert.deepEqual(paid.append(...last), s.book.checkpoint());
  const final = openRoster(db, config, s.book.checkpoint());
  assert.deepEqual(final.pending(), []);
  assert.deepEqual(final.audit(at + 2), s.book.audit(at + 2));
  assert.equal(final.audit(at + 2).outstanding, 0n);
});

test('roster journal rolls back a conflicting batch and stops serving an invalidated projection', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { first, middle, payment, before, at, after } = interrupted();
  const writer = openRoster(db, config);
  const stale = openRoster(db, config);
  assert.deepEqual(writer.append(...first), before);
  assert.throws(() => stale.pending(), /Stale/);
  assert.throws(() => stale.append(...middle), /Stale/);
  assert.throws(() => writer.append(...middle, { ...payment, order: payment.order + 1 }), /Duplicate/);
  assert.throws(() => writer.audit(at + 1), /Reopen/);
  assert.throws(() => writer.append(payment), /Reopen/);
  const restored = openRoster(db, config, before);
  assert.equal(restored.liquid(buyer, at + 1), 0n);
  assert.throws(() => restored.append({ ...payment, amount: '1' }), /integer amount/);
  assert.deepEqual(restored.append(...middle), after);
});

test('roster journal requires ordered canonical rows and independent source commitments', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { first, middle, before, after } = interrupted();
  const writer = openRoster(db, config);
  writer.append(...first, ...middle);
  function reject(sql, pattern) {
    const copy = db.prepare('SELECT * FROM studio_roster WHERE seq=?').get(after.count);
    db.exec(sql + ' WHERE seq=' + after.count);
    assert.throws(() => openRoster(db, config, after), pattern);
    db.prepare('INSERT OR REPLACE INTO studio_roster VALUES(?,?,?,?,?)')
      .run(copy.seq, copy.slot, copy.position, copy.request, copy.head);
  }
  reject("UPDATE studio_roster SET request=request||' '", /Noncanonical/);
  reject("UPDATE studio_roster SET request=json_set(request,'$.amount','01')", /Invalid roster amount/);
  reject("UPDATE studio_roster SET head='altered'", /entry mismatch/);
  reject("UPDATE studio_roster SET position=1234", /sequence mismatch/);
  reject("DELETE FROM studio_roster", /checkpoint/);
  assert.deepEqual(openRoster(db, config, after).checkpoint(), after);
  db.prepare('DELETE FROM studio_roster WHERE seq=?').run(before.count);
  assert.throws(() => openRoster(db, config, after), /sequence mismatch/);
  db.exec('CREATE TABLE unrelated(id INTEGER)');
  assert.throws(() => openRoster(db, config, after), /isolated/);
});
