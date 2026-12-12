import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL,sum} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose,reviewedBeneficiaries} from '../settlement/clearance.mjs';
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
