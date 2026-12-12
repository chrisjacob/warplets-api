import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL,sum} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {digest} from '../access/validation.mjs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose,reviewedBeneficiaries} from '../settlement/clearance.mjs';
import {allocations} from '../vesting/allocations.mjs';
import {receiptDigest} from './evidence.mjs';
import {receipt,key} from './fixture.mjs';
import {rehearseRelease} from './rehearse.mjs';

async function setup(t) {
  const {operator,opening,manifest,pins}=await closedSale(receipt.mint);
  t.after(()=>operator.dispose());
  const review=await reviewClose(operator,opening,[manifest],pins);
  return {operator,review,reviewDigest:review.reviewDigest,activation:receipt,
    at:launch,receiptSha256:receiptDigest(receipt)};
}
test('reviewed close to pinned pool to activation-timed leaves and delayed claims',async t=>{
  const context=await setup(t);
  const {operator,review,reviewDigest}=context;
  const wallets=reviewedBeneficiaries(operator,review,reviewDigest);
  const buyer=label(100);
  assert.equal(operator.balance(buyer,launch).refundable,0n);
  assert.equal(operator.balance(buyer,launch).pendingRefund,97n*SOL);
  const summary=rehearseRelease(context);
  assert.ok(Object.isFrozen(summary));
  assert.equal(summary.simulation,true);
  for (const field of ['chainVerified','custodyVerified','executable']) assert.equal(summary[field],false);
  assert.ok(!JSON.stringify(summary).includes(buyer));
  assert.equal(summary.beneficiaries,100);
  assert.equal(summary.startsAt,launch);
  assert.equal(summary.endsAt,launch+30*DAY);
  assert.equal(summary.vestingAtoms,String(RESERVES.presale));
  assert.match(summary.planDigest,/^[a-f0-9]{64}$/);
  assert.throws(()=>rehearseRelease(context),/reviewed/);
  const total=(key,at)=>sum(wallets.map(wallet=>operator.balance(wallet,at)[key]));
  assert.equal(total('refundable',launch),970n*SOL);
  assert.equal(total('claimable',launch),0n);
  assert.equal(total('claimable',summary.endsAt),RESERVES.presale);
  const event={saleId:'regular',wallet:buyer,eventId:'refund',kind:'refund',at:launch,amount:97n*SOL};
  assert.equal(operator.observe(event),operator.observe({...event}));
  assert.equal(total('refundable',launch),873n*SOL);
  const half=operator.balance(buyer,launch+15*DAY);
  assert.equal(half.claimable*2n,half.tokens);
  const claim={...event,eventId:'vest',kind:'claim',at:launch+15*DAY,amount:half.claimable};
  operator.observe(claim);
  assert.equal(operator.balance(buyer,claim.at).claimable,0n);
  assert.throws(()=>operator.observe({...claim,eventId:'duplicate'}),/Insufficient/);
  assert.equal(operator.balance(buyer,launch+365*DAY).claimable,half.claimable);
});

test('a delayed witness or one shifted leaf blocks the forecast before the sale changes',async t=>{
  // Take an otherwise correct schedule from an independent synthetic run.
  const source=await setup(t);
  const wallets=reviewedBeneficiaries(source.operator,source.review,source.reviewDigest);
  rehearseRelease(source);
  const {start,end,rows:leaves}=allocations(source.operator,wallets);
  const forecast={start,end,leaves};
  const context=await setup(t);
  const {operator}=context;
  const reject=(candidate,at,reason)=>{
    // This witness is internally consistent, including the independent test
    // pin. The schedule, rather than a stale pin, must cause the rejection.
    const activation={...receipt,at};
    assert.throws(()=>rehearseRelease({...context,activation,at,
      receiptSha256:receiptDigest(activation),forecast:candidate}),reason);
    assert.equal(operator.demand().status,'awaiting-pool');
    assert.equal(operator.balance(wallets[0],at).claimable,0n);
  };
  for(const offset of [-1,1,60])reject(forecast,launch+offset,/interval differs/);
  reject({...forecast,end:end-1},launch,/interval differs/);
  reject({...forecast,leaves:[]},launch,/Missing/);
  for(const offset of [41,49]) {
    const changed=structuredClone(forecast);
    const last=changed.leaves.at(-1);
    const payload=Buffer.from(last.payload,'hex');
    payload.writeBigInt64LE(payload.readBigInt64LE(offset)-1n,offset);
    last.payload=payload.toString('hex');
    reject(changed,launch,/leaf differs/);
  }
  reject({...forecast,leaves:leaves.slice(1)},launch,/beneficiary count/);
  for (const changed of [
    {...leaves[0],wallet:leaves[1].wallet},
    {...leaves[0],tokens:leaves[0].tokens-1n},
    {...leaves[0],amount:String(leaves[0].tokens+1n)},
    {...leaves[0],payload:leaves[1].payload},
    leaves[1],
  ]) reject({...forecast,leaves:[changed,...leaves.slice(1)]},launch,/reviewed beneficiary/);
  const result=rehearseRelease({...context,forecast});
  assert.equal(result.startsAt,launch);
  assert.equal(result.endsAt,launch+30*DAY);
  assert.equal(result.planDigest,digest(['studio.vesting.simulation.v1',context.reviewDigest,
    context.receiptSha256,start,end,leaves.map(row=>row.payload)]));
  assert.equal(result.executable,false);
});

test('changed lock, timing, mint, evidence scope or independent pins cannot advance the sale',async t=>{
  const context=await setup(t);
  const {operator,review}=context;
  const invalid=patch=>{
    assert.throws(()=>rehearseRelease({...context,...patch}));
    assert.equal(operator.demand().status,'awaiting-pool');
  };
  for (const patch of [{createdAt:review.closedAt-1},{lpQuote:'119999999999'},
    {mint:key(20)},{saleId:'elsewhere'},{unlockedLiquidity:'1'},{chainVerified:true}]) {
    const activation={...receipt,...patch};
    invalid({activation,receiptSha256:receiptDigest(activation)});
  }
  invalid({at:launch+1});
  invalid({reviewDigest:'a'.repeat(64)});
  invalid({receiptSha256:'a'.repeat(64)});
  invalid({review:{...review}});
  operator.observe({saleId:'regular',eventId:'recover',kind:'recover',at:launch,
    finalized:true,noPool:true,recovered:120n*SOL});
  assert.throws(()=>rehearseRelease(context));
  assert.equal(operator.demand().status,'refunding');
  assert.equal(operator.demand().refund,1090n*SOL);
});

test('an early founding release requires the original notice and its own witnessed activation',async t=>{
  const {operator,opening,manifest,pins}=await closedSale(receipt.mint,'founding');
  t.after(()=>operator.dispose());
  const {noticeDigest,...incomplete}=pins;
  await assert.rejects(reviewClose(operator,opening,[manifest],incomplete),/fields/);
  await assert.rejects(reviewClose(operator,opening,[manifest],{...pins,noticeDigest:'0'.repeat(64)}),/notice/);
  const review=await reviewClose(operator,opening,[manifest],pins);
  assert.equal(review.noticeDigest,noticeDigest);
  assert.equal(review.closedAt,operator.terms.noticeAt);
  assert.ok(review.closedAt<operator.terms.deadline);
  assert.equal(review.saleId,'founding');
  const params={operator,review,reviewDigest:review.reviewDigest,at:launch};
  assert.throws(()=>rehearseRelease({...params,activation:receipt,receiptSha256:receiptDigest(receipt)}),/Wrong sale/);
  assert.equal(operator.demand().status,'awaiting-pool');
  // Schema fixture only. The VM path runs an independent capture for this sale.
  const activation={...receipt,saleId:'founding'};
  const result=rehearseRelease({...params,activation,receiptSha256:receiptDigest(activation)});
  assert.equal(result.acceptedLamports,String(120n*SOL));
  assert.equal(result.refundLamports,String(970n*SOL));
  assert.equal(result.startsAt,launch);
  assert.equal(result.beneficiaries,100);
  assert.equal(result.executable,false);
});
