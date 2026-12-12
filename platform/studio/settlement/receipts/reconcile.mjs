// A second, private comparison in the small offline VM scenarios. Inputs are
// supplied by the existing movement, activation and distribution reviewers.
// A matching row alone cannot validate signing, timing or external finality.
import {randomBytes} from 'node:crypto';
import {check} from '../format.mjs';
import {requireReview} from '../clearance.mjs';
import {fundingBook} from '../funding.mjs';
import {refundDigest} from '../refunds.mjs';
import {distributionDigest} from '../distributions.mjs';
import {checkReceipt,hash,pin} from './check.mjs';
import {maxBatch,reviewBatch,reviewReceipt} from './review.mjs';

export async function receiptRoster({manifest,pins,wallets,initial,funding,terms}) {
  check(Array.isArray(wallets)&&wallets.length>=1&&wallets.length<=maxBatch,'Expected small VM roster');
  const trusted=structuredClone(pins);
  requireReview(initial,trusted);
  const roster=wallets.slice();
  const source={ledgerSha256:pins.ledgerSha256,manifestSha256:initial.manifestSha256,seed:randomBytes(32)};
  const {saleId:sale,closeId:cut,fundingDigest}=pins;
  const closeReview=pin(initial.reviewDigest);
  const closeDigest=initial.outcome==='failed'?pin(initial.closeDigest):closeReview;
  check(initial.saleId===sale&&initial.closeId===cut&&initial.fundingDigest===fundingDigest&&
    initial.executable===false&&initial.simulation===true,'Unrelated initial review');
  const book=fundingBook(funding,terms);
  check(book.fundingDigest===fundingDigest&&book.close.eventId===cut&&book.balances.size===roster.length,
    'Unrelated funding history');
  const ids=new Set(funding.map(event=>event.eventId));
  let summary,proofs;
  try {
    summary=await reviewReceipt([manifest],source);
    check(summary.count===roster.length&&summary.sale===sale&&summary.cut===cut&&
      (summary.success?initial.outcome===undefined:initial.outcome==='failed'),'Wrong original close');
    proofs=await reviewBatch([manifest],{...source,root:summary.root},roster);
  } finally {source.seed.fill(0);}

  const rows=roster.map((wallet,index)=>{
    const row=checkReceipt(proofs[index],{...summary,wallet});
    check(book.balances.get(wallet)===BigInt(row.committed),'Receipt differs from net funding');
    return row;
  });
  // Keep the root with the close, before seeing the pool outcome.
  const binding=hash('vm-close',summary.root,closeReview);
  function finish(final,events) {
    const launched=final.outcome==='launched';
    check(final.complete===true&&final.executable===false&&final.simulation===true&&
      final.saleId===sale&&final.closeId===cut&&final.manifestSha256===source.manifestSha256&&
      final.closeDigest===closeDigest&&(launched||final.fundingDigest===fundingDigest)&&
      (summary.success?(launched||final.outcome==='recovered'):final.outcome==='failed'),
      'Require a complete corresponding outcome');
    const paymentPin=launched?distributionDigest(fundingDigest,events):refundDigest(fundingDigest,events);
    check(paymentPin===(launched?final.distributionDigest:final.refundDigest),'Different payout history');
    const seen=new Set(ids);
    const payments=final.outcome==='failed'?events:events.slice(1);
    if(final.outcome!=='failed') {
      const first=events[0];
      check(first.saleId===sale&&!seen.has(first.eventId)&&first.kind===(launched?'activate':'recover'),
        'Unexpected outcome observation');
      seen.add(first.eventId);
    }
    const remaining=new Map(rows.map(row=>[row.wallet,{
      refund:BigInt(launched?row.refund:row.committed),claim:launched?BigInt(row.tokens):0n,
    }]));
    for(const payment of payments) {
      check(payment.saleId===sale&&!seen.has(payment.eventId)&&remaining.has(payment.wallet),
        'Unexpected payment observation');
      seen.add(payment.eventId);
      const {wallet,amount,kind}=payment;
      check(kind==='refund'||kind==='claim','Unexpected payment type');
      const due=remaining.get(wallet);
      check(amount<=due[kind],'Payment exceeds individual receipt');
      due[kind]-=amount;
    }
    for(const due of remaining.values())check(!due.refund&&!due.claim,'Incomplete receipt payment');
    requireReview(final,trusted);
    return Object.freeze({wallets:rows.length,observations:payments.length,outcome:final.outcome,
      binding:hash('vm-complete',binding,pin(final.reviewDigest),paymentPin),simulation:true,
      executable:false,chainVerified:false,custodyVerified:false});
  }
  return Object.freeze({binding,finish});
}
