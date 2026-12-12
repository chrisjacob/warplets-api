import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {closedSale,launch} from './fixture.mjs';
import {reviewClose,reviewDistributions,reviewedBeneficiaries,reviewRefunds} from './clearance.mjs';
import {distributionDigest} from './distributions.mjs';

async function prepare(t,kind) {
  const {operator,opening,manifest,pins}=await closedSale(label(3000),kind);
  t.after(()=>operator.dispose());
  const original=operator.privateSettlement();
  const pending=await reviewClose(operator,opening,[manifest],pins);
  const capture=[];
  const commit=(kind,at,data)=>{
    const event={saleId:pins.saleId,eventId:'obs'+capture.length,kind,at,...data};
    const receipt=operator.observe(structuredClone(event));
    assert.equal(operator.observe(event),receipt);
    capture.push(event);
  };
  const pin=()=>distributionDigest(pins.fundingDigest,capture);
  const review=(asOf,options={},stream=[manifest],trusted=pins)=>
    reviewDistributions(operator,opening,stream,trusted,{
      asOf,closeDigest:pending.reviewDigest,distributionDigest:pin(),...options,
    });
  assert.throws(()=>operator.privateLaunchedCut(),/launched sale/);
  commit('activate',launch,{lpQuote:original.accepted,lpTokens:original.lpTokens,
    permanentlyLocked:true,authoritiesRevoked:true,finalized:true});
  assert.deepEqual(operator.privateLaunchedCut(),original);
  assert.deepEqual(operator.privateHistory().returns,[]);
  assert.throws(()=>reviewedBeneficiaries(operator,pending,pending.reviewDigest));
  await assert.rejects(reviewClose(operator,opening,[manifest],pins),/pending/);
  await assert.rejects(reviewRefunds(operator,opening,[manifest],pins,'0'.repeat(64)),/failed or recovered/);
  return {operator,pending,manifest,pins,commit,capture,pin,review,rows:original.allocations};
}

for (const kind of ['founding','regular']) {
  test(kind+' success reconciles exact excess and every vested payment against its reviewed close',async t=>{
    const {operator,review,commit,capture,pin,pending,rows}=await prepare(t,kind);
    const initial=await review(launch);
    assert.equal(initial.complete,false);
    assert.equal(initial.closeDigest,pending.reviewDigest);
    assert.equal(initial.accepted,String(120n*SOL));
    assert.equal(initial.refundable,String(970n*SOL));
    assert.equal(initial.unvested,String(RESERVES.presale));
    assert.equal(initial.claimable,'0');
    assert.equal(initial.simulation,true);
    for(const flag of ['chainVerified','custodyVerified','executable'])assert.equal(initial[flag],false);
    assert.throws(()=>reviewedBeneficiaries(operator,initial,initial.reviewDigest));
    const chosen=rows.find(r=>r.refund>0n);
    const {wallet,tokens}=chosen;
    const prior=pin();
    commit('refund',launch,{wallet,amount:1n});
    await assert.rejects(review(launch,{distributionDigest:prior}),/Unreviewed distribution/);
    const middle=launch+15*DAY;
    commit('claim',middle,{wallet,amount:tokens/2n});
    const half=await review(middle);
    assert.equal(half.returned,'1');
    assert.equal(half.claimed,String(tokens/2n));
    assert.equal(half.released,String(rows.reduce((n,r)=>n+r.tokens/2n,0n)));
    assert.equal(half.complete,false);
    assert.equal(half.distributionDigest,pin());
    assert.notEqual(initial.reviewDigest,half.reviewDigest);
    assert.equal((await review(middle+1)).distributionDigest,half.distributionDigest);
    assert.notEqual((await review(middle+1)).reviewDigest,half.reviewDigest);
    await assert.rejects(review(middle-1),/chronology/);
    assert.throws(()=>commit('claim',middle,{wallet,amount:1n}),/entitlement/);
    assert.throws(()=>commit('refund',middle,{wallet,amount:chosen.refund}),/entitlement/);
    const end=launch+30*DAY;
    for(const row of rows) {
      const excess=row.refund-(row.wallet===wallet?1n:0n);
      const unpaid=row.tokens-(row.wallet===wallet?tokens/2n:0n);
      if(excess) commit('refund',end,{wallet:row.wallet,amount:excess});
      if(unpaid) commit('claim',end,{wallet:row.wallet,amount:unpaid});
    }
    const final=await review(end);
    assert.equal(final.claims,101);
    assert.equal(final.refundPayments,11);
    assert.equal(final.complete,true);
    assert.equal(final.claimed,String(RESERVES.presale));
    assert.equal(final.returned,String(970n*SOL));
    for(const key of ['unvested','claimable','refundable']) assert.equal(final[key],'0');
    assert.equal(final.distributionDigest,pin());
    assert.deepEqual(await review(end),final);
    assert.deepEqual(operator.privateHistory().distributions,capture);
    assert.ok(!JSON.stringify(final).includes(wallet));
    assert.ok(Object.isFrozen(final));
  });
}

test('payment observations during a streamed review require a fresh review, even at the same second',async t=>{
  const {operator,review,rows,manifest,commit}=await prepare(t,'regular');
  const {wallet}=rows.find(row=>row.refund);
  async function* changed(){
    yield manifest.subarray(0,99);
    commit('refund',launch,{wallet,amount:1n});
    yield manifest.subarray(99);
  }
  await assert.rejects(review(launch,{},changed()),/Distribution history changed/);
  const confirmed=await review(launch);
  assert.equal(confirmed.returned,'1');
  operator.privateHistory().distributions[1].amount=2n;
  operator.privateLaunchedCut().allocations[0].refund=0n;
  assert.deepEqual(await review(launch),confirmed);
});

test('a new mint or mismatched review cannot reuse the original close receipt',async t=>{
  const {review,pins,manifest}=await prepare(t,'founding');
  await assert.rejects(review(launch,{closeDigest:'1'.repeat(64)}),/original successful close/);
  await assert.rejects(review(launch,{},[manifest],{...pins,mint:label(3001)}),/original successful close/);
  await assert.rejects(review(launch,{distributionDigest:'2'.repeat(64)}),/Unreviewed distribution/);
  await assert.rejects(review(launch,{},[manifest],{...pins,fundingDigest:'3'.repeat(64)}),/Unreviewed funding/);
  await assert.rejects(review(launch-1),/chronology/);
  await assert.rejects(review(undefined));
});
