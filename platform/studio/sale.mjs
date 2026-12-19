// Deterministic rehearsal. Inputs are synthetic observations, never wallet instructions.
import {DAY, requireAmount, requireTime, vested} from './economics.mjs';
import {openingTerms, settle} from './presale.mjs';
import {canonicalJson} from '../security/canonical.mjs';
import {fields, integer} from './fields.mjs';
import participation from './participation-v3.json' with {type:'json'};

const openingWindow=participation.presale.recoveryMinutes*60;
const foundingDelay=participation.presale.targetHours*3600;

const transfer=['wallet','amount'];
const shapes=new Map([
  ['deposit',[transfer,['slot','asset']]],['withdraw',[transfer,['slot']]],['refund',[transfer]],['claim',[transfer]],
  ['close',[[],['slot']]],
  ['activate',[['lpQuote','lpTokens','permanentlyLocked','authoritiesRevoked','finalized']]],
  ['recover',[['recovered','noPool','finalized']]],
]);

function validate(event) {
  const shape=shapes.get(event.kind);
  check(shape,'Unknown sale event');
  const [required,options=[]]=shape;
  fields(event,['saleId','kind','eventId','at',...required],['expectedVersion',...options]);
  if (Object.hasOwn(event,'expectedVersion')) integer(event.expectedVersion);
  if (Object.hasOwn(event,'slot')) integer(event.slot,1);
  if (Object.hasOwn(event,'asset')) id(event.asset);
}

function check(ok, message) {
  if (!ok) throw Error(message);
}
function id(value) {
  check(typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value), 'Expected fixture identifier');
  return value;
}
function anniversary(start) {
  const d = new Date(start*1000), m = d.getUTCMonth();
  d.setUTCFullYear(d.getUTCFullYear()+1);
  if (d.getUTCMonth() !== m) d.setUTCDate(0);
  return requireTime(d.getTime()/1000);
}

// Chain custody and early settlement are unproved. This state machine tests
// the target policy. Every state, including "launched", is local-only.
export class Sale {
  #busy = false;
  #funds = new Map();

  #guard(run) {
    check(!this.#busy, 'Nested eligibility callback');
    this.#busy = true;
    try { return run(); } finally { this.#busy = false; }
  }
  #events = new Map();
  #claimed = new Map();
  #refunds = new Map();
  #config;
  #peak = 0n;
  #current = 0n;
  #last;
  #result;
  #beforeRecovery;
  #allocations=new Map();

  #recordSettlement(result) {
    const index=new Map(result.allocations.map(row=>[row.wallet,row]));
    this.#allocations=index;
    this.#result=result;
  }
  #launch = null;
  #closed = null;
  #closeId = null;
  #conflict = null;
  #status = 'open';

  constructor({saleId, opensAt, founding = false, usdMicrosPerSol, observedAt, noticeAt = null, mantissa, exponent, rounded}) {
    requireTime(opensAt);
    const terms = openingTerms(usdMicrosPerSol, observedAt, {mantissa,exponent,rounded});
    check(typeof founding === 'boolean' && observedAt <= opensAt && opensAt-observedAt <= DAY, 'Invalid opening');
    const deadline = founding ? anniversary(opensAt) : requireTime(opensAt + 2*DAY);
    if (noticeAt !== null) check(founding && requireTime(noticeAt) >= opensAt+foundingDelay && noticeAt < deadline,
      'Invalid announced early close');
    this.#config = Object.freeze({saleId:id(saleId), opensAt, founding, terms, deadline, noticeAt,
      target:founding ? opensAt+foundingDelay : deadline, executable:false});
    this.#last = opensAt;
  }
  get terms() { return this.#config; }

  // Only the founding operator authenticates the notice and pins its history.
  // Never let a close event supply a new target or move the hard cutoff.
  postpone(publishedAt,target) {
    this.#guard(()=>{
      const {founding,noticeAt,deadline}=this.#config;
      check(founding&&noticeAt!==null&&this.#status==='open'&&requireTime(publishedAt)>=this.#last&&
        requireTime(target)>noticeAt&&target>=publishedAt+participation.presale.noticeHours*3600&&
        target<deadline,'Invalid replacement notice');
      this.#config=Object.freeze({...this.#config,noticeAt:target});
      this.#last=publishedAt;
    });
  }

  #preview(lookup, freeze=false) {
    const entries=Array.from(this.#funds, ([wallet, committed]) => ({
      wallet, committed, eligible:committed ? lookup(wallet) : false,
    }));
    const result=settle(entries,this.#config.terms);
    if (!freeze) return result;
    const eligibility=new Map(entries.map(row=>[row.wallet,row.eligible]));
    for (const row of result.allocations) row.eligible=eligibility.get(row.wallet);
    return result;
  }

  // lookup must read one immutable, complete eligibility cut. No fallback to an old cut.
  demand(lookup) {
    const {accepted, feasible, refund, qualifying, markedPool, fdvNumerator, fdvDenominator} =
      this.#result ?? this.#guard(()=>this.#preview(lookup));
    const max = this.#config.terms.maxRaise;
    return {current:this.#current, peak:this.#peak, qualifying, feasible, accepted, refund, recovered:this.#result?.recovered ?? 0n,
      markedPool, fdvNumerator, fdvDenominator, demandBps:this.#current*10_000n/max,
      excessBps:this.#current > max ? (this.#current-max)*10_000n/max : 0n,
      status:this.#status, closedAt:this.#closed, launchedAt:this.#launch, executable:false};
  }

  #balance(wallet, at) {
    const row = this.#allocations.get(wallet);
    const tokens = row?.tokens ?? 0n;
    const claimed = this.#claimed.get(wallet) ?? 0n;
    const released = this.#launch === null ? 0n : vested(tokens,this.#launch,at);
    const refund = row?.refund ?? 0n;
    const returned = this.#refunds.get(wallet) ?? 0n;
    const pendingRefund=this.#status==='awaiting-pool'?refund:0n;
    return {tokens, released, claimed, claimable:this.#conflict?0n:released-claimed, refund, returned, pendingRefund,
      refundable:this.#conflict?0n:refund-returned-pendingRefund, executable:false};
  }

  // Private operator input for the independent arithmetic and launch checks.
  // Only an immutable pending cut is eligible. Never expose wallet rows via HTTP.
  privateSettlement() {
    check(this.#status==='awaiting-pool','Require a pending successful settlement');
    return this.#privateCut(this.#result);
  }

  // Rollback replaces live entitlements. Keep the original close for auditing
  // its conditional allocations without reopening the activation path.
  privateRefundCut() {
    check(this.#status==='refunding','Require a failed or recovered settlement');
    return this.#privateCut(this.#beforeRecovery??this.#result);
  }

  // A launched cut can be reconciled, never passed back for activation.
  privateLaunchedCut() {
    check(this.#status==='launched','Require a launched sale');
    return this.#privateCut(this.#result);
  }

  #privateCut({allocations,accepted,refund,lpTokens}) {
    return {closeId:this.#closeId,closedAt:this.#closed,accepted,refund,lpTokens,
      allocations:structuredClone(allocations)};
  }

  balance(wallet, at) {
    check(requireTime(at) >= this.#last, 'Historical cut requires replay');
    return this.#balance(id(wallet),at);
  }

  observe(event, lookup) {
    return this.#guard(()=>this.#observe(event,lookup));
  }

  #observe(event, lookup) {
    const {eventId, at, kind, wallet, amount} = event;
    const {saleId, terms, deadline, noticeAt} = this.#config;
    check(event.saleId === saleId, 'Wrong sale');
    validate(event);
    const encoded = {...event};
    for (const field of ['amount','lpQuote','lpTokens','recovered']) {
      if (Object.hasOwn(encoded,field)) encoded[field] = String(requireAmount(encoded[field]));
    }
    const body = canonicalJson(encoded);
    const prior = this.#events.get(id(eventId));
    if (prior) {
      // A contradictory close, public opening or principal recovery under
      // one settled ID freezes the cut. Keep both records for a fresh replay.
      if(prior.body!==body&&kind===prior.receipt.kind&&['close','activate','recover'].includes(kind)){
        this.#conflict??=Object.freeze({prior:prior.body,disputed:body});
        this.#status='disputed';
      }
      check(prior.body === body, 'Conflicting replay');
      return prior.receipt;
    }
    check(requireTime(at) >= this.#last, 'Out-of-order event');
    let delta = 0n;
    if (kind === 'deposit' || kind === 'withdraw') {
      check(this.#status === 'open' && at < deadline, 'Sale closed');
      const held = this.#funds.get(id(wallet)) ?? 0n;
      requireAmount(amount,true);
      if (kind === 'deposit') check(lookup(wallet) === true, 'Not eligible');
      delta = kind === 'deposit' ? amount : -amount;
      const next = held + delta;
      check(next === 0n || (next >= terms.minCommit && next <= terms.maxCommit), 'Invalid resulting commitment');
      this.#funds.set(wallet,next);
      this.#current += delta;
      if (this.#current > this.#peak) this.#peak = this.#current;
    } else if (kind === 'close') {
      check(this.#status === 'open', 'Already closed');
      const early = at < deadline;
      check(!early || at===noticeAt, 'Outside published close policy');
      const result = this.#preview(lookup,true);
      check(!early || result.success, 'Early success conditions unmet');
      this.#recordSettlement(result);
      this.#closed = at;
      this.#closeId = eventId;
      this.#status = result.success ? 'awaiting-pool' : 'refunding';
    } else if (kind === 'activate') {
      check(this.#status === 'awaiting-pool', 'Cannot activate');
      check(event.finalized === true && event.permanentlyLocked === true && event.authoritiesRevoked === true &&
        event.lpQuote === this.#result.lpQuote && event.lpTokens === this.#result.lpTokens,
        'Incomplete launch evidence');
      requireTime(at + 30*DAY);
      // The observation of a hard close can be late. That does not buy another hour.
      check(at < Math.min(this.#closed,deadline)+openingWindow,'Opening recovery window elapsed.');
      this.#launch = at;
      this.#status = 'launched';
    } else if (kind === 'recover') {
      check(this.#status === 'awaiting-pool' && event.finalized === true &&
        event.recovered === this.#result.accepted && event.noPool === true, 'Unproved recovery');
      // Keep the eligibility cut and feasible raise visible after recovery.
      const {feasible, qualifying, accepted} = this.#result;
      const refunds={...this.#preview(()=>false), feasible, qualifying, recovered:accepted};
      this.#beforeRecovery=this.#result;
      this.#recordSettlement(refunds);
      this.#status = 'refunding';
    } else if (kind === 'claim' || kind === 'refund') {
      // Refund excess only after confirmed launch or complete failure evidence.
      check(this.#status === 'launched' || this.#status === 'refunding', 'Settlement pending');
      const view = this.#balance(id(wallet),at);
      const claims = kind === 'claim';
      const ledger = claims ? this.#claimed : this.#refunds;
      check(requireAmount(amount,true) <= (claims ? view.claimable : view.refundable), 'Insufficient entitlement');
      ledger.set(wallet, (ledger.get(wallet) ?? 0n) + amount);
      delta = amount;
    } else throw Error('Unknown sale event');
    const receipt = Object.freeze({saleId,eventId,kind,at,delta,status:this.#status,executable:false});
    this.#events.set(eventId,{body, receipt});
    this.#last = at;
    return receipt;
  }
}
