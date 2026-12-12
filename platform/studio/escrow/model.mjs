// Gate 2 design lab only. No accounts, RPC, external keys or transaction builder.
// The environment stands in for authenticated events. Only its public facet
// models permissionless calls. A real program must enforce every boundary.
import {DAY,RESERVES,requireTime,vested} from '../economics.mjs';
import {fields,integer,requireInput as check} from '../fields.mjs';
import {openingTerms} from '../presale.mjs';
import {cardWeight} from '../cards/cards.mjs';
import {identifier} from '../settlement/format.mjs';
import {accumulate,allocation,begin,certify,clearsMinimum,coverage,prepare,units} from './certificate.mjs';

export const batchLimit=16;
const scope={simulation:true,chainVerified:false,custodyVerified:false,executable:false};

function anniversary(at) {
  const date=new Date(at*1000),month=date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear()+1);
  if(date.getUTCMonth()!==month)date.setUTCDate(0);
  return requireTime(date.getTime()/1000);
}

function schedule(config) {
  fields(config,['saleId','mint','pool','opensAt','reference','earliestActivation','graceSeconds'],['founding','noticeAt']);
  const {saleId,mint,pool,opensAt,reference,earliestActivation,graceSeconds,founding=false,noticeAt=null}=config;
  identifier(saleId);
  check(identifier(mint)!==identifier(pool),'Conflicting mint and pool');
  requireTime(opensAt);
  integer(graceSeconds,1);
  check(typeof founding==='boolean','Expected sale type');
  const deadline=founding?anniversary(opensAt):requireTime(opensAt+2*DAY);
  check(requireTime(earliestActivation)>=(founding?opensAt:deadline),'Opening precedes sale');
  requireTime(Math.max(deadline,earliestActivation)+graceSeconds+30*DAY);
  check(noticeAt===null||(founding&&requireTime(noticeAt)>=opensAt&&noticeAt<deadline),'Invalid notice');
  const {observedAt,usdMicrosPerSol}=reference;
  const terms=openingTerms(usdMicrosPerSol,observedAt,reference);
  check(observedAt<=opensAt&&opensAt-observedAt<=DAY,'Unusable opening reference');
  return Object.freeze({saleId,mint,pool,opensAt,deadline,earliestActivation,graceSeconds,founding,noticeAt,terms,...scope});
}

export function rehearseEscrow(config) {
  const policy=schedule(structuredClone(config));
  const {opensAt,deadline,graceSeconds,noticeAt,terms}=policy;
  const byWallet=new Map(),byCard=new Map(),positions=[];
  let now=opensAt,phase='open',closedAt=null,launchAt=null,proof=null;
  let capacity={count:0,low:0n,high:0n},unresolved=0;
  let pendingCards=0,latestIndex=0,liveCards=0,currentCards=0;
  function observeIndex(index) {
    if(index>latestIndex)currentCards=0;
    latestIndex=index;
  }
  let principal=0n,held=0n,paidToPool=0n,returned=0n,distributed=0n;
  const clears=()=>liveCards===currentCards&&!unresolved&&clearsMinimum(capacity,terms);
  const expires=()=>Math.max(closedAt??deadline,policy.earliestActivation)+graceSeconds;
  function ensureOpen() {
    check(phase==='open'&&now<deadline,'Window closed');
  }
  function lookup(wallet) {
    const p=byWallet.get(identifier(wallet));
    check(p?.index!==undefined,'Unknown position');
    return p;
  }
  function update(p,balance,eligible,ambiguous,index=p.currentIndex) {
    const before=coverage(p.committed,p.eligible,terms);
    const after=coverage(balance,eligible,terms);
    const next=units(principal+balance-p.committed);
    capacity={count:capacity.count+after.count-before.count,low:capacity.low+after.low-before.low,
      high:capacity.high+after.high-before.high};
    unresolved+=Number(ambiguous&&balance>0n)-Number(p.ambiguous&&p.committed>0n);
    if(p.asset!==null) {
      const wasLive=p.eligible&&p.committed>0n,isLive=eligible&&balance>0n;
      pendingCards+=Number(balance>0n)-Number(p.committed>0n);
      liveCards+=Number(isLive)-Number(wasLive);
      currentCards+=Number(isLive&&index===latestIndex)-Number(wasLive&&p.currentIndex===latestIndex);
      p.currentIndex=index;
    }
    p.committed=balance;
    p.eligible=eligible;
    p.ambiguous=ambiguous;
    held=principal=next;
  }

  // Privileged fixtures represent an already verified Card in a recognized
  // collection. Preserve its anchors on every observation, including moves.
  const cardFields=['collection','launchIndex','mintedAt','level','latestIndex'];
  function cardState(snapshot,previous) {
    const card=structuredClone(snapshot);
    fields(card,cardFields);
    identifier(card.collection);
    integer(card.latestIndex,Math.max(1,latestIndex));
    integer(card.launchIndex,1,card.latestIndex);
    integer(card.mintedAt,1,now);
    integer(card.level,1,10);
    if(previous)check(card.collection===previous.collection&&card.launchIndex===previous.launchIndex&&
      card.mintedAt===previous.mintedAt,'Card anchor changed');
    return card;
  }

  // A position ordinal is assigned exactly once, on first funding. Retain it
  // after full withdrawal. A wallet's original access route cannot be swapped.
  function admit(wallet,asset=null,evidence=null) {
    ensureOpen();
    check(!byWallet.has(identifier(wallet)),'Already admitted');
    let card;
    if(asset!==null) {
      const prior=byCard.get(identifier(asset));
      check(!policy.founding&&(!prior||(!prior.p&&prior.owner===wallet)),'Unavailable Card');
      card=cardState(evidence,prior?.card);
      check(cardWeight(card,card.latestIndex,now)>0,'Inactive Card');
      observeIndex(card.latestIndex);
    } else check(evidence===null,'Unexpected Card');
    const p={wallet,asset,currentIndex:latestIndex,changes:0,checked:false,committed:0n,eligible:true,ambiguous:false,sequence:0,paid:0n,claimed:0n};
    byWallet.set(wallet,p);
    if(asset!==null)byCard.set(asset,{p,owner:wallet,card});
    function change(sequence,amount,deposit) {
      ensureOpen();
      check(integer(sequence)===p.sequence,'Stale wallet sequence');
      integer(p.sequence+1,1,0xffff_ffff);
      units(amount,true);
      check(!deposit||p.eligible,'Eligibility lost');
      if(deposit&&asset!==null)check(byCard.get(asset).card.latestIndex===latestIndex,'Stale Card');
      const next=p.committed+(deposit?amount:-amount);
      check(next===0n||(next>=terms.minCommit&&next<=terms.maxCommit),'Balance outside limits');
      const first=p.index===undefined;
      if(first)integer(positions.length,0,0xffff_fffe);
      update(p,next,p.eligible,p.ambiguous);
      if(first) {
        p.index=positions.length;
        positions.push(p);
      }
      p.sequence++;
      return {wallet,sequence:p.sequence,committed:next,...scope};
    }
    return Object.freeze({
      deposit:(sequence,amount)=>change(sequence,amount,true),
      withdraw:(sequence,amount)=>change(sequence,amount,false),
    });
  }

  // This is a hypothesis of complete ordered Card notifications, not a Core
  // integration. Reacquisition is unresolved. Never infer a replacement right.
  function ownershipChange(asset,from,to) {
    ensureOpen();
    const binding=byCard.get(identifier(asset));
    check(binding&&binding.owner===identifier(from)&&from!==to,'Wrong Card transfer');
    const {p}=binding;
    if(p) {
      const changes=integer(p.changes+1,1);
      update(p,p.committed,false,to===p.wallet);
      p.changes=changes;
      if(p.index===undefined) {
        // Transfer before first use releases the route for the new owner.
        // The old capability remains ineligible, even after a later return.
        byWallet.delete(p.wallet);
        binding.p=null;
      }
    }
    // A burn leaves a tombstone. No future owner can match it or reuse the route.
    binding.owner=to;
  }
  const transfer=(asset,from,to)=>ownershipChange(asset,from,identifier(to));
  const burn=(asset,owner)=>ownershipChange(asset,owner,null);

  // A Level change or a later launch can end access without an owner change.
  // Never silently reinstate a spent route after utility returns.
  function reviseCard(asset,owner,evidence) {
    ensureOpen();
    const binding=byCard.get(identifier(asset));
    check(binding&&binding.owner===identifier(owner),'Wrong Card owner');
    const {p,card:prior}=binding;
    const card=cardState(evidence,prior);
    check(card.level!==prior.level||card.latestIndex!==prior.latestIndex,'Unchanged Card');
    const active=cardWeight(card,card.latestIndex,now)>0;
    const funded=p&&p.index!==undefined;
    const changes=funded?integer(p.changes+1,1):0;
    observeIndex(card.latestIndex);
    if(p) {
      const available=active&&p.wallet===owner;
      update(p,p.committed,available&&(!funded||p.eligible),available&&funded&&!p.eligible,latestIndex);
      p.changes=changes;
    }
    binding.card=card;
  }

  // The lab supplies a hypothetical authenticated observation for one funded
  // Card at the exact cutoff. No public caller can assert that evidence.
  // Changes since funding catch an omitted round trip even when the owner
  // matches. The counter itself is not a proof of complete chain history.
  function confirmCardCut(observation) {
    check(phase==='awaiting-cards','Card cutoff not pending');
    const record=structuredClone(observation);
    fields(record,['saleId','closedAt','asset','wallet','owner','changes','card']);
    const binding=byCard.get(identifier(record.asset)),p=binding?.p;
    check(record.saleId===policy.saleId&&record.closedAt===closedAt&&p&&p.committed>0n&&
      !p.checked&&p.wallet===record.wallet&&binding.owner===record.owner&&p.changes===record.changes,
      'Invalid Card cutoff');
    if(binding.owner===null)check(record.card===null,'Expected burn evidence');
    else {
      const card=cardState(record.card,binding.card);
      check(card.latestIndex===latestIndex&&card.latestIndex===binding.card.latestIndex&&
        card.level===binding.card.level,'Stale Card cutoff');
      const active=cardWeight(card,latestIndex,closedAt)>0;
      check(!p.eligible||(active&&p.wallet===record.owner),'Inactive Card at cutoff');
    }
    p.checked=true;
    pendingCards--;
    if(!pendingCards)phase=settledPhase();
  }
  function settledPhase() {
    return unresolved?'hold':clears()?'frozen':'refunding';
  }
  function seal(early) {
    check(phase==='open','Sale already sealed');
    if(early) {
      check(noticeAt!==null&&now>=noticeAt&&now<deadline&&clears(),'Early close unavailable');
    } else check(now>=deadline,'Deadline not reached');
    closedAt=early?now:deadline;
    phase=now>=expires()?'refunding':pendingCards?'awaiting-cards':settledPhase();
    return summary();
  }

  // Expiry never depends on a proposal, submitted wallet list or operator
  // heartbeat. In this candidate, no quote can leave before atomic activation.
  function advance(at) {
    check(requireTime(at)>=now,'Time regression');
    now=at;
    if(phase==='open'&&now>=deadline)seal(false);
    if((phase==='awaiting-cards'||phase==='frozen'||phase==='ready'||phase==='hold')&&now>=expires()) {
      phase='refunding';
      proof=null;
    }
  }

  function position(index) {
    const {wallet,committed,eligible}=positions[integer(index,0,positions.length-1)];
    return Object.freeze({wallet,committed,eligible});
  }

  // Each proposer can maintain its own progress. A malformed or abandoned
  // proposal occupies no global slot. Only the first valid finish can win.
  function proposeCheck(candidate) {
    check(phase==='frozen','Require a frozen book');
    const checked=prepare(candidate,terms);
    let state=begin();
    return Object.freeze({step(offset,limit) {
      check(phase==='frozen'&&integer(offset)===state.index,'Inactive or stale verification');
      integer(limit,1,batchLimit);
      const end=Math.min(positions.length,offset+limit);
      const next={...state};
      while(next.index<end)accumulate(next,positions[next.index],checked);
      if(end===positions.length) {
        certify(next,checked,{positions:end,principal,qualified:capacity.count},terms);
        proof=checked;
        phase='ready';
      }
      state=next;
      return {next:end,complete:phase==='ready',...scope};
    }});
  }

  // Assumed atomic pool postconditions for a simulation. These values must
  // ultimately come from verified program accounts in the same transaction.
  // This function belongs to the test environment, never the public facet.
  function atomicOpen(snapshot) {
    const result=structuredClone(snapshot);
    fields(result,['saleId','mint','pool','lpQuote','lpTokens','presaleTokens','permanentlyLocked',
      'mintRevoked','freezeRevoked','tradableAt']);
    check(phase==='ready'&&now>=policy.earliestActivation&&now<expires(),'No certified activation in this window');
    check(result.saleId===policy.saleId&&result.mint===policy.mint&&result.pool===policy.pool&&
      result.lpQuote===proof.accepted&&result.lpTokens===RESERVES.liquidity&&
      result.presaleTokens===RESERVES.presale&&result.permanentlyLocked===true&&
      result.mintRevoked===true&&result.freezeRevoked===true&&result.tradableAt===now,
      'Pool postconditions failed');
    const remainder=units(held-proof.accepted);
    launchAt=now;
    paidToPool=proof.accepted;
    held=remainder;
    phase='active';
    return summary();
  }

  function amounts(p) {
    check(phase==='ready'||phase==='active'||phase==='refunding','No settled amount');
    return allocation(p,proof);
  }

  // Anyone may trigger settlement. No caller-supplied recipient or amount.
  // Full cumulative deltas make a repeated invocation economically inert.
  function collect(wallet) {
    check(phase==='refunding'||phase==='active','Settlement pending');
    const p=lookup(wallet);
    const {refund,tokens}=amounts(p);
    const released=launchAt===null?0n:vested(tokens,launchAt,now);
    const quote=units(refund-p.paid),payout=units(released-p.claimed);
    const remainder=units(held-quote);
    check(distributed+payout<=RESERVES.presale,'Reserve exhausted');
    p.paid=refund;
    p.claimed=released;
    returned+=quote;
    distributed+=payout;
    held=remainder;
    return Object.freeze({wallet:p.wallet,quote,tokens:payout,...scope});
  }
  function summary() {
    return Object.freeze({phase,now,closedAt,launchAt,expiresAt:expires(),positions:positions.length,
      qualified:liveCards===currentCards?capacity.count:null,unresolved,pendingCards,latestIndex,
      staleCards:liveCards-currentCards,canClear:phase==='open'&&clears(),principal,held,paidToPool,returned,distributed,
      accepted:proof?.accepted??0n,...scope});
  }
  return Object.freeze({
    public:Object.freeze({policy,summary,position,proposeCheck,collect,
      allocation:wallet=>amounts(lookup(wallet))}),
    // Distinct, trusted roles in the local lab. No external callbacks.
    advance,admit,transfer,burn,reviseCard,confirmCardCut,earlyClose:()=>seal(true),atomicOpen,
  });
}
