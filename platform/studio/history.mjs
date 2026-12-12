// Public, synthetic lifecycle read model. Generated once per local server.
// This independent fixture selects edge cases on purpose. It is not a mint draw.
import { completedPairs } from './cards/outcomes.mjs';
import { RewardBook } from './rewards/book.mjs';
import { cardStatus, cardWeight, SUPPLY as COLLECTION_SIZE } from './cards/cards.mjs';
import { DAY, SOL, emissionEnd, sum } from './economics.mjs';
import { digest, requireInput as check } from './access/validation.mjs';

const series=['10X','SIM02','SIM03',null,'SIM04','SIM05','SIM06','SIM07','SIM08','SIM09','SIM10','SIM11'];
const selected=[1,1,2,4,6,10];
const custodians=['A','A','B','C','D','E'];
const month=index=>Date.UTC(2027,index,1,15)/1000;
const asOf=month(11)+14*DAY;
const palette=['Orbit','Nova','Aurora'];
const models=['Voyager','Relay','Beacon'];
const symbols=['Pulse','Star','Rise'];
const pad=n=>String(n).padStart(2,'0');
const sumFields=(items,name)=>sum(items.map(row=>row[name]));

export function studioHistory() {
  const book=new RewardBook(), ids=new Map();
  const sellerPaid=new Map(),history=[];
  let slot=0;
  function record(kind,at,data) {
    slot++;
    const event={kind,at,...data,order:0,slot,eventId:'history'+slot};
    const {result}=book.apply(event);
    history.push(event);
    return result;
  }
  for(const [index,ticker] of series.entries()) {
    const founding=index===0, at=month(index), id=ticker??'SKIP';
    const priceLamports=founding?SOL/100n:SOL/20n;
    const opening=at-DAY;
    record('open',opening,{id,founding,priceLamports,...(founding?{opensAt:opening}:{})});
    if (!founding) record('launch',at,{id,successful:Boolean(ticker)});
    if (!ticker) continue;
    const mintAt=book.collection(id).opensAt;
    const assets=[];
    for(const [i,level] of selected.entries()) {
      const assetId=id+'-'+pad(i+1);
      const ticket=book.collection(id).remaining.slice(0,level-1).reduce((n,x)=>n+x,0);
      const attributes={backdrop:palette[i%3],model:models[(index+i)%3],symbol:symbols[(index+i*2)%3]};
      record('mint',mintAt,{id,assetId,owner:custodians[i],paidLamports:priceLamports,
        draw:{proofId:digest(['history',assetId]),ticket,attributes}});
      assets.push(assetId);
    }
    ids.set(id,assets);
    if (founding) record('launch',at,{id,successful:true});
    const when=at+DAY, assetId=assets[2];
    const amount=book.cardBalance(id,assetId,when).claimable/2n;
    record('claimCard',when,{assetId,meme:id,wallet:'B',version:1,amount});
    // Snapshot this specific currency before transfer. Versions also change on upgrades.
    sellerPaid.set(assetId,new Map([[id,book.cardBalance(id,assetId,when).paid]]));
    record('transfer',when,{assetId,from:'B',to:'F',version:1});
  }
  // A late primary mint remains possible after ten successful launches.
  // It receives no past accrual and does not change the historic balances.
  record('mint',asOf,{id:'10X',assetId:'10X-07',owner:'G',paidLamports:SOL/100n,
    draw:{proofId:digest('history-late'),ticket:0,attributes:{model:'Relay',symbol:'Rise',backdrop:'Nova'}}});
  ids.get('10X').push('10X-07');
  const tokens=[...ids.keys()];
  const collections=tokens.map(id=>{
    const config=book.collection(id);
    const {launchIndex,launchedAt,opensAt,priceLamports,minted}=config;
    const age=book.latestIndex-launchIndex;
    const cards=ids.get(id).map(assetId=>{
      const state=book.card(assetId);
      const {owner,level,attributes,mintedAt,version}=state;
      const status=cardStatus(state,book.latestIndex,asOf);
      const rewards=tokens.flatMap(meme=>{
        const {earned,claimable,paid}=book.cardBalance(meme,assetId,asOf);
        const beforeTransfer=sellerPaid.get(assetId)?.get(meme)??0n;
        check(beforeTransfer<=paid,'Seller payment exceeds Card payments');
        return earned?[{meme,claimable,paid,beforeTransfer}]:[];
      });
      return {assetId,ownerLabel:'Collector '+owner,level,mintedAt,version,attributes,status,
        weight:cardWeight(state,book.latestIndex,asOf),remaining:Math.max(0,level-age),
        canPair:age<10 && level<10,rewards};
    });
    check(minted===cards.length,'Fixture inventory mismatch');
    return {id,launchIndex,launchedAt,age,opensAt,priceLamports,minted,supply:COLLECTION_SIZE,
      holders:new Set(cards.map(c=>c.ownerLabel)).size,active:cards.filter(c=>c.weight).length,cards};
  });
  const all=collections.flatMap(c=>c.cards.flatMap(a=>a.rewards));
  const launches=series.map((id,index)=>{
    if(!id) return {at:month(index),status:'Refunded',id:null};
    const {launch,cards}=book.audit(id,asOf);
    const {accrued,paid,claimable,toBurn,roundingReserve,future,reserve}=cards;
    const end=emissionEnd(launch);
    const rows=all.filter(r=>r.meme===id);
    check(sumFields(rows,'claimable')===claimable && sumFields(rows,'paid')===paid &&
      accrued+future===reserve && paid+claimable+toBurn+roundingReserve===accrued,'History does not reconcile');
    return {at:launch,id,end,status:asOf>=end?'Emissions complete':'Emitting',
      cards:{accrued,paid,claimable,toBurn,roundingReserve,future,reserve}};
  });
  return JSON.parse(JSON.stringify({simulation:true,executable:false,asOf,latestIndex:book.latestIndex,
    pairs:completedPairs(history,asOf),launches:launches.reverse(),collections:collections.reverse()},(_,v)=>typeof v==='bigint'?String(v):v));
}
