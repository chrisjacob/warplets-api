import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {reviewClose,reviewedBeneficiaries,reviewRefunds} from './clearance.mjs';
import {refundDigest,checkRefunds} from './refunds.mjs';
import {closedSale,launch,sha} from './fixture.mjs';
import {withdrawalSale} from './failure.mjs';
import {propose} from './propose.mjs';

function session(t,context) {
  const {operator,opening,pins,manifest}=context;
  t.after(()=>operator.dispose());
  const events=[];
  const commit=command=>{
    const event={saleId:pins.saleId,eventId:'return'+events.length,...command};
    const receipt=operator.observe(event);
    events.push(structuredClone(event));
    assert.equal(operator.observe(event),receipt);
  };
  const pin=()=>refundDigest(pins.fundingDigest,events);
  const review=(digest=pin())=>reviewRefunds(operator,opening,[manifest],pins,digest);
  return {...context,events,commit,pin,review};
}

for (const founding of [false,true]) {
  const sale=founding?'founding':'regular';
  test(sale+' failed close refunds every net lamport, including lost Card eligibility and a zero balance',async t=>{
    const {operator,opening,manifest,pins,deadline,exit,owner,wallets,review,commit,pin}=
      session(t,await withdrawalSale({founding}));
    const total=(founding?39n:40n)*SOL;
    const initial=await review(), stale=pin();
    assert.ok(Object.isFrozen(initial));
    assert.equal(initial.outcome,'failed');
    assert.equal(initial.qualified,39);
    assert.equal(initial.outstanding,String(total));
    assert.equal(initial.paid,'0');
    assert.equal(initial.complete,false);
    assert.equal(initial.unpaidWallets,wallets.length-1);
    assert.equal(initial.recovered,'0');
    assert.equal(initial.executable,false);
    assert.equal(initial.custodyVerified,false);
    assert.equal(initial.chainVerified,false);
    assert.ok(!JSON.stringify(initial).includes(wallets[0]));
    await assert.rejects(reviewClose(operator,opening,[manifest],pins),/pending/);
    assert.throws(()=>reviewedBeneficiaries(operator,initial,initial.reviewDigest));
    const payment=(wallet,amount)=>commit({kind:'refund',wallet,amount,at:deadline+1});
    assert.throws(()=>payment(exit,1n),/entitlement/);
    const first=owner??wallets[0];
    payment(first,1n);
    await assert.rejects(review(stale),/Unreviewed refund/);
    const partial=await review();
    assert.equal(partial.paid,'1');
    assert.equal(partial.outstanding,String(total-1n));
    assert.notEqual(partial.reviewDigest,initial.reviewDigest);
    assert.throws(()=>payment(first,SOL),/entitlement/);
    for (const wallet of wallets) if (wallet!==exit) payment(wallet,wallet===first?SOL-1n:SOL);
    assert.throws(()=>payment(first,1n),/entitlement/);
    const final=await review();
    assert.equal(final.complete,true);
    assert.equal(final.payments,wallets.length);
    assert.equal(final.unpaidWallets,0);
    assert.equal(final.outstanding,'0');
    assert.equal(final.paid,String(total));
    assert.deepEqual(await review(),final);
  });

  test(sale+' rollback preserves reviewed eligibility and unwinds both excess and conditional allocation',async t=>{
    const {operator,opening,manifest,pins,commit,review,events}=session(t,await closedSale(label(3000),sale));
    const original=operator.privateSettlement();
    const pending=await reviewClose(operator,opening,[manifest],pins);
    await assert.rejects(review(),/failed or recovered/);
    const recovery={kind:'recover',at:launch,finalized:true,noPool:true,recovered:120n*SOL};
    assert.throws(()=>commit({...recovery,recovered:recovery.recovered-1n}),/recovery/);
    commit(recovery);
    assert.deepEqual(operator.privateRefundCut(),original);
    operator.privateRefundCut().allocations[0].eligible=false;
    assert.deepEqual(operator.privateRefundCut(),original);
    assert.throws(()=>reviewedBeneficiaries(operator,pending,pending.reviewDigest));
    const report=await review();
    assert.equal(report.outcome,'recovered');
    assert.equal(report.recovered,String(120n*SOL));
    assert.equal(report.outstanding,String(1090n*SOL));
    assert.equal(report.qualified,100);
    assert.throws(()=>reviewedBeneficiaries(operator,report,report.reviewDigest));
    await assert.rejects(review(refundDigest(pins.fundingDigest,[])),/Unreviewed/);
    await assert.rejects(review(refundDigest(pins.fundingDigest,[{...events[0],eventId:'other'}])),/Unreviewed/);
    for(const {wallet,committed} of original.allocations) commit({kind:'refund',at:launch,wallet,amount:committed});
    const final=await review();
    assert.equal(final.paid,String(1090n*SOL));
    assert.equal(final.complete,true);
    assert.equal(final.payments,100);
  });
}

test('refund history, original eligibility, independent pins and asynchronous review must all agree',async t=>{
  const {operator,opening,deadline,pins,manifest,source,wallets,owner,commit,events,review,pin}=
    session(t,await withdrawalSale());
  const event={kind:'refund',wallet:owner,amount:1n,at:deadline};
  const stale=pin();
  async function* raced() { commit(event); yield manifest; }
  await assert.rejects(reviewRefunds(operator,opening,raced(),pins,stale),/history changed/);
  commit({...event,wallet:wallets[0]});
  await assert.rejects(reviewRefunds(operator,opening,[manifest],pins),/Unreviewed/);
  await assert.rejects(review(refundDigest(pins.fundingDigest,[...events].reverse())),/Unreviewed/);
  for (const key of ['fundingDigest','accessDigest','registrySha256','ledgerSha256']) {
    await assert.rejects(reviewRefunds(operator,opening,[manifest],{...pins,[key]:sha('wrong')},pin()));
  }
  const altered=source.replace(owner+'\t'+SOL+'\t0',owner+'\t'+SOL+'\t1');
  const tampered=Buffer.from(await propose([Buffer.from(altered)]));
  await assert.rejects(reviewRefunds(operator,opening,[tampered],{...pins,ledgerSha256:sha(altered)},pin()),/mismatch/);
  assert.throws(()=>refundDigest(pins.fundingDigest,[...events,events[0]]),/Duplicate/);
  // Even a freshly recomputed payment digest cannot overdraw or redirect a return.
  for(const patch of [{wallet:label(2222)},{amount:SOL+1n},{at:deadline-1},{wallet:wallets[3]}]) {
    const changed=[{...events[0],...patch},events[1]];
    assert.throws(()=>checkRefunds(operator,operator.privateRefundCut(),changed,pins,
      refundDigest(pins.fundingDigest,changed)),/Refund|chronology/);
  }
  assert.equal((await review()).paid,'2');
});

test('the same deposits and withdrawals succeed only when the 40th buyer keeps Card access',async t=>{
  const kept=session(t,await withdrawalSale({transferred:false}));
  const moved=session(t,await withdrawalSale());
  assert.deepEqual(kept.funding,moved.funding);
  assert.equal(kept.pins.fundingDigest,moved.pins.fundingDigest);
  assert.notEqual(kept.pins.accessDigest,moved.pins.accessDigest);
  assert.notEqual(kept.pins.ledgerSha256,moved.pins.ledgerSha256);
  const accepted=await reviewClose(kept.operator,kept.opening,[kept.manifest],kept.pins);
  assert.equal(accepted.qualified,40);
  assert.equal(accepted.quote,String(40n*SOL));
  assert.equal(accepted.refunds,'0');
  assert.equal(accepted.withdrawn,String(SOL+1n));
  assert.ok(reviewedBeneficiaries(kept.operator,accepted,accepted.reviewDigest).includes(kept.owner));
  assert.equal((await moved.review()).outstanding,String(40n*SOL));
  await assert.rejects(reviewClose(kept.operator,kept.opening,[kept.manifest],
    {...kept.pins,accessDigest:moved.pins.accessDigest}),/access history/);
});
