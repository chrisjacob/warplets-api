// Local event processor, never an RPC adapter. It consumes already checked
// fixture receipts in finalized order. A launch is the only clock increment.
import { CardLedger, cardWeight } from '../cards/cards.mjs';
import { requireTime, requireAmount, RESERVES, SUPPLY, emissionEnd, vested, emitted } from '../economics.mjs';
import { digest, fields, id, integer, requireInput as check } from '../access/validation.mjs';
import { Pool, HISTORICAL_STAKE, STAKE_POLICY } from './pool.mjs';

const base=['eventId','at','slot','order','kind'];
const minted=['id','assetId','owner','draw','paidLamports'];
const pair=['owner','primary','secondary','primaryVersion','secondaryVersion','paidUsd','draw'];
const transfer=['assetId','from','to','version'];
const walletAction=['meme','wallet','amount'];
const schemas=new Map([
  ['open',[['id','priceLamports'],['delaySeconds','founding','opensAt']]],
  ['launch',[['id','successful']]],
  ['mint',[minted,['minter']]],
  ['upgrade',[pair,['rerollArtwork']]],
  ['transfer',[transfer]],
  ['credit',[[...walletAction,'evidence','source']]],
  ['stake',[walletAction]],['unstake',[walletAction]],['claimStake',[walletAction]],
  ['claimCard',[[...walletAction,'assetId','version']]],
]);
const amounts=['priceLamports','paidLamports','paidUsd','amount'];

export function encodeEvent(event) {
  const schema=schemas.get(event?.kind);
  check(schema,'Unsupported observation');
  fields(event,[...base,...schema[0]],schema[1]);
  const copy=structuredClone(event);
  for (const k of amounts) if(Object.hasOwn(copy,k)) copy[k]=String(requireAmount(copy[k],true));
  for (const k of ['id','eventId','assetId','owner','minter','primary','secondary','wallet','from','to','meme','evidence'])
    if(Object.hasOwn(copy,k)) id(copy[k]);
  requireTime(copy.at);
  integer(copy.slot,1);
  integer(copy.order);
  return copy;
}

export function decodeEvent(raw) {
  const copy=structuredClone(raw);
  for(const k of amounts) if(Object.hasOwn(copy,k)) {
    check(typeof copy[k]==='string' && /^[1-9][0-9]{0,19}$/.test(copy[k]),'Expected unsigned decimal amount');
    copy[k]=BigInt(copy[k]);
  }
  encodeEvent(copy);
  return copy;
}

function makeReserves(launch,rules) {
  return {launch, cards:new Pool('cards',launch),stake:new Pool('stake',launch,rules),
    liquid:new Map(),circulating:0n,external:0n,presalePaid:0n,presale:new Map(),earn:0n};
}

// The order is the trusted transaction position within one finalized slot.
// A later position cannot advance the clock inside that slot.
export function follows({at,slot,order}, prior) {
  return at>=prior.at && (slot>prior.slot ||
    (slot===prior.slot && at===prior.at && order>prior.order));
}

// Original receipt codec retained for the v1 archives, including the VM
// replays. New Stake simulations use ParticipationBook below.
export class RewardBook {
  #ledger=new CardLedger();
  #events=new Map();
  #payments=new Set();
  #reserves=new Map();
  #live=new Set();
  #at=0;
  #slot=0;
  #order=0;
  #founder;

  #rules;
  constructor({founder=null}={}, rules=HISTORICAL_STAKE) {
    check([HISTORICAL_STAKE,STAKE_POLICY.version].includes(rules),'Unknown reward rules');
    this.#founder=founder===null?null:id(founder);
    this.#rules=rules;
  }
  get rules() {return this.#rules;}
  get latestIndex() { return this.#ledger.latestIndex; }
  get lastTime() { return this.#at; }
  get cursor() { return {at:this.#at,slot:this.#slot,order:this.#order}; }
  card(assetId) {return this.#ledger.getCard(id(assetId));}
  ownedCards(owner) {return this.#ledger.ownedCards(id(owner));}
  collection(key) {return this.#ledger.collection(id(key));}

  #reserve(meme,at) {
    check(requireTime(at)>=this.lastTime,'Historical cut requires replay');
    const r=this.#reserves.get(id(meme));
    check(r,'No successful launch');
    return r;
  }

  cardBalance(meme,assetId,at) {
    const r=this.#reserve(meme,at);
    const {owner,version}=this.card(assetId);
    return {meme,assetId,owner,version,at,...r.cards.position(assetId,at),executable:false};
  }
  stakeBalance(meme,wallet,at) {
    const r=this.#reserve(meme,at);
    return {meme,wallet:id(wallet),at,liquid:r.liquid.get(wallet)??0n,founder:wallet===this.#founder,
      ...r.stake.position(wallet,at),executable:false};
  }
  audit(meme,at) {
    const r=this.#reserve(meme,at);
    const stake=r.stake.audit(at);
    const liquid=Array.from(r.liquid.values()).reduce((a,b)=>a+b,0n);
    check(liquid+stake.weight===r.circulating && r.circulating<=SUPPLY,'Principal mismatch');
    return {meme,launch:r.launch,cards:r.cards.audit(at),stake,liquid,credited:r.circulating,
      founder:this.#founder?this.stakeBalance(meme,this.#founder,at):null,executable:false};
  }

  #reweight(at, changed) {
    for(const meme of this.#live) {
      const r=this.#reserves.get(meme);
      if (at>=emissionEnd(r.launch)) {
        // The terminal weights do not affect claims or any later reserve.
        r.cards.refresh(new Map(),at);
        this.#live.delete(meme);
        continue;
      }
      for(const assetId of changed) {
        const level=cardWeight(this.card(assetId),this.latestIndex,at);
        r.cards.setWeight(assetId,BigInt(level),at);
      }
    }
  }

  #launch(e) {
    emissionEnd(e.at);
    const result=this.#ledger.launch(e);
    if (!e.successful) return result;
    this.#reserves.set(e.id,makeReserves(e.at,this.#rules));
    this.#live.add(e.id);
    const weights=new Map(this.#ledger.activeCards(e.at).map(card=>[card.assetId,BigInt(card.level)]));
    this.#reweight(e.at,[]);
    for (const meme of this.#live) this.#reserves.get(meme).cards.refresh(weights,e.at);
    return result;
  }

  // An inbound payment can be identified by its event ID or by its source
  // receipt. Check all aliases together before changing any balances.
  checkPayment(...keys) {
    for (const key of keys) check(!this.#payments.has(id(key)),'Payment evidence already recorded');
  }

  #account(e) {
    const {kind,meme,wallet,amount,at}=e;
    const r=this.#reserve(meme,at);
    const balance=r.liquid.get(wallet)??0n;
    const staked=r.stake.weight(wallet);
    const keys=kind==='stake'?[]:[e.eventId];
    if (kind==='credit') keys.push(e.evidence);
    this.checkPayment(...keys);
    if (kind==='stake') {
      check(at<emissionEnd(r.launch),'Staking campaign complete');
      check(amount<=balance,'Stake only available claimed tokens');
      r.stake.setWeight(wallet,staked+amount,at);
      r.liquid.set(wallet,balance-amount);
    } else if (kind==='unstake') {
      check(amount<=staked,'Insufficient stake');
      r.stake.setWeight(wallet,staked-amount,at);
      r.liquid.set(wallet,balance+amount);
    } else {
      check(amount+r.circulating<=SUPPLY,'Excess credited tokens');
      if (kind==='credit') {
        // Trusted external liquid transfer, settled Earn or vested presale
        // payment. Never use an unvested, planned or unclaimed amount here.
        check(['claimed-presale','claimed-earn','received'].includes(e.source),'Invalid credit source');
        const external=r.external+amount;
        const saleLimit=vested(RESERVES.presale,r.launch,at);
        const earnLimit=emitted('earn',r.launch,at);
        if (e.source==='claimed-presale') {
          const prior=r.presale.get(wallet)??0n;
          check(prior+amount<=vested(SUPPLY/100n,r.launch,at),'Credit exceeds vested presale allocation cap');
          check(r.presalePaid+amount<=saleLimit,'Credit exceeds vested presale reserve');
        }
        if (e.source==='claimed-earn') check(r.earn+amount<=earnLimit,'Credit exceeds Earn reserve');
        // This history has no wallet-to-wallet debit. An unattributed liquid
        // credit can only draw from the initial pool. Vested but unclaimed
        // presale or emitted but unpaid Earn units never expand that allowance.
        if (e.source==='received') check(external-r.presalePaid-r.earn<=RESERVES.liquidity,
          'Credits would encroach on reserved units');
        if (e.source==='claimed-presale') {
          r.presale.set(wallet,(r.presale.get(wallet)??0n)+amount);
          r.presalePaid+=amount;
        }
        if (e.source==='claimed-earn') r.earn+=amount;
        r.external=external;
      } else if (kind==='claimStake') {
        r.stake.pay(wallet,amount,at);
      } else {
        const card=this.card(e.assetId);
        check(card.owner===wallet && card.version===e.version,'Owner or version mismatch');
        r.cards.pay(e.assetId,amount,at);
      }
      r.circulating+=amount;
      r.liquid.set(wallet,balance+amount);
    }
    for (const key of keys) this.#payments.add(key);
    return this.stakeBalance(meme,wallet,at);
  }

  apply(input) {
    const e=structuredClone(input);
    const version=this.#rules===HISTORICAL_STAKE?'v1':this.#rules;
    const hash=digest(['10x.studio.reward-event.'+version,encodeEvent(e)]);
    const prior=this.#events.get(e.eventId);
    if (prior) {
      check(prior.hash===hash,'Conflicting observation');
      return prior.receipt;
    }
    check(follows(e,this.cursor),
      'Stale or ambiguous sequence');
    let result;
    switch (e.kind) {
      case 'open': result=this.#ledger.open(e); break;
      case 'launch': result=this.#launch(e); break;
      case 'transfer': result=this.#ledger.transfer(e);break;
      case 'mint':
        result=this.#ledger.mint(e);
        this.#reweight(e.at,[e.assetId]);
        break;
      case 'upgrade':
        result=this.#ledger.upgrade(e);
        this.#reweight(e.at,[e.primary,e.secondary]);
        break;
      default: result=this.#account(e);
    }
    this.#at=e.at;
    this.#slot=e.slot;
    this.#order=e.order;
    const receipt=Object.freeze({hash,eventId:e.eventId,kind:e.kind,at:e.at,
      latestIndex:this.latestIndex,result:Object.freeze(result),executable:false});
    this.#events.set(e.eventId,{hash,receipt});
    return receipt;
  }
}

export class ParticipationBook extends RewardBook {
  constructor(options) {super(options,STAKE_POLICY.version);}
}
