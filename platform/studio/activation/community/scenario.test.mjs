import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SUPPLY,TOKEN,sum} from '../../economics.mjs';
import {launch} from '../../settlement/fixture.mjs';
import {label} from '../../operators/demo.mjs';
import {digest} from '../../access/validation.mjs';
import {campaign,priceTimes,vestedPin} from './scenario.mjs';
import {quotes} from './quotes.mjs';

function example() {
  const claims=[],mint=label(200),releasePin='c'.repeat(64);
  let total=0n;
  const allocation=RESERVES.presale/100n;
  function paid(i,elapsed,amount,claimed) {
    total+=amount;
    claims.push({wallet:label(i),at:launch+elapsed,amount:String(amount),claimed:String(claimed),
      distributionPaid:String(total),balance:String(RESERVES.presale-total),signature:'claim'+claims.length});
  }
  paid(1,1,1n,1n);
  paid(1,15*DAY,allocation/2n-1n,allocation/2n);
  for(let i=1;i<=100;i++) paid(i,30*DAY,i===1?allocation/2n:allocation,allocation);
  return {mint,releasePin,claims,reserveOwners:{cards:label(201),stake:label(202),earn:label(203)}};
}

test('full emission term uses only paid vested balances and preserves rounding after all three burns',()=>{
  const source=example(),pin=vestedPin(source);
  const result=campaign(source,pin);
  assert.equal(result.executable,false);
  assert.deepEqual(result,campaign(source,pin));
  assert.equal(result.steps.length,10);
  // Independently computed using the 305-day UTC interval and the sole
  // participant's one-week share of 80 / 10,000. A shifted award could still
  // satisfy conservation by decreasing the burn by the same amount.
  assert.equal(result.weeks,44);
  assert.equal(result.stakePaid,'2143292729204614');
  assert.equal(result.earnPaid,'9180327868852');
  assert.equal(result.roundingReserve,'0');
  assert.equal(result.burned,'197847526942926534');
  assert.equal(result.supply,'802152473057073466');
  const checks=result.steps.filter(s=>s.kind==='inspect');
  assert.deepEqual(checks.map(s=>BigInt(s.principal)),[1_000_000n*TOKEN,500_000n*TOKEN]);
  const burns=result.steps.filter(s=>s.kind==='burn');
  assert.equal(BigInt(burns[0].amount),RESERVES.cards);
  assert.equal(BigInt(burns[1].amount)+BigInt(result.stakePaid)+BigInt(result.roundingReserve),RESERVES.stake);
  assert.equal(BigInt(burns[2].amount)+BigInt(result.earnPaid),RESERVES.earn);
  assert.equal(sum(burns.map(s=>BigInt(s.amount)))+BigInt(result.supply),SUPPLY);
});

test('exiting one second before settlement invalidates Earn while principal and earned stake survive',()=>{
  const source=example();
  const result=campaign(source,vestedPin(source),{exitEarly:true});
  assert.equal(result.earnPaid,'0');
  assert.equal(result.weeks,44);
  assert.equal(result.stakePaid,'2143288934426229');
  assert.equal(result.supply,'802143288934426229');
  assert.equal(result.burned,'197856711065573771');
  assert.equal(result.roundingReserve,'0');
  assert.equal(result.steps.find(s=>s.category==='earn').amount,String(RESERVES.earn));
  assert.equal(result.steps.find(s=>s.kind==='claimStake').principal,'0');
  assert.equal(result.steps.some(s=>s.kind==='claimEarn'),false);
});

test('pinned named reserve owners cannot be swapped, reused or assigned to a depositor',()=>{
  const source=example(),pin=vestedPin(source);
  const {cards,stake,earn}=source.reserveOwners;
  assert.throws(()=>campaign({...source,reserveOwners:{cards,stake:earn,earn:stake}},pin),/Unreviewed/);
  for(const patch of [{cards:stake},{stake:label(1)},{earn:source.mint},{other:label(204)}]) {
    const bad={...source,reserveOwners:{...source.reserveOwners,...patch}};
    assert.throws(()=>campaign(bad,vestedPin(bad)));
  }
});

test('another sale, missing, repeated, inconsistent or out-of-order vesting observations cannot authorize the plan',()=>{
  const source=example(),pin=vestedPin(source);
  for(const patch of [{mint:label(201)},{releasePin:'b'.repeat(64)},{claims:source.claims.slice(1)}])
    assert.throws(()=>campaign({...source,...patch},pin),/Unreviewed/);
  for(const change of [{signature:'claim0'},{claimed:'3'},{at:launch},{at:launch+32*DAY},{balance:'1'}]) {
    const bad=example();
    Object.assign(bad.claims[1],change);
    assert.throws(()=>campaign(bad,vestedPin(bad)));
  }
});

test('the original pool and signed quote evidence are required at both campaign checkpoints',async()=>{
  const accounts={simulated:'unchanged pool and vault bytes'};
  const source=example();
  const original=vestedPin(source);
  source.market={pool:label(501),baseAtoms:'399666944213155704',quoteLamports:'120460000000',
    snapshotDigest:digest(accounts)};
  const pin=vestedPin(source);
  assert.notEqual(pin,original);
  assert.throws(()=>campaign(source,original),/Unreviewed/);
  assert.throws(()=>campaign(source,pin),/Missing reviewed price/);
  const preview=await quotes({source});
  for(const receipt of preview.receipts) {
    assert.equal(receipt.samples,11);
    assert.equal(receipt.twapQ128,'102561431493905818679532422678665');
    assert.equal(receipt.depthAtoms,'333333333333334');
  }
  const records=priceTimes.map((at,j)=>({
    at,slot:100*(j+1),window:Array.from({length:11},(_,i)=>({
      at:at-300+30*i,slot:100*(j+1)-10+i,accounts,
    })),
  }));
  const verified=await quotes({source,oracles:preview.oracles,records});
  assert.deepEqual(verified,preview);
  const result=campaign(source,pin,{prices:verified.prices});
  assert.equal(result.earnPaid,'9180327868852');
  for (const change of [
    r=>{r[0].window[1].accounts={simulated:'changed'};},
    r=>{r[1].window[1].slot=r[1].window[0].slot;},
    r=>{r[1].window[3].at++;},
    r=>{r[1].window.pop();},
    r=>{r.pop();},
  ]) {
    const copy=structuredClone(records);
    change(copy);
    await assert.rejects(quotes({source,oracles:preview.oracles,records:copy}));
  }
  await assert.rejects(quotes({source,oracles:[...preview.oracles].reverse(),records}));
});
