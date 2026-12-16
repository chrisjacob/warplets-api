import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, WEEK, DAY } from './earn.mjs';
import {
  createLedger, addSettlement, quoteClaims, startBatch, finishBatch, expireAwards, reportOutage,
  claimNotices, auditLedger
} from './claims.mjs';

const monday = Date.UTC(2026, 7, 3);
const at = monday + WEEK + DAY;
const deadline = at + 100 * DAY;
const hour = DAY / 24;
const viewer = { creatorId: 'artist', wallet: 'sample-1' };
function issue(i = 0, budgets = { A: '100000', B: '150000' }) {
  const week = monday + i * WEEK;
  const post = { id: 'entry-' + i, creatorId: 'artist', submittedAt: week, ai: {
    relevance: 20, originality: 30, value: 20
  } };
  return settle([post], week, budgets, at + i * WEEK, { integrityChecked: true });
}
function seed() {
  const ledger = createLedger();
  addSettlement(ledger, issue());
  return ledger;
}
const ids = l => l.awards.map(a => a.id);
const options = (l, patch) => ({ ...viewer, ids: ids(l), now: at, ...patch });
const quote = (l, patch) => quoteClaims(l, options(l, patch));
const proof = (now = at, patch) => ({ ...viewer, verifiedAt: now, now, approved: true, ...patch });
const restore = state => JSON.parse(JSON.stringify(state));
const outage = (id, from, to, token = 'A') => ({ id, from, to, token, verified: true, platformWide: true });

test('T16 · 14 weeks, 140 lines, rotating mints and missing accounts survive interruption', () => {
  let ledger = createLedger();
  for (let i = 0; i < 14; i++) {
    const budgets = Object.fromEntries(Array.from({ length: 10 }, (_, j) => ['mint-' + (i + j), '100000']));
    addSettlement(ledger, issue(i, budgets));
  }
  assert.equal(ledger.awards.length, 140);
  const now = at + 13 * WEEK;
  const request = { now, ids: ids(ledger).reverse(), existingAccounts: ['mint-0'] };
  const q = quote(ledger, request);
  assert.equal(Object.keys(q.totals).length, 23);
  assert.equal(q.accountFunding, '44000000');
  // Every week has ten distinct mints, so each week needs an internal
  // boundary at a six-mint limit. In expiry order that is at least 15 batches.
  assert.equal(q.batches.length,15);
  assert.equal(q.networkFee,'75000');
  assert.deepEqual(quote(ledger,{...request,ids:ids(ledger)}),q);
  const lines = q.batches.flatMap(b => b.lines);
  assert.equal(lines.length, 140);
  assert.equal(new Set(lines.map(l => l.id)).size, 140);
  assert.deepEqual(lines.map(l => l.deadline), ledger.awards.map(l => l.deadline));
  for (const batch of q.batches) {
    assert.ok(Object.keys(batch.totals).length <= q.pricing.maxTokens);
    assert.ok(batch.ids.length <= q.pricing.maxLines);
    assert.equal(batch.networkFee, '5000');
  }
  // A large hypothetical packet fits everything. No chain size is inferred.
  assert.equal(quote(ledger, { ...request, maxLines: 140, maxTokens: 23 }).batches.length, 1);
  assert.throws(() => startBatch(ledger, q, 0, proof(now, { approved: false })), /Approve/);
  assert.equal(ledger.attempts.length, 0);
  const first = startBatch(ledger, q, 0, proof(now));
  assert.equal(finishBatch(ledger, first.id, 'confirmed', now), true);
  assert.equal(finishBatch(ledger, first.id, 'confirmed', now), false);
  const interrupted = startBatch(ledger, q, 1, proof(now));
  ledger = restore(ledger);
  assert.equal(auditLedger(ledger).length, 23);
  assert.throws(() => finishBatch(ledger, interrupted.id, 'timeout', now), /definitive/);
  assert.throws(() => startBatch(ledger, q, 2, proof(now)), /pending/);
  assert.equal(ledger.awards.filter(a => a.status === 'claimed').length, first.batch.ids.length);
  assert.equal(ledger.awards.filter(a => a.status === 'pending').length, interrupted.batch.ids.length);
  assert.equal(finishBatch(ledger, interrupted.id, 'failed', now), true);
  assert.ok(ledger.awards.filter(a => a.attempt === interrupted.id).every(a => a.status === 'unclaimed'));
  assert.throws(() => startBatch(ledger, q, 1, proof(now)), /changed/);
  const retry = quote(ledger, {
    ...request, ids: ledger.awards.filter(a => a.status === 'unclaimed').map(a => a.id)
  });
  for (const index of retry.batches.keys()) {
    const pending = startBatch(ledger, retry, index, proof(now));
    finishBatch(ledger, pending.id, 'confirmed', now);
  }
  assert.equal(ledger.accounts.length, 22);
  assert.equal(new Set(ledger.accounts).size, 22);
  assert.ok(ledger.awards.every(a => a.status === 'claimed'));
  assert.ok(auditLedger(restore(ledger)).every(t => t.pending === '0' && t.unclaimed === '0'));
  assert.equal(expireAwards(ledger, deadline + 20 * WEEK), 0);
});

test('T16 · single-mint grouping, independent deadlines, zero fees and expensive claims', () => {
  const ledger = seed();
  addSettlement(ledger, issue(1));
  const now = at + WEEK;
  const onlyA = ledger.awards.filter(a => a.token === 'A').map(a => a.id);
  const q = quote(ledger, { ids: onlyA, now, networkFee: '0', accountFunding: '0' });
  assert.equal(q.batches.length, 1);
  assert.equal(q.accountFunding, '0');
  assert.equal(q.networkFee, '0');
  assert.deepEqual(q.totals, { A: '1400' });
  assert.deepEqual(q.batches[0].lines.map(a => a.deadline), [deadline, deadline + WEEK]);
  const high = quote(ledger, { now, networkFee: '900000000000000000', accountFunding: '500000000000000000' });
  assert.equal(high.networkFee, '900000000000000000');
  assert.equal(high.accountFunding, '1000000000000000000');
  assert.deepEqual(high.totals, { A: '1400', B: '2100' });
  assert.throws(() => quote(ledger, { now, ids: [...onlyA, ...onlyA] }), /unique/);
  assert.throws(() => quote(ledger, { now, networkFee: '-1' }), /cost/);
  assert.throws(() => quote(ledger, { now, maxTokens: 0 }), /limits/);
});

test('T16 · each batch rechecks its costs and cannot assume another batch created accounts', () => {
  const ledger = seed();
  addSettlement(ledger, issue(1));
  const now = at + WEEK;
  const request = { now, maxLines: 1, ids: ledger.awards.filter(a => a.token === 'A').map(a => a.id) };
  const q = quote(ledger, request);
  assert.equal(q.batches[1].accountFunding, '0');
  assert.throws(() => startBatch(ledger, q, 1, proof(now)), /changed/);
  const first = startBatch(ledger, q, 0, proof(now));
  finishBatch(ledger, first.id, 'confirmed', now);
  assert.throws(() => startBatch(ledger, q, 0, proof(now)), /unavailable/);
  const second = startBatch(ledger, q, 1, proof(now + 5000));
  finishBatch(ledger, second.id, 'confirmed', now + 5000);
  assert.equal(ledger.accounts.length, 1);
  assert.deepEqual(auditLedger(ledger).map(t => t.claimed), ['1400', '0']);
});

test('T16 · one settlement per week, immutable principal and internal evidence replay', () => {
  const ledger = seed();
  assert.equal(addSettlement(ledger, issue()), false);
  assert.throws(() => addSettlement(ledger, issue(0, { A: '999999' })), /already settled/);
  const changed = restore(ledger);
  changed.awards[0].units = '1';
  assert.throws(() => auditLedger(changed), /replay/);
  const tampered = restore(ledger);
  tampered.settlements[0].awards[0].units = '1';
  assert.throws(() => auditLedger(tampered), /reconcile/);
  const pending = startBatch(ledger, quote(ledger), 0, proof());
  const partial = restore(ledger);
  partial.awards[1].attempt = 'other';
  assert.throws(() => finishBatch(partial, pending.id, 'confirmed', at), /together/);
  assert.ok(partial.awards.every(a => a.status === 'pending'));
  assert.throws(() => auditLedger(partial), /replay/);
  assert.throws(() => auditLedger({ ...ledger, network: 'other' }), /simulation/);
});

test('T17 · unlinked award stays with its creator, requires fresh proof and binds the approved destination', () => {
  const ledger = seed();
  assert.equal(ledger.awards[0].wallet, null);
  assert.throws(() => quote(ledger, { wallet: null }), /wallet/);
  assert.throws(() => quote(ledger, { creatorId: 'other' }), /owner/);
  const q = quote(ledger);
  assert.throws(() => startBatch(ledger, q, 0, proof(at, { wallet: 'other' })), /Approve/);
  assert.throws(() => startBatch(ledger, q, 0, proof(at, { verifiedAt: at - 300000 })), /fresh/);
  assert.throws(() => startBatch(ledger, q, 0, proof(at, { recoveredAt: at })), /after recovery/);
  assert.throws(() => startBatch(ledger, q, 0, proof(at + 60000)), /expired/);
  assert.throws(() => startBatch(ledger, restore(q), 0, proof()), /fresh quote/);
  assert.throws(() => startBatch(ledger, q, 12, proof()), /fresh quote/);
  assert.throws(() => { q.batches[0].networkFee = '0'; }, TypeError);
  const approved = startBatch(ledger, q, 0, proof(at + 1000, { recoveredAt: at - 1000 }));
  finishBatch(ledger, approved.id, 'failed', at + 2000);
  assert.throws(() => quote(ledger, { now: at + 3000, wallet: 'new' }), /bound destination/);
  const claim = startBatch(ledger, quote(ledger, { now: at + 3000 }), 0, proof(at + 3000));
  finishBatch(ledger, claim.id, 'confirmed', at + 4000);
  assert.throws(() => finishBatch(ledger, claim.id, 'failed', at + 5000), /Conflicting/);
  assert.deepEqual(auditLedger(restore(ledger)).map(t => t.claimed), ['700', '1050']);
});

test('T17 · overlapping platform-wide outages add 60 hours once to the affected token only', () => {
  const ledger = seed();
  const original = quote(ledger);
  const early = outage('one', at + hour, at + 49 * hour);
  const late = outage('two', at + 37 * hour, at + 61 * hour);
  assert.throws(() => reportOutage(ledger, { ...early, verified: false }), /Verified/);
  assert.throws(() => reportOutage(ledger, { ...early, platformWide: false }), /Verified/);
  reportOutage(ledger, late);
  assert.equal(reportOutage(ledger, early), true);
  assert.equal(reportOutage(ledger, early), false);
  assert.throws(() => reportOutage(ledger, { ...early, to: at + 72 * hour }), /already recorded/);
  assert.equal(ledger.awards[0].deadline, deadline + 60 * hour);
  assert.deepEqual(ledger.awards[0].incidents, ['one', 'two']);
  assert.equal(ledger.awards[1].deadline, deadline);
  assert.equal(ledger.awards[0].originalDeadline, deadline);
  assert.throws(() => startBatch(ledger, original, 0, proof()), /changed/);
  assert.throws(() => quote(ledger, { now: at + 20 * hour }), /unavailable/);
  assert.equal(claimNotices(ledger, 'other', at + 62 * hour).length, 0);
  assert.equal(claimNotices(ledger, viewer.creatorId, at + 62 * hour).length, 1);
  assert.equal(expireAwards(ledger, deadline), 1);
  assert.equal(claimNotices(ledger, viewer.creatorId, deadline)[0].expiringSoon, true);
  assert.equal(expireAwards(ledger, deadline + 60 * hour - 1), 0);
  assert.equal(expireAwards(ledger, deadline + 60 * hour), 1);
  assert.equal(expireAwards(ledger, deadline + 100 * hour), 0);
  assert.deepEqual(ledger.treasury.map(a => a.token), ['B', 'A']);
  assert.deepEqual(auditLedger(restore(ledger)).map(t => [t.treasury, t.burn]), [
    ['700', '99300'], ['1050', '148950']
  ]);
});

test('T17 · outage boundaries clip at settlement, reach a newly covered interval and stop at expiry', () => {
  const ledger = createLedger();
  reportOutage(ledger, outage('start', at - DAY, at + DAY, null));
  addSettlement(ledger, issue());
  reportOutage(ledger, outage('chain', deadline + hour, deadline + 2 * hour));
  reportOutage(ledger, outage('outside', deadline + DAY + hour, deadline + DAY + 2 * hour));
  assert.deepEqual(ledger.awards.map(a => a.deadline), [deadline + DAY + hour, deadline + DAY]);
  assert.equal(expireAwards(ledger, deadline + 2 * DAY), 2);
  assert.throws(() => reportOutage(ledger, outage('late', deadline - DAY, deadline)), /disputed/);
  assert.equal(ledger.outages.length, 3);
  assert.equal(auditLedger(ledger).length, 2);
});

test('T17 · deadline race waits for definitive confirmation before expiry and never consumes twice', () => {
  for (const result of ['confirmed', 'failed']) {
    const ledger = seed();
    assert.throws(() => quote(ledger, { now: deadline }), /expired/);
    const q = quote(ledger, { now: deadline - 1 });
    assert.throws(() => startBatch(ledger, q, 0, proof(deadline)), /expired/);
    const pending = startBatch(ledger, q, 0, proof(deadline - 1));
    assert.equal(expireAwards(ledger, deadline), 0);
    assert.deepEqual(auditLedger(ledger).map(t => t.pending), ['700', '1050']);
    finishBatch(ledger, pending.id, result, deadline + hour);
    assert.equal(expireAwards(ledger, deadline + hour), result === 'confirmed' ? 0 : 2);
    const rows = auditLedger(ledger);
    assert.deepEqual(rows.map(t => t.claimed), result === 'confirmed' ? ['700', '1050'] : ['0', '0']);
    assert.deepEqual(rows.map(t => t.treasury), result === 'confirmed' ? ['0', '0'] : ['700', '1050']);
    assert.throws(() => startBatch(ledger, q, 0, proof(deadline - 1)), /unavailable/);
  }
});

test('T16 · independent token groups still require approval in the reviewed order', () => {
  const ledger = seed();
  const split = quote(ledger, {maxLines:1,maxTokens:1});
  assert.throws(()=>startBatch(ledger,split,1,proof()), /order|changed/);
  const first = startBatch(ledger,split,0,proof());
  const separate = quote(ledger,{wallet:'another',ids:[ledger.awards[1].id]});
  assert.throws(()=>startBatch(ledger,separate,0,proof(at,{wallet:'another'})),/pending/);
  finishBatch(ledger,first.id,'failed',at+1000);
  assert.throws(()=>startBatch(ledger,split,1,proof(at+1001)),/order|changed/);
  const revised = quote(ledger,{maxLines:1,maxTokens:1,now:at+1002});
  const again = startBatch(ledger,revised,0,proof(at+1003));
  finishBatch(ledger,again.id,'confirmed',at+1010);
  assert.throws(()=>startBatch(ledger,revised,1,proof(at+1004)),/order|changed/);
  const final = startBatch(ledger,revised,1,proof(at+1011));
  assert.equal(finishBatch(ledger,final.id,'confirmed',at+1012),true);
  assert.deepEqual(auditLedger(restore(ledger)).map(t=>t.claimed),['700','1050']);
});

test('T17 · an earlier expiry checkpoint cannot overtake a failed pending claim', () => {
  const ledger = seed();
  const q = quote(ledger,{now:deadline-1,ids:[ledger.awards[0].id]});
  const attempt = startBatch(ledger,q,0,proof(deadline-1));
  finishBatch(ledger,attempt.id,'failed',deadline+hour);
  assert.equal(expireAwards(ledger,deadline),1);
  assert.deepEqual(ledger.treasury.map(t=>t.token),['B']);
  assert.equal(expireAwards(ledger,deadline+hour),1);
  assert.deepEqual(ledger.treasury.map(t=>[t.token,t.at]),[['B',deadline],['A',deadline+hour]]);
  assert.deepEqual(auditLedger(restore(ledger)).map(t=>t.treasury),['700','1050']);
});

test('T17 · an incident may extend a pending line but its principal and owner stay bound', () => {
  const ledger = seed();
  const attempt = startBatch(ledger,quote(ledger),0,proof());
  reportOutage(ledger,outage('during',at+100,at+hour+100));
  for (const patch of [{creatorId:'other'}, {settlement:'other'}, {week:monday+WEEK},
    {originalDeadline:deadline+1}, {revision:99}, {id:ledger.awards[1].id}]) {
    const altered = restore(ledger);
    Object.assign(altered.awards[0],patch);
    assert.throws(()=>finishBatch(altered,attempt.id,'confirmed',at+2*hour),/together|record/);
    assert.ok(altered.awards.every(a=>a.status==='pending'));
  }
  const shrunk = restore(ledger);
  shrunk.attempts[0].batch.ids.pop();
  shrunk.attempts[0].batch.lines.pop();
  assert.throws(()=>finishBatch(shrunk,attempt.id,'confirmed',at+2*hour),/together/);
  assert.ok(shrunk.awards.every(a=>a.status==='pending'));
  finishBatch(ledger,attempt.id,'confirmed',at+2*hour);
  assert.equal(ledger.awards[0].deadline,deadline+hour);
  assert.deepEqual(auditLedger(restore(ledger)).map(t=>t.claimed),['700','1050']);
});
