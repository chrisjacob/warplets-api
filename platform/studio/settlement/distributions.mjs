// Private arithmetic rehearsal. A retained digest authenticates a transcript
// against its observer's copy. It cannot establish landing, custody or release.
import {digest,fields,integer,requireInput as check,walletKey} from '../access/validation.mjs';
import {DAY,RESERVES,requireAmount,requireTime} from '../economics.mjs';
import {TOKEN_CAP} from '../presale.mjs';
import {identifier,U64} from './format.mjs';

const common=['saleId','kind','eventId','at'];
const period=30*DAY;
const units=value=>requireAmount(value,true)<=U64;
const vestedAt=(tokens,elapsed)=>tokens*BigInt(Math.min(elapsed,period))/BigInt(period);

export function distributionDigest(fundingDigest,events) {
  check(typeof fundingDigest==='string' && /^[a-f0-9]{64}$/.test(fundingDigest) &&
    Array.isArray(events) && events[0]?.kind==='activate','Expected funding pin and activation first');
  let head=digest(['10x.distributions.v1',fundingDigest]);
  const ids=new Set();
  for (const [index,event] of events.entries()) {
    const {saleId,kind,eventId,at}=event;
    identifier(saleId);
    check(!ids.has(identifier(eventId)),'Duplicate distribution observation');
    ids.add(eventId);
    requireTime(at);
    if (Object.hasOwn(event,'expectedVersion')) integer(event.expectedVersion);
    if (index===0) {
      fields(event,[...common,'lpQuote','lpTokens','permanentlyLocked','authoritiesRevoked','finalized'],
        ['expectedVersion']);
      check(event.permanentlyLocked===true && event.authoritiesRevoked===true && event.finalized===true &&
        units(event.lpQuote) && units(event.lpTokens),'Invalid activation observation');
      head=digest([head,{...event,lpQuote:String(event.lpQuote),lpTokens:String(event.lpTokens)}]);
    } else {
      fields(event,[...common,'wallet','amount'],['expectedVersion']);
      check((kind==='claim' || kind==='refund') && units(event.amount),'Invalid distribution observation');
      walletKey(event.wallet);
      head=digest([head,{...event,amount:String(event.amount)}]);
    }
  }
  return head;
}

// Recheck the frozen cut at the two downstream boundaries, before a vesting
// snapshot or payment reconciliation. The separate manifest review still
// has to prove the quote allocation, eligibility and maximal feasible raise.
export function launchedEntitlements(cut,demand,deadline=cut.closedAt) {
  check(demand.closedAt===cut.closedAt && demand.status==='launched' && demand.recovered===0n &&
    demand.accepted===cut.accepted && demand.feasible===cut.accepted &&
    demand.refund===cut.refund && demand.current===cut.accepted+cut.refund &&
    requireAmount(cut.accepted,true)<=U64 && cut.lpTokens===RESERVES.liquidity,
    'Launch or settlement mismatch');
  const launchedAt=requireTime(demand.launchedAt);
  requireTime(launchedAt+period);
  check(launchedAt>=requireTime(cut.closedAt) &&
    launchedAt<Math.min(cut.closedAt,requireTime(deadline))+3600,'Invalid distribution chronology or expiry');

  const balances=new Map();
  let accepted=0n,tokens=0n,refunds=0n,qualified=0;
  let highest,lowest;
  for (const row of cut.allocations) {
    const {wallet,committed,eligible}=row;
    check(!balances.has(walletKey(wallet)) && typeof eligible==='boolean' &&
      requireAmount(row.accepted)+requireAmount(row.refund)===requireAmount(committed) &&
      (eligible || row.accepted===0n) && (row.accepted>0n || row.tokens===0n),'Invalid allocation');
    if (eligible && committed) qualified++;
    accepted+=row.accepted;
    tokens+=requireAmount(row.tokens);
    refunds+=row.refund;
    const share=row.accepted*RESERVES.presale;
    check(row.tokens<=TOKEN_CAP && share<=TOKEN_CAP*cut.accepted,'Wallet above allocation cap');
    // Error in whole base units scaled by total accepted lamports. A rounded
    // winner has positive error, a loser negative. With conservation, largest
    // remainders imply the errors span at most one unit. At exactly one unit
    // the fractional quotas tie and every winner must precede every loser.
    const error=row.tokens*cut.accepted-share;
    if(!highest||error>highest.error||(error===highest.error&&wallet>highest.wallet))highest={wallet,error};
    if(!lowest||error<lowest.error||(error===lowest.error&&wallet<lowest.wallet))lowest={wallet,error};
    balances.set(wallet,{tokens:row.tokens,refund:row.refund,claimed:0n,returned:0n});
  }
  check(qualified===demand.qualifying && accepted===cut.accepted && refunds===cut.refund &&
    tokens===RESERVES.presale,'Allocation totals mismatch');
  const spread=highest.error-lowest.error;
  check(spread<accepted || (spread===accepted && highest.wallet<lowest.wallet),'Token remainder order mismatch');
  return balances;
}

// Reconstruct disbursements at each event, then compare every wallet at one cut.
export function checkDistributions(operator,cut,events,trusted,expectedDigest,asOf) {
  const head=distributionDigest(trusted.fundingDigest,events);
  check(head===expectedDigest,'Unreviewed distribution history');
  requireTime(asOf);
  const {at:launchedAt,lpQuote,lpTokens}=events[0];
  const demand=operator.demand();
  check(trusted.closeId===cut.closeId && demand.launchedAt===launchedAt &&
    lpQuote===cut.accepted && lpTokens===cut.lpTokens,'Launch or settlement mismatch');
  const balances=launchedEntitlements(cut,demand,operator.terms?.deadline);
  const {accepted,refund:refunds}=cut,tokens=RESERVES.presale;

  let last=requireTime(cut.closedAt),claimed=0n,returned=0n,claims=0,refundPayments=0;
  for (const event of events) {
    check(event.saleId===trusted.saleId && event.eventId!==cut.closeId &&
      event.at>=last && event.at<=asOf,'Wrong distribution sale, ID or chronology');
    last=event.at;
    if (event.kind==='activate') continue;
    const balance=balances.get(event.wallet);
    check(balance,'Unknown distribution wallet');
    if (event.kind==='refund') {
      balance.returned+=event.amount;
      check(balance.returned<=balance.refund,'Refund exceeds wallet excess');
      returned+=event.amount;
      refundPayments++;
    } else {
      balance.claimed+=event.amount;
      check(balance.claimed<=vestedAt(balance.tokens,event.at-launchedAt),'Claim exceeds vested entitlement');
      claimed+=event.amount;
      claims++;
    }
  }

  let released=0n,claimable=0n,refundable=0n;
  for (const [wallet,balance] of balances) {
    const row=operator.balance(wallet,asOf);
    const vested=vestedAt(balance.tokens,asOf-launchedAt);
    check(row.tokens===balance.tokens && row.released===vested && row.claimed===balance.claimed &&
      row.claimable===vested-balance.claimed && row.pendingRefund===0n &&
      row.refund===balance.refund && row.returned===balance.returned &&
      row.refundable===balance.refund-balance.returned,'Distribution balance mismatch');
    released+=vested;
    claimable+=row.claimable;
    refundable+=row.refundable;
  }
  check(released===claimed+claimable && returned+refundable===refunds,'Distribution conservation failure');
  return {outcome:'launched',launchedAt,asOf,distributionDigest:head,accepted:String(accepted),
    tokens:String(tokens),released:String(released),claimed:String(claimed),claimable:String(claimable),
    unvested:String(tokens-released),refunds:String(refunds),returned:String(returned),refundable:String(refundable),
    claims,refundPayments,complete:claimed===tokens && returned===refunds};
}
