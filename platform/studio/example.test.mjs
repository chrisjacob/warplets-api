import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studioExample } from './example.mjs';
import { SOL, TOKEN, DAY, SUPPLY } from './economics.mjs';
import { RewardBook } from './rewards/book.mjs';
import { EarnLedger, schedule } from './earn/cohort.mjs';
import { BurnJournal } from './burn/verify.mjs';

test('rehearse sale, release, upgrade, stake, transfer, assessment, claims and restoration from one history',()=>{
  const result=studioExample();
  assert.deepEqual(studioExample(),result);
  const {demand,review,timeline,card,audit}=result;
  assert.equal(demand.launchedAt,result.activation);
  assert.equal(demand.status,'launched');
  assert.equal(BigInt(demand.accepted),120n*SOL);
  assert.equal(BigInt(demand.refund),970n*SOL);
  assert.equal(demand.qualifying,100);
  assert.equal(card.levelAtSubmission,2);
  assert.equal(card.nextSubmissionLevel,1);
  assert.equal(card.prior,card.transferred);
  assert.equal(card.transferred,card.paid);
  assert.equal(audit.cardPaid,card.paid);
  assert.equal(card.remaining,'0');
  assert.equal(review.points,160);
  assert.equal(review.denominator,10000);
  assert.equal(review.submissions,1);
  const {paid,toBurn,accrued}=review.budgets[0];
  assert.equal(BigInt(paid)+BigInt(toBurn),BigInt(accrued));
  assert.equal(BigInt(paid),BigInt(accrued)*160n/10_000n);
  assert.equal(timeline[2].liquid,paid);
  assert.equal(BigInt(timeline[3].staked),60_000n*TOKEN);
  assert.equal(timeline[4].staked,'0');
  assert.equal(timeline[4].claimable,'0');
  assert.equal(BigInt(timeline[4].liquid),100_000n*TOKEN+BigInt(paid)+BigInt(audit.stakePaid));
  for(const item of timeline) {
    assert.equal(BigInt(item.founderStake),200_000n*TOKEN);
    assert.equal(BigInt(item.pool),BigInt(item.staked)+BigInt(item.founderStake));
  }
  assert.doesNotMatch(JSON.stringify(result),/wallet|authorId|fingerprint|secret|cohort|example\.com|https:/i);
  assert.equal(result.executable,false);
});

test('empty intervals from all three accounting streams reconcile to the signed local SPL receipts',()=>{
  const start=Date.UTC(2027,0,4)/1000;
  const book=new RewardBook();
  book.apply({kind:'open',id:'example',founding:false,priceLamports:SOL/10n,at:start,slot:1,order:1,eventId:'open'});
  book.apply({kind:'launch',id:'example',successful:true,at:start,slot:1,order:2,eventId:'launch'});
  const earn=new EarnLedger();
  earn.open({at:start,start,memes:[{id:'example',launch:start}]});
  const {reviewAt,qaAt,settleAt}=schedule(start);
  const {reviewDigest}=earn.review({at:reviewAt,operator:'qa',reason:'weekly',start,round:1,signals:[],results:[]});
  earn.approve({at:qaAt,operator:'qa',start,id:'empty',reviewDigest});
  earn.settle({start,at:settleAt,reviewDigest,proofs:[]});
  const obligations={
    cards:book.audit('example',start+DAY/2).cards.toBurn,
    stake:book.audit('example',start+DAY).stake.toBurn,
    earn:BigInt(earn.report(start).budgets[0].toBurn),
  };
  const rows=JSON.parse(readFileSync(new URL('./burn/synthetic.json',import.meta.url)));
  const burns=new BurnJournal();
  assert.deepEqual(rows.map(r=>r.plan.category),Object.keys(obligations));
  let supply=SUPPLY;
  for(const {plan,record} of rows) {
    const amount=obligations[plan.category];
    assert.throws(()=>burns.record({...plan,amount:amount+1n},record));
    const receipt=burns.record({...plan,amount},record);
    assert.equal(receipt.supplyBefore,supply);
    supply-=amount;
    assert.equal(receipt.supplyAfter,supply);
    assert.equal(receipt,burns.record({...plan,amount},record));
    assert.equal(burns.total(plan.category,plan.mint),amount);
  }
});
