import { useEffect, useState } from 'react';
import { Facts, quantity } from './facts';
import { PairHistory, type Pair } from './pair-history';
import { discard, readJson, requestSignal } from './response';

type Reward={meme:string;claimable:string;paid:string;beforeTransfer:string};
type Card={assetId:string;ownerLabel:string;level:number;version:number;mintedAt:number;
  attributes:{model:string;backdrop:string;symbol:string};status:string;remaining:number;
  weight:number;canPair:boolean;rewards:Reward[]};
type Collection={id:string;age:number;opensAt:number;priceLamports:string;supply:number;minted:number;
  holders:number;active:number;cards:Card[]};
type Reserve={reserve:string;accrued:string;paid:string;claimable:string;toBurn:string;roundingReserve:string;future:string};
type Launch={id:null;status:'Refunded';at:number}|{id:string;status:string;at:number;end:number;cards:Reserve};
type LaunchHistory={simulation:true;executable:false;asOf:number;launches:Launch[]};
type History=LaunchHistory&{latestIndex:number;pairs:Pair[];collections:Collection[]};
type ArchiveData={cards:true;history:History}|{cards:false;history:LaunchHistory};
const stamp=(value:number)=>new Date(value*1000).toISOString().slice(0,16).replace('T',' ')+' UTC';
const day=(value:number)=>stamp(value).slice(0,10);

async function readArchive(cards:boolean,cancel:AbortSignal):Promise<ArchiveData> {
  const signal=requestSignal(cancel);
  const get=(path:'history'|'launches')=>fetch('/api/studio/'+path,
    {signal,credentials:'omit',cache:'no-store',redirect:'error'});
  let response=await get(cards?'history':'launches');
  // Earlier preview servers only expose the full archive.
  if(!cards&&response.status===404&&!signal.aborted){
    discard(response);
    response=await get('history');
  }
  const history=await readJson(response);
  if(history?.simulation!==true||history.executable!==false||!Number.isSafeInteger(history.asOf)||
    !Array.isArray(history.launches)||!history.launches.length)throw Error();
  if(!cards)return {cards:false,history};
  if(!Number.isSafeInteger(history.latestIndex)||!Array.isArray(history.collections)||!history.collections.length||
    !Array.isArray(history.pairs)||!history.pairs.length)throw Error();
  return {cards:true,history};
}

export function Archive({cards=false}:{cards?:boolean}) {
  // A view change must discard the previous result before the next paint.
  return <ArchiveView key={cards?'cards':'memes'} cards={cards}/>;
}

function ArchiveView({cards}:{cards:boolean}) {
  const [data,setData]=useState<ArchiveData|null>();
  const anchor=cards?'collection':'history';
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    readArchive(cards,signal).then(result=>{if(!signal.aborted)setData(result);})
      .catch(()=>{if(!signal.aborted)setData(null);});
    return ()=>controller.abort();
  },[cards]);
  useEffect(()=>{
    const target=cards&&location.hash==='#pair-history'?'pair-history':anchor;
    if(data&&location.hash==='#'+target) document.getElementById(target)?.scrollIntoView();
  },[data,anchor,cards]);
  return <><section className="split block archive" id={anchor}>
    {!data?<p role="status">{data===null?'The sample history is unavailable.':'Loading sample history…'}</p>:
      data.cards?<CardBrowser history={data.history}/>:<TokenBrowser history={data.history}/>}
  </section>
  {data?.cards&&<PairHistory pairs={data.history.pairs}/>}</>;
}

function CardBrowser({history}:{history:History}) {
  const series=history.collections;
  const desired=new URLSearchParams(location.search).get('sample');
  const [index,choose]=useState(()=>Math.max(0,series.findIndex(row=>row.id===desired)));
  const [number,select]=useState(2);
  const data=series[index], card=data.cards[number];
  return <>
    <div>
      <p className="kicker">Synthetic collection · {data.id}</p>
      <h2>Explore the Cards.</h2>
      <p>Choose a sample Card to see how time and transfers affect its rewards. The selected Levels illustrate specific cases. Artwork and collector names are placeholders.</p>
      <label htmlFor="edition">Collection after {history.latestIndex} successful launches</label>
      <select id="edition" value={index} onChange={e=>{choose(Number(e.target.value));select(2);}}>
        {series.map((c,i)=><option key={c.id} value={i}>{c.id} · Opened {day(c.opensAt)}</option>)}
      </select>
      <div className="deck" role="group" aria-label="Sample Cards">
        {data.cards.map((item,i)=><button type="button" aria-pressed={i===number}
          aria-label={item.assetId+', Level '+item.level+'X'} key={item.assetId}
          onClick={()=>select(i)} className={'print '+item.attributes.backdrop}>
          <span>{item.assetId}</span><strong>{item.level}X</strong><span>{item.attributes.model}</span>
        </button>)}
      </div>
      <a href="#card-details" className="link jump">See {card.assetId} details ↓</a>
      <details className="edition-stats"><summary>Collection statistics · {data.minted} of 1,000 minted</summary>
      <Facts items={[['Sample mint price',quantity(data.priceLamports)+' SOL'],
        ['Minted',data.minted+' / '+data.supply.toLocaleString('en-US')],
        ['Active',String(data.active)],['Collectors',String(data.holders)],['Later launches',String(data.age)]]}/></details>
      <p className="small">Balances are from a separate test history at {stamp(history.asOf)}. There is no live listing, mint or claim.</p>
    </div>
    <CardDetails key={card.assetId} card={card} collection={data}/>
  </>;
}

function CardDetails({card,collection}:{card:Card;collection:Collection}) {
  const [selected,select]=useState(()=>Math.max(0,card.rewards.findIndex(r=>r.meme===collection.id)));
  const reward=card.rewards[selected];
  const pair=card.canPair&&collection.cards.find(a=>a.level===card.level&&a.ownerLabel===card.ownerLabel&&a.assetId!==card.assetId);
  const {model,backdrop,symbol}=card.attributes;
  return <div id="card-details" className="box details-card" aria-live="polite">
    <p className="kicker">{card.assetId} · {card.ownerLabel}</p>
    <h3>{card.level}X · {card.status}</h3>
    <p>{model} / {backdrop} / {symbol}</p>
    <Facts items={[['Minted',day(card.mintedAt)],['Cycles left',String(card.remaining)],
      ['Reward weight',String(card.weight)],['Upgrade partner',pair?pair.assetId:card.canPair?'No matching pair':'Unavailable']]}/>
    {pair&&<p className="small">Pairing would cost US${card.level} for the Level upgrade or US${card.level*2} including a new design on the second Card. The collection clock stays fixed.</p>}
    {reward?<><label htmlFor="token-balance">Rewards by token</label>
      <select id="token-balance" value={selected} onChange={e=>select(Number(e.target.value))}>
        {card.rewards.map((r,i)=><option value={i} key={r.meme}>${r.meme}</option>)}
      </select>
      <Facts items={[[`Unclaimed $${reward.meme}`,quantity(reward.claimable)],
        ['Previously claimed',quantity(reward.paid)]]}/>
      <p className="small">{BigInt(reward.beforeTransfer)>0n?'The seller claimed '+quantity(reward.beforeTransfer)+' $'+reward.meme+' before transferring this Card.':'A seller can claim before purchase.'} Verify the current owner and balance again before relying on either.</p>
    </>:<p className="small">No accrued rewards. Minting after the reward period adds no historical balance.</p>}
    <div className="actions sequence">
      <a className="link" href={'/memes?sample='+(reward?.meme??collection.id)+'#history'}>Inspect this reserve →</a>
      <a className="link jump" href="#edition">Change Card ↑</a>
    </div>
  </div>;
}

function TokenBrowser({history}:{history:LaunchHistory}) {
  const launches=history.launches;
  const desired=new URLSearchParams(location.search).get('sample');
  const [index,choose]=useState(()=>desired?Math.max(0,launches.findIndex(item=>item.id===desired)):0);
  const item=launches[index];
  return <>
    <div><p className="kicker">Synthetic archive · {day(history.asOf)}</p>
      <h2>Follow a launch.</h2>
      <p>Explore a separate test history spanning twelve monthly attempts. A failed presale does not advance the Card clock. Earlier collections can keep earning from later memes while active.</p>
      <label htmlFor="history-launch">Monthly attempt</label>
      <select id="history-launch" value={index} onChange={e=>choose(Number(e.target.value))}>
        {launches.map((l,i)=><option key={l.at} value={i}>{day(l.at)} · {l.id??'Refunded'}</option>)}
      </select>
      <p className="small">Example dates and token names illustrate accounting only. There are no actual past launches or financial returns here.</p>
    </div>
    <div className="box" aria-live="polite">
      {item.id!==null?<><p className="kicker">{item.status} · Card reserve</p>
        <h3>${item.id}</h3>
        <p className="small">{day(item.at)} to {day(item.end)} UTC</p>
        <Facts items={[['Allocated',quantity(item.cards.reserve)],['Still to release',quantity(item.cards.future)],
          ['Released',quantity(item.cards.accrued)],['Claimed',quantity(item.cards.paid)],
          ['Awaiting claim',quantity(item.cards.claimable)],['Due for burn',quantity(item.cards.toBurn)],
          ['Rounding reserve',quantity(item.cards.roundingReserve)]]}/>
        <p className="small">All values are ${item.id} units. Released units include claims, outstanding rewards, idle allocations due for burn and rounding.</p>
        <a className="link" href={'/cards?sample='+item.id+'#collection'}>Browse these Cards →</a>
      </>:<><p className="kicker">No token · No new Cards</p><h3>Refunded</h3>
        <p>In this example every commitment was returned. There is no pool, no new reward budget and no change to the successful-launch index.</p></>}
    </div>
  </>;
}
