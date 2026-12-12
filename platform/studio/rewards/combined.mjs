// One local, ordered input stream, with the two existing accounting engines.
// Only the journal owns this projection. Discard it on *any* failed write.
import { EarnLedger, encodePrivate } from '../earn/cohort.mjs';
import { cardWeight } from '../cards/cards.mjs';
import { requireTime, sum } from '../economics.mjs';
import { digest, fields, id, integer, requireInput as check } from '../access/validation.mjs';
import { RewardBook, encodeEvent, decodeEvent, follows } from './book.mjs';

const actions = new Set(['open','submit','review','reportIssue','resolveIssue','approve','settle','claim']);
const version = '10x.studio.combined.earn.v2';
export const combinedHead = founder => digest([version,founder===null?null:id(founder)]);

export function encodeCombined(e) {
  if (e.kind!=='earn') return encodeEvent(e);
  fields(e,['kind','action','eventId','slot','order','body']);
  check(actions.has(e.action),'Unexpected Earn action');
  integer(e.slot,1);
  integer(e.order);
  id(e.eventId);
  requireTime(e.body.at);
  return {...e,body:encodePrivate(e.body)};
}

function unpack(_,value) {
  if (typeof value!=='string') return value;
  if (value.startsWith('s:')) return value.slice(2);
  check(/^n:(0|[1-9][0-9]{0,19})$/.test(value),'Invalid private journal value');
  return BigInt(value.slice(2));
}

export function decodeCombined(e) {
  return e.kind==='earn' ? {...e,body:JSON.parse(JSON.stringify(e.body),unpack)} : decodeEvent(e);
}

export class CombinedBook extends RewardBook {
  #earn=new EarnLedger();
  #seen=new Map();
  #claimed=new Map();
  #earnPayments=new Set();
  #time=0;
  #slot=0;
  #order=0;

  get lastTime() {return Math.max(super.lastTime,this.#time);}
  get cursor() {return {at:this.#time,slot:this.#slot,order:this.#order};}
  jobs(command) {
    check(requireTime(command.at)>=this.lastTime,'Historical job requires replay');
    return this.#earn.jobs(command);
  }
  report(start) {return this.#earn.report(start);}
  explainedReport(start) {return this.#earn.explainedReport(start);}
  earnBalance(...args) {return this.#earn.balance(...args);}

  // Wallet receipts belong to the claimant even after a Card changes hands.
  // The unpaid portion, including past accrual, follows the current owner.
  rewardVault(wallet,meme,at) {
    const stake=this.stakeBalance(meme,wallet,at);
    const owned=this.ownedCards(wallet);
    const cards=sum(owned.map(card=>this.cardBalance(meme,card.assetId,at).claimable));
    const earned=this.earnBalance(wallet,meme);
    const paid=this.#claimed.get(JSON.stringify([wallet,meme])) ?? {cards:0n,stake:0n,earn:0n};
    check(paid.stake===stake.paid,'Stake claim ledger mismatch');
    return Object.freeze({meme,at,owned:owned.length,
      cards:Object.freeze({claimable:cards,claimed:paid.cards}),
      stake:Object.freeze({claimable:stake.claimable,claimed:paid.stake}),
      earn:Object.freeze({claimable:earned,claimed:paid.earn}),
      claimable:cards+stake.claimable+earned,claimed:paid.cards+paid.stake+paid.earn,executable:false});
  }

  // The original Earn claim ID is part of the combined journal only. Keep it
  // out of standalone RewardBook inputs so its replay has no hidden arguments.
  checkPayment(...keys) {
    super.checkPayment(...keys);
    for (const key of keys) check(!this.#earnPayments.has(key),'Payment evidence already recorded');
  }

  #recordPayment(source,{wallet,meme,amount}) {
    const key=JSON.stringify([wallet,meme]);
    const totals=this.#claimed.get(key) ?? {cards:0n,stake:0n,earn:0n};
    totals[source]+=amount;
    this.#claimed.set(key,totals);
  }

  #checkStake(proof,at,slot) {
    const {wallet,meme,units}=proof;
    check(proof.slot===slot && this.stakeBalance(meme,wallet,at).weight===units,
      'Stake proof differs from the ordered position');
  }

  #observe({action,eventId,body,slot,order}) {
    const {at}=body;
    // Only a successful launch observed by the reward book creates a budget.
    if (action==='open') check(!Object.hasOwn(body,'memes'),'Launch budgets come from the shared history');
    if (action==='submit') {
      check(!Object.hasOwn(body,'cards'),'Card ownership comes from the shared history');
      this.#checkStake(body.stake,at,slot);
      const latestIndex=this.latestIndex;
      const items=this.ownedCards(body.wallet)
        .filter(card=>cardWeight(card,latestIndex,at))
        .map(({level,mintedAt,launchIndex,launchedAt})=>({level,mintedAt,launchIndex,launchedAt}));
      body={...body,cards:{wallet:body.wallet,at,slot,latestIndex,complete:true,items}};
    }
    if (action==='settle') for(const proof of body.proofs) this.#checkStake(proof,at,slot);
    // Preserve the existing derived receipt for replay. The original claim
    // ID and outer event ID must also be unused before Earn debits the award.
    const evidence=action==='claim'?digest([version,'credit',id(body.id)]):undefined;
    if (action==='claim') this.checkPayment(eventId,body.id,evidence);
    const old=this.#earn.checkpoint();
    const result=this.#earn[action](body);
    check(this.#earn.checkpoint().count===old.count+1,'Earn action already recorded under a different event');
    if (action!=='claim') return {result};
    const {wallet,meme,amount}=result;
    const credit=super.apply({kind:'credit',eventId,at,slot,order,wallet,meme,amount,
      source:'claimed-earn',evidence});
    this.#earnPayments.add(result.id);
    return {result,credit};
  }

  apply(event) {
    const {eventId,slot,order,kind}=event;
    const hash=digest([version,encodeCombined(event)]);
    const prior=this.#seen.get(eventId);
    if (prior) {
      check(prior.hash===hash,'Conflicting combined event');
      return prior;
    }
    const at=kind==='earn'?event.body.at:event.at;
    check(follows({at,slot,order},this.cursor),
      'Stale or ambiguous combined sequence');
    let payload;
    if (kind==='earn') payload=this.#observe(event);
    else {
      check(kind!=='credit' || event.source!=='claimed-earn','Use a settled Earn claim');
      const original=super.apply(event);
      payload={result:original.result};
      if (kind==='launch' && event.successful) this.#earn.activate({at,id:event.id});
    }
    if (kind==='earn' && event.action==='claim') this.#recordPayment('earn',payload.result);
    if (kind==='claimCard') this.#recordPayment('cards',event);
    if (kind==='claimStake') this.#recordPayment('stake',event);
    this.#time=at;
    this.#slot=slot;
    this.#order=order;
    const receipt=Object.freeze({kind,eventId,hash,at,latestIndex:this.latestIndex,
      ...payload,earnHead:this.#earn.checkpoint().head,executable:false});
    this.#seen.set(eventId,receipt);
    return receipt;
  }
}
