// Private, local VM pipe. Accept only synthetic observations, never RPC requests.
// The VM establishes landing. Signature checks alone cannot establish finality.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {movementBatch} from './movement.mjs';
export {movement} from './movement.mjs';
import {digest,fields,walletKey} from '../access/validation.mjs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose,reviewDistributions,reviewRefunds} from '../settlement/clearance.mjs';
import {distributionDigest} from '../settlement/distributions.mjs';
import {receiptRoster} from '../settlement/receipts/reconcile.mjs';
import {refundDigest} from '../settlement/refunds.mjs';
import {allocations} from '../vesting/allocations.mjs';
import {buildPlan} from '../vesting/tree.mjs';
import {SOL,RESERVES} from '../economics.mjs';
import {activeBalances,inspectActivation} from './inspect.probe.mjs';
import {rehearseRelease} from './rehearse.mjs';
import {checkVestingClock} from './vesting-clock.mjs';
import {vestedPin} from './community/scenario.mjs';

const total=1090n*SOL;

async function exercise(receive,send) {
  const {mint,creator,escrow,saleId,roster,deposits,depositPin,reserveOwners}=await receive();
  fields(reserveOwners,['cards','stake','earn']);
  const authorities=Object.values(reserveOwners).map(walletKey);
  assert.equal(deposits.length,100);
  const wallets=roster.map(walletKey);
  assert.equal(new Set([walletKey(mint),walletKey(creator),walletKey(escrow),...wallets,...authorities]).size,106);
  const signatures=new Set();
  const {operator,opening,manifest,pins,funding}=await closedSale(mint,saleId,wallets);
  try {
    movementBatch(funding.slice(0,-1),deposits,{escrow,sponsor:creator,pin:depositPin},signatures);
    const review=await reviewClose(operator,opening,[manifest],pins);
    const accepted=BigInt(review.quote);
    assert.equal(accepted,120n*SOL);
    assert.equal(operator.demand().current,total);
    assert.equal(BigInt(review.refunds)+accepted,total);
    const rosterCheck=await receiptRoster({manifest,pins,wallets,initial:review,funding,terms:operator.terms});
    const closePin=digest(['10x.cycle.v4',mint,creator,escrow,reserveOwners,review.reviewDigest,depositPin,rosterCheck.binding]);
    send({closePin,accepted:String(accepted),closedAt:review.closedAt});
    const result=await receive();
    assert.equal(result.closePin,closePin);
    const returns=[],distributions=[];
    const reviewPaid=asOf=>reviewDistributions(operator,opening,[manifest],pins,{
      closeDigest:review.reviewDigest,distributionDigest:distributionDigest(pins.fundingDigest,distributions),asOf,
    });
    const reconcile=()=>reviewRefunds(operator,opening,[manifest],pins,refundDigest(pins.fundingDigest,returns));
    let plan=null,market=null,refundReview;
    if(result.outcome==='activated') {
      // A v1 summary alone cannot distinguish an escrow-funded transaction
      // from a standalone activation. Replay the packet against this book.
      const {receipt,receiptSha256}=await inspectActivation(result.observation,{
        mint,creator,saleId,at:launch,createdAt:launch-10,lpQuote:review.quote,lpTokens:review.lpTokens,
        positionMint:result.receipt.positionMint,trader:result.receipt.trader,fundingFrom:escrow,
      });
      assert.deepEqual(result.receipt,receipt);
      assert.equal(result.receiptSha256,receiptSha256);
      if(saleId==='founding') {
        const {pool,tokenAVault,tokenBVault}=receipt;
        const {accounts}=result.observation.activation;
        const ids=[pool,tokenAVault,tokenBVault];
        market={pool,tokenAVault,tokenBVault,...activeBalances(accounts,pool),
          snapshotDigest:digest(Object.fromEntries(ids.map(id=>[id,accounts[id]])))};
      }
      const release=rehearseRelease({operator,review,reviewDigest:review.reviewDigest,
        activation:receipt,receiptSha256,at:launch});
      // Reconstruct the expected activation from the separately checked VM
      // receipt, before adding any signed refunds or vesting observations.
      distributions.push({saleId,kind:'activate',at:receipt.at,eventId:'simulatedPool',
        lpQuote:accepted,lpTokens:BigInt(review.lpTokens),permanentlyLocked:true,authoritiesRevoked:true,finalized:true});
      const schedule=allocations(operator,wallets);
      assert.equal(digest(['studio.vesting.simulation.v1',review.reviewDigest,receiptSha256,
        schedule.start,schedule.end,schedule.rows.map(r=>r.payload)]),release.planDigest);
      plan=buildPlan(schedule,review.closedAt,7);
      checkVestingClock(plan,receipt.at);
    } else {
      // The negative branch assumes the VM already checked complete rollback.
      assert.equal(result.outcome,'rolled-back');
      assert.equal(result.noPool,true);
      assert.equal(result.held,String(total));
      const recovery={saleId,kind:'recover',at:launch,eventId:'recovered',finalized:true,noPool:true,recovered:accepted};
      returns.push(recovery);
      operator.observe(recovery);
      const initial=await reconcile();
      assert.equal(initial.outcome,'recovered');
      assert.equal(initial.outstanding,result.held);
    }
    const refunds=[];
    for(const wallet of wallets) {
      const {refundable,claimable}=operator.balance(wallet,launch);
      assert.equal(claimable,0n);
      if(refundable)refunds.push({wallet,amount:String(refundable)});
    }
    const releasePin=digest([closePin,result.outcome,plan?.root??null,refunds,result.receiptSha256??null]);
    send({releasePin,plan,refunds});
    const paid=await receive();
    assert.equal(paid.releasePin,releasePin);
    assert.equal(paid.refunds.length,refunds.length);
    let returned=0n,distributed=0n,last=launch;
    const observe=(signature,kind,at,wallet,amount)=>{
      const event={saleId,eventId:digest([releasePin,signature]),kind,at,wallet,amount};
      if (plan) distributions.push(event);
      else returns.push(event);
      const receipt=operator.observe(event);
      assert.equal(operator.observe(event),receipt);
      assert.equal(receipt.sale.delta,amount);
    };
    const expected=refunds.map(({wallet,amount})=>({kind:'refund',wallet,amount:BigInt(amount),
      at:launch,slot:review.closedSlot+1}));
    const transfers=movementBatch(expected,paid.refunds,{escrow,sponsor:creator,pin:paid.refundPin},signatures);
    for (const [i,{wallet,amount}] of expected.entries()) {
      observe(transfers[i],'refund',launch,wallet,amount);
      returned+=amount;
    }
    assert.equal(returned,plan?total-accepted:total);
    if (!plan) {
      refundReview=await reconcile();
      assert.ok(refundReview.complete && refundReview.paid===result.held && refundReview.outstanding==='0');
    }
    let atLaunch,distributionReview;
    if (plan) {
      atLaunch=await reviewPaid(launch);
      assert.equal(atLaunch.returned,String(returned));
      assert.equal(atLaunch.refundable,'0');
      assert.equal(atLaunch.released,'0');
      assert.equal(atLaunch.complete,false);
    }
    for (const {signature,wallet,at,amount,claimed,distributionPaid,balance} of paid.claims) {
      // Eligibility continues after the last vesting second. Sale enforces
      // chronology and the remaining entitlement, with no extra claim cliff.
      assert.ok(plan && !signatures.has(signature) && at>=last);
      signatures.add(signature);
      observe(signature,'claim',at,wallet,BigInt(amount));
      distributed+=BigInt(amount);
      last=at;
      assert.equal(operator.balance(wallet,at).claimed,BigInt(claimed));
      assert.equal(distributed,BigInt(distributionPaid));
      assert.equal(distributed+BigInt(balance),RESERVES.presale);
    }
    assert.equal(distributed,plan?RESERVES.presale:0n);
    for (const wallet of wallets) {
      const row=operator.balance(wallet,last);
      assert.equal(row.refundable+row.pendingRefund+row.claimable,0n);
      assert.equal(row.claimed,row.tokens);
    }
    if(plan) {
      distributionReview=await reviewPaid(last);
      assert.ok(distributionReview.complete);
      assert.equal(distributionReview.claimed,String(distributed));
      assert.equal(distributionReview.claims,paid.claims.length);
      assert.equal(distributionReview.refundPayments,paid.refunds.length);
    }
    const allocationCheck=rosterCheck.finish(distributionReview??refundReview,plan?distributions:returns);
    const evidence=plan?digest(['10x.cycle.distributions.v2',releasePin,paid.refundPin,allocationCheck.binding,
      atLaunch.reviewDigest,distributionReview.reviewDigest]):
      digest(['10x.cycle.returns.v2',releasePin,paid.refundPin,refundReview.reviewDigest,allocationCheck.binding]);
    send({saleId,outcome:result.outcome,evidence,refundReview,distributionReview,allocationCheck,deposits:deposits.length,refunds:refunds.length,
      returned:String(returned),claims:paid.claims.length,distributed:String(distributed),
      ...(market?{market,vestedPin:vestedPin({mint,releasePin,market,reserveOwners,claims:paid.claims})}:{}),
      simulated:true,executable:false,custodyVerified:false});
  } finally {operator.dispose();}
}

if(import.meta.main) {
  const reader=createInterface({input:process.stdin,crlfDelay:Infinity});
  const lines=reader[Symbol.asyncIterator]();
  try {
    await exercise(async()=>{
      const {value,done}=await lines.next();
      assert.ok(!done && value.length<=256*1024,'Expected bounded local observation');
      return JSON.parse(value);
    },row=>process.stdout.write(JSON.stringify(row)+'\n'));
  } finally {reader.close();}
}
