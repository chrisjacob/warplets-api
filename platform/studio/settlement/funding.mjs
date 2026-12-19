// Private rehearsal. Build the pin on the independent observation log before
// reviewing the operator's copy. Neither source proves chain inclusion.
import {digest,fields,integer,requireInput as check,walletKey} from '../access/validation.mjs';
import {requireTime,requireAmount} from '../economics.mjs';
import {identifier,U64} from './format.mjs';

const common=['saleId','kind','eventId','at','slot'];
export function fundingBook(events,{saleId,opensAt,deadline,terms,noticeAt}) {
  check(Array.isArray(events) && events.at(-1)?.kind==='close','Missing final close');
  identifier(saleId);
  const balances=new Map(), ids=new Set();
  let lastAt=opensAt,lastSlot=0,gross=0n,withdrawn=0n,peak=0n;
  let head=digest(['10x.funding.v1',saleId]);
  for (const [index,event] of events.entries()) {
    const {eventId,kind,wallet,amount,slot,at,expectedVersion}=event;
    check(event.saleId===saleId && !ids.has(identifier(eventId)),'Wrong sale or duplicate funding event');
    ids.add(eventId);
    integer(slot,Math.max(1,lastSlot));
    check(requireTime(at)>=lastAt && (slot!==lastSlot || at===lastAt),'Funding time or slot mismatch');
    lastSlot=slot;
    lastAt=at;
    if (kind==='close') {
      fields(event,[...common,'expectedVersion']);
      integer(expectedVersion);
      check(index===events.length-1 && (at===noticeAt||at>=deadline),'Unexpected close');
      head=digest([head,event]);
      continue;
    }
    const deposit=kind==='deposit';
    check((deposit || kind==='withdraw') && at<deadline,'Invalid funding window or type');
    fields(event,[...common,'wallet','amount',...(deposit?['expectedVersion']:[])],deposit?['asset']:['expectedVersion']);
    if (deposit || Object.hasOwn(event,'expectedVersion')) integer(expectedVersion);
    if (Object.hasOwn(event,'asset')) walletKey(event.asset);
    check(requireAmount(amount,true)<=U64,'Invalid amount');
    const held=balances.get(walletKey(wallet))??0n;
    const next=held+(deposit?amount:-amount);
    check(next===0n || (next>=terms.minCommit && next<=terms.maxCommit),'Invalid intermediate commitment');
    balances.set(wallet,next);
    if (deposit) gross+=amount;
    else withdrawn+=amount;
    if (gross-withdrawn>peak) peak=gross-withdrawn;
    head=digest([head,{...event,amount:String(amount)}]);
  }
  return {fundingDigest:head,balances,gross,withdrawn,peak,close:events.at(-1)};
}

export function checkFunding(events,policy,cut,demand,version,expected) {
  const {fundingDigest,balances,gross,withdrawn,peak,close}=fundingBook(events,policy);
  check(fundingDigest===expected,'Unreviewed funding history');
  check(close.eventId===cut.closeId && close.at===cut.closedAt && close.expectedVersion===version &&
    demand.current===gross-withdrawn && demand.peak===peak && demand.current===cut.accepted+cut.refund,
    'Funding totals or cutoff mismatch');
  for (const {wallet,committed} of cut.allocations) {
    check(balances.get(wallet)===committed && balances.delete(wallet),'Funding balance mismatch');
  }
  check(!balances.size,'Omitted funding wallet');
  return {closedSlot:close.slot,transfers:events.length-1,gross:String(gross),withdrawn:String(withdrawn),peak:String(peak)};
}
