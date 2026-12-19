import {Icon} from './icon';
import {useMemo, useRef, useState, type ComponentType} from 'react';
import {Claims, doc, positive, standard, useFeed, usePortfolio, type Collectible} from './ecosystem';
import {links} from './community-links';
import {pathFor, type Release} from './release-data';
import {SeriesArt} from './series-art';
import {conceptFor} from './meme-catalogue';
import './series-cards.css';

const levels=standard.levels.length;
const month=new Intl.DateTimeFormat('en',{month:'short',year:'numeric',timeZone:'UTC'});
const longMonth=new Intl.DateTimeFormat('en',{month:'long',year:'numeric',timeZone:'UTC'});
const collectionPath=(r:Release)=>'/cards?collection='+r.id;
const cardPath=(c:Collectible)=>'/cards?card='+encodeURIComponent(c.id)+'#mine';
type Edition={release:Release;age:number;card?:Collectible};
type Inspector=ComponentType<{primary:Collectible;age:number}>;

// Walk the wallet once, preserving collection order and the original order within each.
function ownedEditions(editions:Edition[],cards:Collectible[]){
  const grouped=new Map<string,Collectible[]>();
  for(const card of cards){
    const rows=grouped.get(card.collection);
    if(rows)rows.push(card);
    else grouped.set(card.collection,[card]);
  }
  return editions.flatMap(e=>grouped.get(e.release.ticker)?.map(card=>({...e,card}))??[]);
}

// Date formatting and catalogue lookup are independent of each keystroke.
function searchable(item:Edition){
  const {release:r,card}=item;
  const concept=conceptFor(r.ticker);
  const date=month.format(r.activatedAt);
  const keywords=[r.name,concept?.topic,concept?.character,'$'+r.ticker,date,longMonth.format(r.activatedAt),card?.id].join(' ').toLowerCase();
  return {...item,date,keywords};
}

// The fixture contains every successful launch, newest first. Count successes,
// including those before the Card was minted. Never derive utility from dates.
function CollectionDetail({release,age}:Edition){
  const {data}=usePortfolio();
  const [level,select]=useState(levels);
  const legacy=age>=levels;
  const left=Math.max(0,level-age);
  const owned=data?.cards.filter(c=>c.collection===release.ticker);
  return <>
    <section className="split intro edition-detail">
      <SeriesArt release={release} className="edition-cover"/>
      <div>
        <p className="kicker">{month.format(release.activatedAt)} · {legacy?'Legacy Collection':'Active collection'}</p>
        <h2>{release.name}<span>.</span></h2>
        <p>{conceptFor(release.ticker)?.character} · {conceptFor(release.ticker)?.topic}</p>
        <p className="lead">{standard.cardCount.toLocaleString('en-US')} Cards · {age===0?'Latest release':age+' successful '+(age===1?'launch':'launches')+' since activation'}</p>
        <div className="level-grid" role="group" aria-label="Explore utility by Level">
          {standard.levels.map((_,i)=><button key={i} aria-pressed={level===i+1} onClick={()=>select(i+1)}>{i+1}X</button>)}
        </div>
        <div className="rarity" aria-live="polite">
          <strong>{left?left+' active '+(left===1?'cycle':'cycles')+' left':'Reward Period Complete'}</strong>
          <span>{standard.levels[level-1]} of {standard.cardCount.toLocaleString('en-US')} at {level}X initially</span>
        </div>
        <p className="small">{legacy?'All Levels have finished earning. You keep the collectible and any unclaimed rewards. Pairing has ended.':
          'Only minted, active Cards earn rewards. Each successful launch uses one cycle. A later mint or upgrade never restarts the clock.'}</p>
        <p className="small">{left?
          'Check weekly use before any transfer. A Card assigned to another profile can still accrue Card rewards but can’t multiply a buyer’s points until Monday at 00:00 UTC.':
          'Past posts keep their original Levels. The topic remains open for new work.'}</p>
        <div className="actions">
          <a className="link" href={pathFor(release)}>Explore ${release.ticker} <Icon name="arrow"/></a>
          <a className="link" href={links.feed(release.id)}>Community posts <Icon name="arrow"/></a>
          <a className="link" href={doc(legacy?'/cards/legacy/':'/cards/utility/')}>{legacy?'Legacy Collections':'How utility works'} <Icon name="external"/></a>
        </div>
      </div>
    </section>
    {!!owned?.length&&<section className="edition-owned">
      <h3>In My Cards</h3>
      {owned.map(c=><a key={c.id} className="link" href={cardPath(c)}>{c.id} · {c.level}X · {c.active?'Active':'Inactive'} <Icon name="arrow"/></a>)}
    </section>}
  </>;
}

function Gallery({items,mine}:{items:Edition[];mine:boolean}){
  const searchInput=useRef<HTMLInputElement>(null);
  const params=new URLSearchParams(location.search);
  const [query,search]=useState(params.get('q')?.slice(0,48)??'');
  const indexed=useMemo(()=>items.map(searchable),[items]);
  const active=({card,age}:Edition)=>card?card.active:age<levels;
  const count=items.filter(active).length;
  const complete=mine?'Inactive':'Legacy';
  const choices=['All','Active',complete];
  const [filter,setFilter]=useState(choices.find(v=>v.toLowerCase()===params.get('status'))??'All');
  function change(status:string,value:string){
    setFilter(status);
    search(value);
    const next=new URLSearchParams();
    if(status!=='All')next.set('status',status.toLowerCase());
    if(value.trim())next.set('q',value.trim());
    history.replaceState(history.state,'','/cards'+(next.size?'?'+next:'')+(mine?'#mine':''));
  }
  const phrase=query.trim().toLowerCase();
  const matches=indexed.filter(item=>(filter==='All'||active(item)===(filter==='Active'))&&item.keywords.includes(phrase));
  return <>
    <div className="edition-controls">
      <div role="group" aria-label={mine?'Card status':'Collection status'}>
        {choices.map((status,i)=><button key={status} aria-pressed={status===filter}
          onClick={()=>change(status,query)}>{status} <span>{[items.length,count,items.length-count][i]}</span></button>)}
      </div>
      <label>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input ref={searchInput} type="search" aria-label={mine?'Search My Cards':'Search collections'} value={query} autoComplete="off"
          placeholder={mine?'Card ID, ticker or month':'Topic, name, ticker or month'} maxLength={48} onChange={e=>change(filter,e.target.value)}/>
      </label>
    </div>
    <p role="status" className="edition-caption">{matches.length} {mine?(matches.length===1?'Card':'Cards'):(matches.length===1?'collection':'collections')}
      {mine?' · In wallet':filter===complete?' · Utility complete at every Level':' · Only minted, active Cards earn rewards'}</p>
    {matches.length?<div className="edition-grid">{matches.map(item=>{
      const {release:r,age,card}=item;
      const status=age>=levels?'Legacy':card?(card.active?'Active':'Inactive'):age===0?'Newest':'Active';
      return <a className="edition-tile" key={card?.id??r.id} href={card?cardPath(card):collectionPath(r)}>
        <div className="edition-visual"><SeriesArt release={r} className="edition-cover"/>
          <span className={active(item)?'earning':''}>{status}</span></div>
        <div className="edition-meta"><strong>{card?.id??'$'+r.ticker}</strong><span>{card?card.level+'X':item.date}</span></div>
        <span>{card?card.remaining:r.name}</span>
      </a>;
    })}</div>:<div className="box"><p>No matches in this view.</p>
      <button className="text" onClick={()=>{change('All','');searchInput.current?.focus();}}>Reset filters</button></div>}
  </>;
}

export default function SeriesCards({mine,Inspect}:{mine:boolean;Inspect:Inspector}){
  const {releases}=useFeed();
  const {data}=usePortfolio();
  if(mine&&!data)return <div className="box"><h2>My Cards</h2>
    <p>Open your wallet view to see Cards, upgrades and rewards.</p></div>;
  const editions=releases.filter(r=>r.activatedAt&&(r.phase==='active'||r.phase==='historical'))
    .map((release,age)=>({release,age}));
  const items:Edition[]=mine?ownedEditions(editions,data!.cards):editions;
  const id=new URLSearchParams(location.search).get(mine?'card':'collection');
  const choice=items.find(e=>(mine?e.card?.id:e.release.id)===id);
  if(id)return <>
    <a className="link" href={mine?'/cards#mine':'/cards'}><Icon name="back"/> {mine?'My Cards':'All collections'}</a>
    {!choice?<p role="status">This item is unavailable.</p>:choice.card?
      <section className="split edition-detail owned">
        <div><SeriesArt release={choice.release} className="edition-cover"/>
          <a className="link" href={collectionPath(choice.release)}>{choice.release.name} collection <Icon name="arrow"/></a></div>
        <Inspect primary={choice.card} age={choice.age}/>
      </section>:<CollectionDetail {...choice}/>}
  </>;
  const claims=mine&&data?.positions.filter(p=>positive(p.cards));
  return <>
    {mine&&data&&<p className="small">Highest active Level · {data.highestLevel?data.highestLevel+'X':'None'}.
      Check your <a className="text" href={links.profile}>profile</a> for
      the highest Level available to your next post.</p>}
    <Gallery items={items} mine={mine}/>
    {claims&&claims.length>0&&<details className="edition-owned">
      <summary>All Card rewards · {claims.length} {claims.length===1?'meme':'memes'}</summary>
      <p className="small">Totals include the balances on individual Cards.</p>
      {claims.map(p=><Claims key={p.ticker} position={p} only="cards"/>)}
    </details>}
    <div className="actions">
      <a className="link" href={doc('/cards/utility/')}>Active utility <Icon name="external"/></a>
      <a className="link" href={doc('/cards/rewards/')}>Card rewards <Icon name="external"/></a>
      <a className="link" href={doc('/earn/multipliers/')}>Weekly Earn use <Icon name="external"/></a>
      <a className="link" href={doc('/cards/legacy/')}>Legacy Collections <Icon name="external"/></a>
    </div>
  </>;
}
