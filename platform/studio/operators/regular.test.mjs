import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY, RESERVES, SOL, TOKEN } from '../economics.mjs';
import { RegularRehearsal } from './regular.mjs';
import { card, cut, entry, history, label, rehearse, terms } from './demo.mjs';

const start = terms.opensAt;
const deadline = start + 2 * DAY;
const owner = card.wallet, buyer = label(2), holder = label(3), other = label(4);
const first = { slot: 1, wallet: owner, amount: SOL, asset: card.asset };

function session(t, saleId = terms.saleId) {
  const run = new RegularRehearsal({ ...terms, saleId });
  t.after(() => run.dispose());
  let counter = 0;
  const event = (kind, data, at = start) => ({
    saleId, eventId: 'op' + counter++, expectedVersion: run.version, kind, at, ...data,
  });
  const apply = (...args) => run.observe(event(...args));
  const open = (cards = [card], histories = [history(holder)]) => {
    apply('observe', cut(1, cards));
    apply('snapshot', { slot: 1, histories, evidence: 'history' });
  };
  return { run, apply, event, open };
}

test('three regular round trips conserve net SOL and vest only on activation, including fresh replay', () => {
  for (const [outcome, status, qualifying, accepted, recovered, returned] of [
    ['launch', 'launched', 40, 40n, 0n, 1n],
    ['fail', 'refunding', 39, 0n, 0n, 40n],
    ['recover', 'refunding', 40, 0n, 40n, 41n],
  ]) {
    const result = rehearse(outcome);
    assert.equal(result.status, status);
    assert.equal(result.qualifying, qualifying);
    assert.equal(result.accepted, accepted * SOL);
    assert.equal(result.recovered, recovered * SOL);
    assert.equal(result.returned, returned * SOL);
    assert.equal(result.claimed, accepted ? RESERVES.presale : 0n);
    assert.equal(result.executable, false);
  }
});

test('curated-only sale reaches close with explicit zero inventory and zero registrations', t => {
  const { run, apply, event } = session(t);
  const zero = { complete: true, emptyAttested: true };
  const registry = { slot: 1, histories: [], evidence: 'empty-registry' };
  assert.throws(() => apply('observe', cut(1, [])), /attestation/);
  assert.throws(() => apply('observe', { ...cut(1, []), ...zero, complete: false }), /Incomplete/);
  assert.throws(() => apply('observe', { ...cut(1, [card]), ...zero }), /empty array/);
  apply('observe', { ...cut(1, []), ...zero });
  assert.throws(() => apply('snapshot', registry), /attestation/);
  assert.throws(() => apply('snapshot', { ...registry, emptyAttested: true }), /attestation/);
  assert.throws(() => apply('snapshot', { ...registry, ...zero, complete: false }), /Incomplete/);
  assert.throws(() => apply('snapshot', { ...registry, ...zero, histories: [history(holder)] }), /empty array/);
  apply('snapshot', { ...registry, ...zero });
  assert.equal(run.rank(holder), null);
  assert.equal(run.admission(owner).eligible, false);
  const wallets = Array.from({ length: 40 }, (_, i) => label(i + 20));
  apply('import', { entries: wallets.map(entry) });
  for (const wallet of wallets) apply('deposit', { wallet, amount: SOL, slot: 1 });
  assert.throws(() => apply('close', { slot: 1 }, deadline), /observation/);
  assert.throws(() => apply('observe', cut(2, []), deadline), /attestation/);
  const last = event('observe', { ...cut(2, []), ...zero }, deadline);
  const receipt = run.observe(last);
  apply('close', { slot: 2 }, deadline);
  assert.equal(run.observe(last), receipt);
  assert.equal(run.demand().qualifying, 40);
  assert.equal(run.privateSettlement().accepted, 40n * SOL);
  assert.equal(run.audit().eligibleCount, 40);
});

test('an empty opening still permits new mints and can never erase a previously seen asset', t => {
  const { run, apply } = session(t);
  apply('observe', { ...cut(1, []), emptyAttested: true });
  apply('snapshot', { slot: 1, histories: [history(holder)], evidence: 'history' });
  assert.equal(run.admission(holder).eligible, true);
  assert.throws(() => apply('observe', cut(2, [card]), start + 1), /historical Card/);
  const minted = { ...card, mintedAt: start + 1 };
  apply('observe', cut(2, [minted]), start + 1);
  apply('deposit', { ...first, slot: 2 }, start + 1);
  assert.throws(() => apply('observe', { ...cut(3, []), emptyAttested: true }, deadline), /Missing Card/);
  assert.equal(run.admission(owner).eligible, true);
  apply('observe', cut(3, [minted]), deadline);
  apply('close', { slot: 3 }, deadline);
  assert.equal(run.balance(owner, deadline).refundable, SOL);
});

test('first funding is atomic with Sale, including failed amount, stale version, and replay', t => {
  const { run, open, apply, event } = session(t);
  open();
  const initial = run.audit();
  const deposit = event('deposit', first);
  assert.throws(() => run.observe({ ...deposit, amount: 1n }), /commitment/);
  assert.throws(() => run.observe({ ...deposit, asset: label(888) }), /unused active Card/);
  assert.throws(() => run.observe({ ...deposit, slot: 2 }), /observation/);
  assert.throws(() => run.observe({ ...deposit, saleId: 'later' }), /Wrong sale/);
  assert.deepEqual(run.audit(), initial);
  assert.equal(run.admission(owner).funded, false);
  assert.equal(run.demand().current, 0n);
  apply('import', { entries: [entry(other)] });
  assert.throws(() => run.observe(deposit), /version/);
  deposit.expectedVersion = run.version;
  const receipt = run.observe(deposit);
  assert.equal(run.observe(deposit), receipt);
  assert.throws(() => run.observe({ ...deposit, amount: '1000000000' }), /Conflicting replay/);
  assert.throws(() => run.observe({ ...deposit, asset: label(99) }), /Conflicting replay/);
  assert.throws(() => run.observe({ ...deposit, kind: 'withdraw' }), /Conflicting replay/);
  assert.equal(run.audit().version, initial.version + 2);
  assert.equal(run.demand().current, SOL);
});

test('unused Card follows transfer, funded Card cannot be reused even after full withdrawal', t => {
  const { run, open, apply } = session(t);
  open();
  apply('observe', cut(2, [{ ...card, wallet: buyer }]), start + 1);
  assert.equal(run.admission(owner).eligible, false);
  assert.throws(() => apply('deposit', { ...first, slot: 2 }, start + 1), /eligibility/);
  apply('deposit', { ...first, slot: 2, wallet: buyer }, start + 1);
  apply('observe', cut(3, [card]), start + 2);
  assert.equal(run.admission(owner).eligible, false);
  assert.equal(run.admission(buyer).admitted, true);
  assert.equal(run.admission(buyer).eligible, false);
  assert.equal(run.demand().qualifying, 0);
  assert.throws(() => apply('deposit', { slot: 3, wallet: buyer, amount: SOL }, start + 2), /eligibility/);
  apply('withdraw', { wallet: buyer, amount: SOL, expectedVersion: 0 }, start + 3);
  assert.equal(run.demand().current, 0n);
  assert.throws(() => apply('deposit', { ...first, slot: 3 }, start + 3), /observation/);
  apply('observe', cut(4, [card]), start + 4);
  assert.throws(() => apply('deposit', { ...first, slot: 4 }, start + 4), /eligibility/);
  apply('observe', cut(5, [{ ...card, wallet: buyer }]), start + 5);
  assert.throws(() => apply('deposit', { ...first, slot: 5, wallet: buyer }, start + 5), /already bound/);
  apply('deposit', { slot: 5, wallet: buyer, amount: SOL }, start + 5);
  assert.equal(run.demand().qualifying, 1);
});

test('static holder route survives transfer of a used Card, multiple routes share a single cap', t => {
  const { run, open, apply } = session(t);
  const short = history(other);
  short.events.push({ atMs: start * 1000 - 1, walletUnits: String(9999n * TOKEN), stakedUnits: '0',
    unvestedUnits: String(TOKEN) });
  open([card], [history(owner), short]);
  assert.deepEqual(run.rank(owner), { rank: 1, score: 20 });
  assert.equal(run.rank(other), null);
  assert.equal(run.admission(other).eligible, false);
  assert.equal(run.audit().eligibleCount, 1);
  assert.throws(() => apply('snapshot', { slot: 1, histories: [history(other)], evidence: 'replace' }), /static/);
  apply('deposit', { ...first, amount: 100n * SOL });
  apply('observe', cut(2, [{ ...card, wallet: buyer }]), start + 1);
  assert.equal(run.admission(owner).eligible, true);
  assert.equal(run.admission(buyer).eligible, false);
  assert.throws(() => apply('deposit', { wallet: owner, slot: 2, amount: 1n }, start + 1), /commitment/);
  assert.equal(run.demand().qualifying, 1);
  assert.equal(run.demand().peak, 100n * SOL);
});

test('mid-sale expansion deduplicates, respects review, keeps funded protections and caps', t => {
  const { run, open, apply } = session(t);
  open();
  apply('deposit', first);
  apply('import', { entries: [entry(owner), entry(holder), entry(other), { ...entry(other), flags: ['review'] }] });
  assert.equal(run.admission(other).eligible, false);
  assert.throws(() => apply('review', { wallet: owner, decision: 'excluded', evidence: 'flag' }), /unfunded/);
  assert.throws(() => apply('deposit', { wallet: other, slot: 1, amount: SOL }), /eligibility/);
  apply('review', { wallet: other, decision: 'clear', evidence: 'manual' });
  apply('deposit', { wallet: other, slot: 1, amount: SOL });
  apply('deposit', { wallet: owner, slot: 1, amount: 99n * SOL });
  assert.throws(() => apply('deposit', { wallet: owner, slot: 1, amount: 1n }), /commitment/);
  assert.equal(run.audit().eligibleCount, 3);
  assert.equal(run.demand().current, 101n * SOL);
  assert.equal(run.demand().qualifying, 2);
});

test('one bound asset is revalidated at each cut, including Level changes and unrelated Cards', t => {
  const { run, open, apply } = session(t);
  const older = { ...card, launchIndex: 4, level: 2 };
  const second = { ...card, asset: label(777) };
  open([older, second]);
  apply('deposit', first);
  const inactive = { ...older, level: 1 };
  apply('observe', cut(2, [inactive, second]), start + 1);
  assert.equal(run.admission(owner).eligible, false);
  assert.throws(() => apply('deposit', { ...first, slot: 2, asset: second.asset }, start + 1), /eligibility/);
  apply('observe', cut(3, [older, { ...second, wallet: buyer }]), start + 2);
  apply('deposit', { ...first, wallet: buyer, asset: second.asset, slot: 3 }, start + 2);
  assert.equal(run.demand().qualifying, 2);
  assert.equal(run.demand().current, 2n * SOL);
});

test('missing and stale evidence block increases and close, cutoff freezes even on delayed settlement', t => {
  const { run, open, apply } = session(t);
  assert.equal(run.admission(owner).eligible, null);
  assert.throws(() => apply('deposit', first), /snapshot/);
  assert.throws(() => apply('observe', cut(1, [{ ...card, launchIndex: 6 }])), /integer/);
  open();
  apply('deposit', first);
  assert.throws(() => apply('observe', cut(1, [card])), /stale/);
  assert.throws(() => apply('observe', { ...cut(2, [card]), complete: false }), /Incomplete/);
  assert.throws(() => apply('observe', cut(2, [{ ...card, asset: label(1002) }])), /Missing Card/);
  assert.throws(() => apply('close', { slot: 1 }, deadline), /observation/);
  assert.throws(() => apply('import', { entries: [entry(buyer)] }, deadline), /window/);
  apply('observe', cut(2, [{ ...card, wallet: buyer }]), deadline);
  assert.throws(() => apply('close', { slot: 1 }, deadline), /observation/);
  assert.throws(() => apply('withdraw', { wallet: owner, amount: SOL }, deadline), /closed/);
  apply('close', { slot: 2 }, deadline + DAY);
  assert.equal(run.demand().qualifying, 0);
  assert.equal(run.balance(owner, deadline + DAY).refundable, SOL);
  assert.throws(() => apply('observe', cut(3, [card]), deadline + DAY), /closed/);
  apply('refund', { wallet: owner, amount: SOL }, deadline + DAY);
  assert.throws(() => apply('refund', { wallet: owner, amount: SOL }, deadline + DAY), /entitlement/);
});

test('failed attempt leaves the prior successful index intact and carries no commitment to another sale', t => {
  const failed = session(t);
  failed.open();
  failed.apply('deposit', first);
  const moved = { ...card, wallet: buyer };
  failed.apply('observe', cut(2, [moved]), deadline);
  failed.apply('close', { slot: 2 }, deadline);
  assert.equal(failed.run.admission(buyer).eligible, false);
  assert.equal(failed.run.balance(owner, deadline).refundable, SOL);

  const later = deadline + 30 * DAY;
  const next = new RegularRehearsal({ ...terms, saleId: 'next', opensAt: later, observedAt: later });
  t.after(() => next.dispose());
  assert.equal(next.demand().current, 0n);
  assert.equal(next.balance(owner, later).refundable, 0n);
  const event = (kind, data) => next.observe({ saleId: 'next', kind, at: later,
    eventId: kind, expectedVersion: next.version, ...data });
  event('observe', cut(3, [moved]));
  const transcript = { ...history(holder), throughMs: later * 1000 };
  event('snapshot', { slot: 3, histories: [transcript], evidence: 'new-history' });
  event('deposit', { ...first, wallet: buyer, slot: 3 });
  assert.equal(next.demand().qualifying, 1);
  assert.equal(next.audit().latestIndex, 5);
  assert.equal(failed.run.demand().qualifying, 0);
  assert.equal(failed.run.balance(owner, later).refundable, SOL);
});

test('complete opening evidence cannot be stranded or retroactively extended',t=>{
  const {run,apply}=session(t);
  apply('observe',cut(1,[card]));
  assert.throws(()=>apply('observe',cut(2,[card]),start+1),/opening snapshot/);
  apply('snapshot',{slot:1,histories:[history(holder)],evidence:'history'});
  const previous=run.version;
  const extra={...card,asset:label(1003),wallet:other};
  assert.throws(()=>apply('observe',cut(2,[card,extra]),start+1),/historical Card/);
  assert.equal(run.version,previous);
  apply('observe',cut(2,[card,{...extra,mintedAt:start}]),start+1);
  assert.equal(run.admission(other).eligible,true);
});

test('withdrawal order spans Card cuts without requiring a fresh cut or renewed eligibility',t=>{
  const {run,open,apply}=session(t);
  open();
  apply('deposit',first);
  apply('observe',cut(3,[{...card,wallet:buyer}]),start+1);
  const withdrawal={wallet:owner,amount:SOL,expectedVersion:0};
  assert.throws(()=>apply('withdraw',{...withdrawal,slot:2},start+1),/slot/);
  assert.throws(()=>apply('withdraw',{...withdrawal,slot:3},start+2),/time/);
  assert.equal(run.demand().current,SOL);
  apply('withdraw',{...withdrawal,slot:5},start+2);
  assert.equal(run.demand().current,0n);
  assert.throws(()=>apply('observe',cut(4,[card]),start+2),/slot/);
  assert.throws(()=>apply('observe',cut(5,[card]),start+3),/time/);
  apply('observe',cut(6,[card]),deadline);
  apply('close',{slot:6},deadline+1);
  assert.equal(run.privateHistory().funding[1].slot,5);
});
