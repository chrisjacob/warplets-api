import assert from 'node:assert/strict';
import test from 'node:test';
import {SOL,TOKEN} from '../../economics.mjs';
import {label} from '../demo.mjs';
import {buyer,fixture,nextBuyer,primary,secondary,seller} from './fixture.mjs';
import {retained} from './pins.mjs';
import {ownershipPins,replayRegular} from './review.mjs';

const find=(run,id)=>run.events.find(e=>e.eventId===id);
function after(run,id,...events) {
  const i=run.events.findIndex(e=>e.eventId===id);
  assert.ok(i>=0);
  run.events.splice(i+1,0,...events);
}

// Only for exercising operator checks after intentionally changing the
// trusted scenario. Never replace the original pins in recovery tests.
function approvedVariation(run) {
  const {history}=retained();
  return replayRegular(run,{history,ownership:ownershipPins(run,history)});
}

test('39 replayed holders, inactive pair, revival, unused transfer, single use, resale and withdrawal',()=>{
  const source=fixture(),pins=retained();
  const result=replayRegular(source,pins);
  assert.deepEqual(result,replayRegular(fixture(),retained()));
  assert.equal(result.latestIndex,2);
  assert.equal(result.holders,39);
  assert.deepEqual(result.checkpoints,[
    {eventId:'opening',active:0,total:2,qualifying:0},
    {eventId:'reactivated',active:1,total:2,qualifying:39},
    {eventId:'offered',active:1,total:2,qualifying:39},
    {eventId:'fortieth',qualifying:40},
    {eventId:'spent',active:1,total:2,qualifying:39},
    {eventId:'deadline',active:1,total:2,qualifying:39},
  ]);
  assert.equal(result.executable,false);
  assert.equal(result.demand.status,'refunding');
  assert.equal(result.demand.peak,41n*SOL);
  assert.equal(result.demand.current,40n*SOL);
  assert.equal(result.demand.accepted,0n);
  assert.equal(result.demand.refund,40n*SOL);
  assert.equal(result.transcriptSha256,pins.ownership.transcriptSha256);
  assert.deepEqual(source,fixture());
});

test('only the original Card returns, without a second funding, restoring 40 at the deadline',()=>{
  const source=fixture(true);
  const result=replayRegular(source,retained(true));
  assert.deepEqual(result,replayRegular(structuredClone(source),retained(true)));
  assert.equal(result.demand.status,'awaiting-pool');
  assert.equal(result.demand.qualifying,40);
  assert.equal(result.demand.accepted,40n*SOL);
  assert.equal(result.demand.refund,0n);
  assert.notEqual(result.accessDigest,replayRegular(fixture(),retained()).accessDigest);
  assert.throws(()=>replayRegular(source,retained()),/pin mismatch/);
});

test('consumed Card qualifies neither the buyer after loss nor the new owner at the next cut',()=>{
  for (const wallet of [buyer,nextBuyer]) {
    const run=fixture();
    after(run,'reduce',{...find(run,'reduce'),kind:'deposit',eventId:'ineligible',order:2,
      wallet,...(wallet===nextBuyer?{asset:primary}:{})});
    assert.throws(()=>approvedVariation(run),/continuing eligibility/);
  }
  // The original owner deposited with a static route while the Card was inactive.
  const run=fixture();
  after(run,'reduce',{...find(run,'reduce'),kind:'deposit',eventId:'static',order:2,wallet:seller});
  assert.equal(approvedVariation(run).demand.qualifying,39);
});

test('same-slot later ownership change invalidates funding even if the owner changes back',()=>{
  const run=fixture(),offered=find(run,'offered');
  const transfer={kind:'transfer',at:offered.at,slot:offered.slot,assetId:primary};
  after(run,'offered',
    {...transfer,eventId:'out',order:1,from:buyer,to:nextBuyer,version:3},
    {...transfer,eventId:'back',order:2,from:nextBuyer,to:buyer,version:4});
  find(run,'fortieth').order=3;
  find(run,'resold').order=4;
  find(run,'resold').version=5;
  assert.throws(()=>ownershipPins(run,retained().history),/Stale ownership cut/);
});

test('same-slot deadline resale blocks close until a new complete slot at the deadline',()=>{
  const run=fixture(true),deadline=find(run,'deadline');
  after(run,'deadline',{...find(run,'resold'),eventId:'final-resale',at:deadline.at,slot:deadline.slot,
    order:1,version:5});
  const close=find(run,'close');
  close.order=2;
  assert.throws(()=>ownershipPins(run,retained().history),/Stale ownership cut/);
  after(run,'final-resale',{...deadline,eventId:'fresh',slot:16});
  close.slot=16;
  const result=approvedVariation(run);
  assert.equal(result.demand.status,'refunding');
  assert.equal(result.demand.qualifying,39);
});

test('inventory commitments bind inactive rows, versioned receipt history and full transaction order',()=>{
  const pins=retained();
  for (const mutate of [
    x=>{x.ownership.cuts[0].count=1;},
    x=>{x.ownership.cuts[3].evidence=x.ownership.cuts[2].evidence;},
    x=>{x.ownership.cuts.pop();},
    x=>{x.ownership.transcriptSha256='0'.repeat(64);},
  ]) {
    const changed=structuredClone(pins);
    mutate(changed);
    assert.throws(()=>replayRegular(fixture(),changed),/pin mismatch/);
  }
  const run=fixture();
  const extra={...structuredClone(find(run,'mint-1')),eventId:'additional',assetId:label(5000),order:2};
  extra.draw.proofId='a'.repeat(64);
  after(run,'mint-1',extra);
  const full=ownershipPins(run,pins.history);
  assert.ok(full.cuts.every(cut=>cut.count===3));
  assert.throws(()=>replayRegular(run,pins),/pin mismatch/);
  assert.throws(()=>replayRegular(fixture(),{...pins,ownership:full}),/pin mismatch/);
  const shifted=fixture();
  find(shifted,'close').order++;
  assert.throws(()=>replayRegular(shifted,pins),/pin mismatch/);
  const changed=fixture();
  find(changed,'upgrade').draw.proofId='b'.repeat(64);
  assert.throws(()=>replayRegular(changed,pins),/pin mismatch/);
});

test('reject incomplete, authored or out-of-order observations and unsupported asset substitution',()=>{
  for(const mutate of [
    x=>{find(x,'reactivated').complete=false;},
    x=>{find(x,'offered').finalized=false;},
    x=>{find(x,'opening').cards=[];},
    x=>{find(x,'opening').slot=9;},
    x=>{find(x,'fortieth').order=0;},
    x=>{find(x,'resold').at++;},
    x=>{find(x,'resold').version=2;},
    x=>{find(x,'resold').eventId='fortieth';},
    x=>{x.events.pop();},
  ]) {
    const run=fixture();
    mutate(run);
    assert.throws(()=>ownershipPins(run,retained().history));
  }
  const wrong=fixture();
  find(wrong,'fortieth').asset=secondary;
  assert.throws(()=>approvedVariation(wrong),/unused active Card/);
});

test('holder and reward sources must independently agree with the pinned opening',()=>{
  const pins=retained();
  const changed=fixture();
  changed.holders.records[0].eventId='changed-transfer';
  assert.throws(()=>replayRegular(changed,pins),/transcript pin mismatch/);
  for(const id of ['credit-0','stake-2']) {
    const run=fixture();
    find(run,id).amount-=TOKEN;
    assert.throws(()=>ownershipPins(run,pins.history),/wallet or stake mismatch/);
  }
  const foreign=fixture();
  foreign.terms.saleId='other';
  assert.throws(()=>ownershipPins(foreign,pins.history),/another sale/);
});
