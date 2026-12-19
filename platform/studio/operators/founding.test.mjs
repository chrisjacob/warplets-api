import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, RESERVES, SOL } from '../economics.mjs';
import { entry, label } from './demo.mjs';
import { FoundingRehearsal } from './founding.mjs';
import { foundingTerms, rehearseFounding } from './founding-demo.mjs';

const { saleId, opensAt, publishedAt, noticeAt } = foundingTerms;
const deadline = Date.parse('2029-02-28T15:00:00Z') / 1000;
const members = Array.from({ length: 40 }, (_, i) => label(i + 10));
const [one, two] = members;
const deposit = { wallet: one, slot: 1, amount: SOL };

function session(t, options = {}) {
  const run = new FoundingRehearsal({ ...foundingTerms, ...options });
  t.after(() => run.dispose());
  let counter = 0;
  const event = (kind, data, at = opensAt) => ({ saleId, eventId: 'e' + counter++, kind,
    at, expectedVersion: run.version, ...data });
  const apply = (...args) => run.observe(event(...args));
  const fund = (first = SOL) => {
    apply('import', { entries: members.map(entry) }, publishedAt);
    for (const wallet of members) apply('deposit', { wallet, amount: wallet === one ? first : SOL, slot: 1 });
  };
  return { run, apply, event, fund };
}

test('notice is fixed before opening, independent from the three-day target and one-year deadline', t => {
  for (const options of [
    { publishedAt: undefined }, { noticeEvidence: '' }, { publishedAt: opensAt + 1 },
    { noticeAt: undefined }, { noticeAt: opensAt }, { noticeAt: deadline },
  ]) assert.throws(() => new FoundingRehearsal({ ...foundingTerms, ...options }));
  const { run, apply, fund } = session(t, { noticeAt: opensAt + 30 * DAY });
  assert.equal(run.terms.target, opensAt + 3 * DAY);
  assert.equal(run.terms.deadline, deadline);
  assert.equal(run.terms.founding, true);
  assert.equal(run.terms.executable, false);
  assert.throws(() => { run.terms.noticeAt = opensAt; });
  const alternate = session(t);
  assert.notEqual(run.terms.noticeDigest, alternate.run.terms.noticeDigest);
  fund();
  assert.throws(() => apply('close', { slot: 2 }, run.terms.target), /published/);
  assert.throws(() => apply('close', { slot: 2, noticeAt }, run.terms.noticeAt), /fields/);
  assert.throws(() => apply('close', { slot: 2 }, run.terms.noticeAt - 1), /published/);
  const closed = apply('close', { slot: 2 }, run.terms.noticeAt);
  assert.equal(closed.sale.status, 'awaiting-pool');
  assert.equal(closed.noticeDigest, run.terms.noticeDigest);
  assert.equal(closed.accessDigest, run.audit().digest);
});

test('L03 · An operator replay cannot hide a disputed opening or unlock claims',t=>{
  const {run,event,apply,fund}=session(t);
  fund();
  apply('close',{slot:2},noticeAt);
  const opening=event('activate',{lpQuote:40n*SOL,lpTokens:RESERVES.liquidity,
    permanentlyLocked:true,authoritiesRevoked:true,finalized:true},noticeAt+1);
  const receipt=run.observe(opening);
  assert.equal(run.observe(opening),receipt);
  assert.throws(()=>run.observe({...opening,at:noticeAt+2}),/replay/);
  assert.equal(run.demand().status,'disputed');
  assert.equal(run.balance(one,noticeAt+DAY).claimable,0n);
  assert.throws(()=>run.privateLaunchedCut());
  assert.throws(()=>apply('claim',{wallet:one,amount:1n},noticeAt+DAY),/pending/);
});

test('Q3 postponement retains the hard stop and requires 24 hours or more of fresh notice',t=>{
  assert.throws(()=>session(t,{noticeAt:opensAt+3*DAY-1}),/notice/);
  const {run,event,apply,fund}=session(t);
  fund();
  const prior=run.terms.noticeDigest,at=noticeAt+5;
  const fresh={priorDigest:prior,noticeAt:at+DAY,noticeEvidence:'renewed'};
  for(const patch of [{priorDigest:'stale'},{noticeEvidence:foundingTerms.noticeEvidence},
    {noticeAt:at+DAY-1},{noticeAt:deadline}]){
    assert.throws(()=>apply('postpone',{...fresh,...patch},at),/24 hours/);
    assert.equal(run.terms.noticeDigest,prior);
  }
  const notice=event('postpone',fresh,at);
  const receipt=run.observe(notice);
  assert.notEqual(receipt.noticeDigest,prior);
  assert.equal(run.observe(notice),receipt);
  assert.equal(run.terms.deadline,deadline);
  assert.throws(()=>apply('close',{slot:2},fresh.noticeAt-1),/published/);
  const next={priorDigest:receipt.noticeDigest,noticeAt:at+3*DAY,noticeEvidence:'renewed2'};
  apply('postpone',next,at+1);
  assert.throws(()=>apply('close',{slot:2},fresh.noticeAt),/published/);
  const closed=next.noticeAt;
  for (const delay of [1,10,110]) assert.throws(()=>apply('close',{slot:2},closed+delay),/published/);
  apply('close',{slot:2},closed);
  assert.equal(run.demand().closedAt,closed);
  const proof={lpQuote:40n*SOL,lpTokens:RESERVES.liquidity,permanentlyLocked:true,
    authoritiesRevoked:true,finalized:true};
  assert.throws(()=>apply('activate',proof,closed+3600),/elapsed/);
  assert.equal(run.demand().status,'awaiting-pool');
  assert.equal(run.balance(one,closed+3600).refundable,0n);
  apply('activate',proof,closed+3599);
  assert.equal(run.demand().launchedAt,closed+3599);
});

test('over 10K addresses are deduplicated across cohorts without counting them as funded', t => {
  const { run, apply } = session(t);
  const entries = Array.from({ length: 10_001 }, (_, i) => entry(label(i + 1)));
  apply('import', { entries }, publishedAt);
  apply('import', { entries: [entry(one), entry(one), { ...entry(two), cohort: 'second' }] });
  const audited = run.audit();
  assert.equal(audited.eligibleCount, 10_001);
  assert.equal(audited.duplicateRows, 1);
  assert.equal(audited.latestIndex, null);
  assert.equal(audited.snapshotMs, null);
  assert.equal(run.demand().qualifying, 0);
  assert.equal(run.demand().current, 0n);
  assert.throws(() => apply('close', { slot: 2 }, noticeAt), /success conditions/);
});

test('only reviewed cohort imports grant admission, no default access from a Card, rank or flag', t => {
  const { run, apply } = session(t);
  assert.equal(run.admission(one).eligible, null);
  for (const kind of ['observe', 'snapshot', 'fund', 'public']) {
    assert.throws(() => apply(kind, {}), /Unknown sale event/);
  }
  assert.throws(() => apply('deposit', deposit), /curated/);
  apply('import', { entries: [entry(one), { ...entry(two), flags: ['timing-pattern'] }, entry(two)] });
  assert.equal(run.admission(two).eligible, false);
  apply('import', { entries: [entry(two)] });
  assert.throws(() => apply('deposit', { ...deposit, wallet: two }), /curated/);
  assert.throws(() => apply('deposit', { ...deposit, asset: label(77) }), /fields/);
  apply('deposit', deposit);
  const funded = run.audit();
  assert.throws(() => apply('import', { entries: [entry(label(88)), { ...entry(one), flags: ['new'] }] }), /Funded/);
  assert.deepEqual(run.audit(), funded);
  assert.equal(run.admission(label(88)).eligible, false);
  assert.equal(run.admission(one).funded, true);
  assert.equal(run.demand().cardCut, null);
});

test('review can clear holds without inventing admission or erasing protected deposits', t => {
  const { run, apply } = session(t);
  const screen = { wallets: [one, two], flags: ['timing-pattern'], hold: [one], evidence: 'audit' };
  const decision = { wallet: one, decision: 'clear', evidence: 'reviewed' };
  apply('screen', screen, publishedAt);
  apply('review', decision, publishedAt);
  assert.equal(run.admission(one).eligible, false);
  apply('import', { entries: [entry(one)] });
  apply('screen', screen);
  assert.throws(() => apply('deposit', deposit), /curated/);
  assert.throws(() => apply('review', { ...decision, evidence: '' }), /identifier/);
  apply('review', decision);
  apply('deposit', deposit);
  const audited = run.audit();
  assert.throws(() => apply('screen', screen), /Funded/);
  assert.throws(() => apply('review', { ...decision, decision: 'excluded' }), /unfunded/);
  assert.deepEqual(run.audit(), audited);
  assert.equal(run.demand().qualifying, 1);
});

test('rollback of invalid first funding, cumulative limits, version, time, slot and event replay', t => {
  const { run, apply, event } = session(t);
  const initial = event('import', { entries: [entry(one)] }, publishedAt);
  const receipt = run.observe(initial);
  assert.throws(() => apply('deposit', deposit, opensAt - 1), /Out-of-order/);
  assert.throws(() => apply('deposit', { ...deposit, amount: 1n }), /commitment/);
  assert.equal(run.version, 1);
  assert.equal(run.admission(one).funded, false);
  const first = event('deposit', deposit);
  const firstReceipt = run.observe(first);
  apply('import', { entries: [entry(one), entry(two)] });
  assert.equal(run.observe(first), firstReceipt);
  assert.equal(run.observe(initial), receipt);
  assert.throws(() => run.observe({ ...first, wallet: two }), /Conflicting/);
  assert.throws(() => run.observe({ ...first, saleId: 'other' }), /Wrong sale/);
  assert.throws(() => apply('deposit', { ...deposit, expectedVersion: 1 }), /version/);
  apply('deposit', { ...deposit, slot: 4, amount: 99n * SOL });
  assert.throws(() => apply('deposit', { ...deposit, slot: 4, amount: 1n }), /commitment/);
  assert.throws(() => apply('deposit', { ...deposit, wallet: two, slot: 3 }), /integer/);
  assert.throws(() => apply('close', { slot: 2 }, deadline), /integer/);
  apply('withdraw', { wallet: one, amount: 100n * SOL, expectedVersion: 0 }, deadline - 1);
  assert.equal(run.demand().current, 0n);
  assert.equal(run.demand().peak, 100n * SOL);
  assert.throws(() => apply('import', { entries: [entry(one)] }, deadline), /closed/);
  assert.throws(() => apply('deposit', { ...deposit, slot: 5 }, deadline), /closed/);
  apply('close', { slot: 5 }, deadline);
  assert.equal(run.demand().status, 'refunding');
  assert.equal(run.balance(one, deadline).refundable, 0n);
  assert.throws(() => run.privateSettlement(), /pending/);
});

test('early close needs a feasible capped raise, then freezes exact opening price and independent allocations', t => {
  const { run, apply, fund } = session(t, { mantissa: 10_000_000_001n, exponent: -8, rounded: true });
  fund(SOL / 10n);
  assert.equal(run.demand().qualifying, 40);
  assert.equal(run.demand().feasible, 4n * SOL);
  assert.throws(() => apply('close', { slot: 2 }, noticeAt), /success conditions/);
  apply('deposit', { wallet: one, slot: 2, amount: SOL }, noticeAt);
  const close = apply('close', { slot: 3 }, noticeAt);
  const cut = run.privateSettlement();
  assert.equal(cut.closeId, close.eventId);
  assert.equal(cut.accepted, 40n * SOL);
  assert.equal(cut.refund, SOL / 10n);
  assert.equal(run.terms.terms.mantissa, 10_000_000_001n);
  assert.ok(cut.allocations.every(row => row.eligible && row.accepted === SOL));
  cut.allocations[0].accepted = 1n;
  assert.equal(run.privateSettlement().allocations[0].accepted, SOL);
  assert.throws(() => apply('import', { entries: [entry(label(77))] }, noticeAt), /closed/);
  assert.throws(() => apply('withdraw', { wallet: one, amount: SOL }, noticeAt), /closed/);
  assert.equal(run.balance(one, noticeAt).pendingRefund, SOL / 10n);
  assert.equal(run.balance(one, noticeAt).refundable, 0n);
});

test('recovery requires all accepted quote and refunds exactly once after proof', t => {
  const { run, apply, event, fund } = session(t);
  fund(2n * SOL);
  apply('close', { slot: 2 }, noticeAt);
  const refund = event('refund', { wallet: one, amount: 2n * SOL }, noticeAt);
  assert.throws(() => run.observe(refund), /pending/);
  const proof = { recovered: 40n * SOL, noPool: true, finalized: true };
  for (const bad of [{ recovered: 39n * SOL }, { noPool: false }, { finalized: false }]) {
    assert.throws(() => apply('recover', { ...proof, ...bad }, noticeAt), /recovery/);
  }
  const recovery = event('recover', proof, noticeAt);
  const receipt = run.observe(recovery);
  assert.equal(run.balance(one, noticeAt).refundable, 2n * SOL);
  const returned = run.observe(refund);
  assert.equal(run.observe(refund), returned);
  assert.equal(run.observe(recovery), receipt);
  assert.throws(() => run.observe({ ...refund, eventId: 'new' }), /entitlement/);
  assert.throws(() => run.observe({ ...recovery, eventId: 'again' }), /recovery/);
  assert.throws(() => run.privateSettlement(), /pending/);
  run.dispose();
  assert.throws(() => run.observe(refund), /closed/);
});

test('three end-to-end examples conserve committed SOL and vest only on actual launch', () => {
  for (const [outcome, accepted, returned, recovered] of [
    ['launch', 40n, 1n, 0n], ['expiry', 0n, 40n, 0n], ['recover', 0n, 41n, 40n],
  ]) {
    const result = rehearseFounding(outcome);
    assert.equal(result.status, outcome === 'launch' ? 'launched' : 'refunding');
    assert.equal(result.admitted, 40);
    assert.equal(result.qualifying, outcome === 'expiry' ? 39 : 40);
    assert.equal(result.closedAt, outcome === 'expiry' ? deadline : noticeAt + DAY);
    assert.equal(result.accepted, accepted * SOL);
    assert.equal(result.returned, returned * SOL);
    assert.equal(result.recovered, recovered * SOL);
    assert.equal(result.claimed, outcome === 'launch' ? RESERVES.presale : 0n);
    assert.equal(result.executable, false);
  }
});

test('founding withdrawals retain chronological slots without gating exits on admission versions',t=>{
  const {run,apply,fund}=session(t);
  fund();
  const withdrawal={wallet:one,amount:SOL,expectedVersion:0};
  assert.throws(()=>apply('withdraw',{...withdrawal,slot:1},opensAt+1),/time/);
  apply('withdraw',{...withdrawal,slot:3},opensAt+1);
  assert.throws(()=>apply('deposit',{...deposit,slot:2},opensAt+1),/integer/);
  assert.throws(()=>apply('close',{slot:3},deadline),/time/);
  apply('close',{slot:4},deadline);
  assert.equal(run.demand().qualifying,39);
  assert.equal(run.balance(one,deadline).refundable,0n);
});
