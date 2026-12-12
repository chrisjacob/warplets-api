// Private, local VM pipe. Accept only synthetic observations, never RPC requests.
// The VM establishes landing. Signature checks alone cannot establish finality.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {createRequire} from 'node:module';
import {encode58} from '../../server/base58.mjs';
import {digest,fields,walletKey} from '../access/validation.mjs';
import {closedSale,launch} from '../settlement/fixture.mjs';
import {reviewClose} from '../settlement/clearance.mjs';
import {allocations} from '../vesting/allocations.mjs';
import {buildPlan} from '../vesting/tree.mjs';
import {SOL,RESERVES} from '../economics.mjs';
import {activeBalances,inspectActivation} from './inspect.probe.mjs';
import {rehearseRelease} from './rehearse.mjs';
import {checkVestingClock} from './vesting-clock.mjs';
import {vestedPin} from './community/scenario.mjs';

const web3=createRequire(new URL('../meteora/package.json',import.meta.url))('@solana/web3.js');
const {SystemInstruction,Transaction}=web3;
const total=1090n*SOL;

export function movement(packet,from,to,payer,amount,seen) {
  assert.ok(typeof packet==='string' && packet.length<=1644);
  const wire=Buffer.from(packet,'base64');
  assert.ok(wire.length<=1232 && wire.toString('base64')===packet,'Invalid wire');
  const tx=Transaction.from(wire);
  assert.ok(tx.serialize().equals(wire) && tx.verifySignatures(),'Invalid signature');
  assert.equal(tx.instructions.length,1,'Unexpected transaction contents');
  assert.equal(tx.feePayer.toBase58(),payer,'Wrong payer');
  const signed=tx.signatures.map(s=>s.publicKey.toBase58()).sort();
  assert.deepEqual(signed,[...new Set([payer,from])].sort(),'Unexpected signers');
  const instruction=tx.instructions[0];
  assert.equal(instruction.keys.length,2);
  assert.equal(instruction.data.length,12);
  const transfer=SystemInstruction.decodeTransfer(instruction);
  assert.equal(transfer.fromPubkey.toBase58(),from,'Wrong source');
  assert.equal(transfer.toPubkey.toBase58(),to,'Wrong destination');
  assert.equal(transfer.lamports,amount,'Wrong amount');
  const signature=encode58(tx.signature);
  assert.ok(!seen.has(signature),'Duplicate transfer');
  seen.add(signature);
  return signature;
}

async function exercise(receive,send) {
  const {mint,creator,escrow,saleId,deposits,reserveOwners}=await receive();
  fields(reserveOwners,['cards','stake','earn']);
  const authorities=Object.values(reserveOwners).map(walletKey);
  assert.equal(deposits.length,100);
  const wallets=deposits.map(d=>walletKey(d.wallet));
  assert.equal(new Set([walletKey(mint),walletKey(creator),walletKey(escrow),...wallets,...authorities]).size,106);
  const signatures=new Set();
  for(const [i,{wallet,packet}] of deposits.entries())
    movement(packet,wallet,escrow,wallet,(i<10?100n:1n)*SOL,signatures);

  const {operator,opening,manifest,pins}=await closedSale(mint,saleId,wallets);
  try {
    const review=await reviewClose(operator,opening,[manifest],pins);
    const accepted=BigInt(review.quote);
    assert.equal(accepted,120n*SOL);
    assert.equal(operator.demand().current,total);
    assert.equal(BigInt(review.refunds)+accepted,total);
    const closePin=digest(['10x.cycle.v2',mint,creator,escrow,reserveOwners,review.reviewDigest,[...signatures]]);
    send({closePin,accepted:String(accepted),closedAt:review.closedAt});
    const result=await receive();
    assert.equal(result.closePin,closePin);
    let plan=null,market=null;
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
      operator.observe({saleId,kind:'recover',at:launch,eventId:'recovered',finalized:true,noPool:true,recovered:accepted});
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
      const receipt=operator.observe(event);
      assert.equal(operator.observe(event),receipt);
      assert.equal(receipt.sale.delta,amount);
    };
    for (const [i,row] of refunds.entries()) {
      const amount=BigInt(row.amount);
      const signature=movement(paid.refunds[i],escrow,row.wallet,creator,amount,signatures);
      observe(signature,'refund',launch,row.wallet,amount);
      returned+=amount;
    }
    assert.equal(returned,plan?total-accepted:total);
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
    send({saleId,outcome:result.outcome,deposits:deposits.length,refunds:refunds.length,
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
