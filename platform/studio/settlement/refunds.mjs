import {digest,fields,integer,requireInput as check,walletKey} from '../access/validation.mjs';
import {requireAmount,requireTime} from '../economics.mjs';
import {identifier,U64} from './format.mjs';

const common=['saleId','kind','eventId','at'];

// Compute separately from the submitted record using observations retained by
// the reviewer. Signatures, landing and actual escrow custody are external facts.
export function refundDigest(fundingDigest,events) {
  check(typeof fundingDigest==='string' && /^[a-f0-9]{64}$/.test(fundingDigest) &&
    Array.isArray(events),'Invalid refund evidence');
  let head=digest(['10x.refunds.v1',fundingDigest]);
  const ids=new Set();
  for (const [index,event] of events.entries()) {
    const {saleId,kind,eventId,at}=event;
    check(!ids.has(identifier(eventId)),'Duplicate refund observation');
    ids.add(eventId);
    identifier(saleId);
    requireTime(at);
    if (Object.hasOwn(event,'expectedVersion')) integer(event.expectedVersion);
    if (kind==='recover') {
      fields(event,[...common,'finalized','noPool','recovered'],['expectedVersion']);
      check(index===0 && event.finalized===true && event.noPool===true &&
        requireAmount(event.recovered,true)<=U64,'Invalid recovery observation');
      head=digest([head,{...event,recovered:String(event.recovered)}]);
    } else {
      fields(event,[...common,'wallet','amount'],['expectedVersion']);
      check(kind==='refund' && requireAmount(event.amount,true)<=U64,'Invalid refund observation');
      walletKey(event.wallet);
      head=digest([head,{...event,amount:String(event.amount)}]);
    }
  }
  return head;
}

// Reconcile each original wallet, even after losing eligibility or withdrawing
// every lamport before close. No conditional allocation survives a rollback.
export function checkRefunds(operator,cut,events,trusted,expected) {
  const {saleId,fundingDigest}=trusted;
  const head=refundDigest(fundingDigest,events);
  check(head===expected,'Unreviewed refund history');
  const demand=operator.demand();
  const total=cut.accepted+cut.refund;
  const recovered=events[0]?.kind==='recover'?events[0].recovered:0n;
  check(demand.status==='refunding' && demand.launchedAt===null && demand.accepted===0n &&
    demand.refund===total && recovered===cut.accepted && demand.recovered===recovered,
    'Incomplete recovery or unexpected release');
  const due=new Map(cut.allocations.map(row=>[row.wallet,row.committed]));
  let paid=0n,payments=0,asOf=cut.closedAt;
  for (const event of events) {
    check(event.saleId===saleId && event.at>=asOf,'Wrong refund sale or chronology');
    asOf=event.at;
    if (event.kind==='recover') continue;
    const remaining=due.get(event.wallet);
    check(remaining!==undefined && event.amount<=remaining,'Refund exceeds wallet entitlement');
    due.set(event.wallet,remaining-event.amount);
    paid+=event.amount;
    payments++;
  }
  let outstanding=0n,unpaidWallets=0;
  for (const {wallet,committed} of cut.allocations) {
    const remaining=due.get(wallet);
    const row=operator.balance(wallet,asOf);
    check(!row.tokens && !row.claimed && !row.released && !row.claimable && !row.pendingRefund &&
      row.refund===committed && row.returned===committed-remaining && row.refundable===remaining,
      'Refund balance mismatch');
    outstanding+=remaining;
    if (remaining) unpaidWallets++;
  }
  check(paid+outstanding===total,'Refund conservation failure');
  return {outcome:recovered?'recovered':'failed',asOf,refundDigest:head,recovered:String(recovered),
    total:String(total),payments,paid:String(paid),outstanding:String(outstanding),unpaidWallets,
    complete:outstanding===0n};
}
