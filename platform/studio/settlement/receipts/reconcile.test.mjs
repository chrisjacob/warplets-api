import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL} from '../../economics.mjs';
import {label} from '../../operators/demo.mjs';
import {withdrawalSale} from '../failure.mjs';
import {closedSale,launch} from '../fixture.mjs';
import {refundDigest} from '../refunds.mjs';
import {distributionDigest} from '../distributions.mjs';
import {reviewClose,reviewRefunds,reviewDistributions} from '../clearance.mjs';
import {receiptRoster} from './reconcile.mjs';

test('even the fully withdrawn wallet needs a row and the excluded owner gets exactly the net deposit',async t=>{
  const sale=await withdrawalSale();
  const {operator,wallets,owner,exit,pins,manifest,opening,deadline,funding}=sale;
  t.after(()=>operator.dispose());
  const events=[];
  const pin=entries=>refundDigest(pins.fundingDigest,entries);
  const review=()=>reviewRefunds(operator,opening,[manifest],pins,pin(events));
  const initial=await review();
  const input={...sale,initial,terms:operator.terms};
  const roster=await receiptRoster(input);
  await assert.rejects(receiptRoster({...input,wallets:wallets.filter(w=>w!==exit)}));
  await assert.rejects(receiptRoster({...input,wallets:wallets.map(w=>w===owner?exit:w)}));
  const replay=structuredClone(funding);
  replay[0].eventId='changed';
  await assert.rejects(receiptRoster({...input,funding:replay}),/funding history/);
  assert.throws(()=>roster.finish(initial,[]),/complete/);
  for(const wallet of wallets) {
    if(wallet===exit)continue;
    const event={kind:'refund',eventId:'r'+events.length,wallet,saleId:pins.saleId,at:deadline+1,amount:SOL};
    operator.observe(event);
    events.push(event);
  }
  const final=await review();
  const otherPins={...pins,mint:label(3001)};
  await assert.rejects(receiptRoster({...input,pins:otherPins}),/original review/);
  const other=await reviewRefunds(operator,opening,[manifest],otherPins,pin(events));
  assert.notEqual(other.reviewDigest,final.reviewDigest);
  assert.throws(()=>roster.finish(other,events),/corresponding outcome/);
  const done=roster.finish(final,events);
  assert.equal(done.wallets,41);
  assert.equal(done.observations,40);
  assert.equal(done.outcome,'failed');
  assert.equal(done.executable,false);
  assert.ok(!JSON.stringify(done).includes(owner));
  const changed=structuredClone(events);
  changed[0].wallet=exit;
  assert.throws(()=>roster.finish(final,changed),/Different payout history/);
  assert.throws(()=>roster.finish({...final,refundDigest:pin(changed)},changed),/exceeds individual receipt/);
  const reused=structuredClone(events);
  reused[0].eventId=funding[0].eventId;
  assert.throws(()=>roster.finish({...final,refundDigest:pin(reused)},reused),/Unexpected payment/);
  assert.deepEqual(roster.finish(final,events),done);
});

for(const rollback of [true,false])test('complete '+(rollback?'rollback':'launch')+' requires each wallet’s own entitlements',async t=>{
  const {operator,opening,manifest,pins,funding}=await closedSale();
  t.after(()=>operator.dispose());
  const initial=await reviewClose(operator,opening,[manifest],pins);
  const cut=operator.privateSettlement();
  const wallets=cut.allocations.map(row=>row.wallet).reverse();
  const roster=await receiptRoster({manifest,pins,wallets,initial,funding,terms:operator.terms});
  const events=[];
  function commit(kind,at,details){
    const event={saleId:pins.saleId,kind,at,eventId:'pay'+events.length,...details};
    operator.observe(event);
    events.push(event);
  }
  if(rollback)commit('recover',launch,{recovered:cut.accepted,noPool:true,finalized:true});
  else commit('activate',launch,{lpQuote:cut.accepted,lpTokens:RESERVES.liquidity,
    permanentlyLocked:true,authoritiesRevoked:true,finalized:true});
  for(const {wallet,committed,refund} of cut.allocations){
    const amount=rollback?committed:refund;
    if(amount)commit('refund',launch,{wallet,amount});
  }
  const end=launch+30*DAY;
  if(!rollback)for(const {wallet,tokens} of cut.allocations)commit('claim',end,{wallet,amount:tokens});
  const key=rollback?'refundDigest':'distributionDigest';
  const pin=rows=>(rollback?refundDigest:distributionDigest)(pins.fundingDigest,rows);
  const report=rollback?await reviewRefunds(operator,opening,[manifest],pins,pin(events)):
    await reviewDistributions(operator,opening,[manifest],pins,{
      closeDigest:initial.reviewDigest,distributionDigest:pin(events),asOf:end,
    });
  if(rollback) {
    const other=await reviewRefunds(operator,opening,[manifest],{...pins,mint:label(3001)},pin(events));
    assert.notEqual(other.reviewDigest,report.reviewDigest);
    assert.throws(()=>roster.finish(other,events),/corresponding outcome/);
  }
  const done=roster.finish(report,events);
  assert.equal(done.wallets,100);
  assert.equal(done.observations,rollback?100:110);
  assert.equal(done.outcome,rollback?'recovered':'launched');
  const changed=structuredClone(events);
  // Move just one unit between two buyers, preserving the overall total.
  changed.at(-1).amount-=1n;
  changed.at(-2).amount+=1n;
  assert.throws(()=>roster.finish(report,changed),/Different payout/);
  assert.throws(()=>roster.finish({...report,[key]:pin(changed)},changed),/exceeds individual receipt/);
  const missing=events.slice(0,-1);
  assert.throws(()=>roster.finish({...report,[key]:pin(missing)},missing),/Incomplete receipt payment/);
  assert.throws(()=>roster.finish({...report,manifestSha256:'a'.repeat(64)},events),/corresponding outcome/);
  assert.throws(()=>roster.finish({...report,outcome:'failed'},events),/corresponding outcome/);
  assert.throws(()=>roster.finish({...report},events),/original review/);
  assert.deepEqual(roster.finish(report,events),done);
});
