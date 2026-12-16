import {Icon} from './icon';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {doc, useFeed} from './ecosystem';
import {isCurrent, pathFor, useSnapshotTime, type Release} from './release-data';
import {quantity} from './facts';
import {SeriesArt} from './series-art';
import {conceptFor} from './meme-catalogue';
import {links} from './community-links';
import './monthly-releases.css';

const flags=[['all','All'],['active','Active'],['historical','History']] as const;
type Phase=typeof flags[number][0];
type Filters={phase:Phase;search:string;list:boolean};
const month=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',year:'numeric'});
const fullMonth=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'long',year:'numeric'});

function initialFilters():Filters {
  const query=new URLSearchParams(location.search);
  const phase=flags.find(([key])=>key===query.get('phase'))?.[0]??'all';
  return {phase,list:query.get('view')==='list',search:query.get('q')?.slice(0,48)??''};
}
function queryFor({phase,search,list}:Filters){
  const query=new URLSearchParams();
  if(phase!=='all')query.set('phase',phase);
  if(list)query.set('view','list');
  if(search.trim())query.set('q',search.trim());
  return query.size?'?'+query:'';
}
function matches(r:Release,{phase,search}:Filters){
  const when=r.activatedAt;
  const item=conceptFor(r.ticker);
  const text=[r.ticker,r.name,item?.topic,item?.character,when&&month.format(when),when&&fullMonth.format(when),
    when&&new Date(when).toISOString().slice(0,7)].join(' ').toLowerCase();
  return (phase==='all'||r.phase===phase)&&text.includes(search.trim().replace(/^\$/,'').toLowerCase());
}

function useRewardDate(r:Release){
  const pool=useFeed().pools.find(p=>p.ticker===r.ticker);
  return pool&&month.format(pool.endsAt);
}

function Spotlight({release:r,detail=false,filtered=false}:{release:Release;detail?:boolean;filtered?:boolean}){
  const legacy=r.phase==='historical';
  const item=conceptFor(r.ticker);
  const Heading=detail?'h1':'h2';
  const end=useRewardDate(r);
  const caption=detail?(r.id==='10x'?'Founding Meme':'10X Meme'):filtered?'Search result':legacy?'From the archive':'Latest release';
  const status=<p className="month-status">{legacy?'Reward Period Complete':'Active'}{end&&(legacy?' · ':' · Rewards end ')+end}</p>;
  return <section className={'month-spotlight'+(detail?' month-detail':'')}>
    <SeriesArt release={r} className="month-art"/>
    <div>
      <p className="kicker">{caption} · {r.activatedAt&&fullMonth.format(r.activatedAt)}</p>
      <Heading>${r.ticker}</Heading>
      <p className="lead">{r.name} · {item?.topic}</p>
      {detail&&<><p>{r.story}</p>
        {item&&<p className="remix"><strong>{item.character}</strong> · {item.prompt}</p>}
        {status}</>}
      <div className="actions">
        {detail?<a className="action" href="#position">Holdings &amp; claims <Icon name="down"/></a>:
          <a className="action" href={pathFor(r)}>Explore ${r.ticker} <Icon name="arrow"/></a>}
        <a className="link" href={'/cards?collection='+r.id}>{legacy?'Legacy Collection':'View Cards'} <Icon name="arrow"/></a>
        {detail&&<a className="link" href={links.compose(r.id)}>Create a post <Icon name="arrow"/></a>}
        <a className="link" href={links.feed(r.id)}>Community posts <Icon name="arrow"/></a>
      </div>
    </div>
    {!detail&&<aside className="month-story"><p>{r.story}</p>{status}</aside>}
  </section>;
}

function MonthlyRow({release:r,query,now,list}:{release:Release;query:string;now:number;list:boolean}){
  const active=r.phase==='active';
  const end=useRewardDate(r);
  const item=conceptFor(r.ticker);
  if(!list)return <li>
    <a id={'release-'+r.id} href={pathFor(r)+query} className="month-row poster-tile">
      <SeriesArt release={r} className="poster-art"/>
      <span className="poster-name">{r.name}</span>
      <strong>${r.ticker}</strong><span className="poster-topic">{item?.topic}</span>
    </a>
  </li>;
  return <li>
    <a id={'release-'+r.id} href={pathFor(r)+query} className="month-row">
      <SeriesArt release={r} className="month-thumb"/>
      <span className="month-title"><strong>${r.ticker}</strong><span>{r.name} · {item?.topic}</span></span>
      <span className="month-date">{r.activatedAt&&month.format(r.activatedAt)}</span>
      <span className="month-state" data-active={active}>
        <strong>{active?'Active':'Complete'}</strong>
        {end&&<span>{active?'Ends':'Ended'} {end}</span>}
      </span>
      <span className="month-fdv"><span><abbr title="Fully diluted valuation">FDV</abbr></span> {r.market&&isCurrent(r,now)?quantity(r.market.fdv)+' SOL':'Unavailable'}</span>
      <b aria-hidden="true"><Icon name="arrow"/></b>
    </a>
  </li>;
}

function Discovery({releases}:{releases:Release[]}){
  const searchInput=useRef<HTMLInputElement>(null);
  const [filters,setFilters]=useState(initialFilters);
  // One shared snapshot and expiry wakeup for the entire release library.
  const now=useSnapshotTime(releases[0]?.validUntil);
  const list=releases.filter(r=>matches(r,filters));
  const spotlight=list[0];
  const query=queryFor(filters);
  function change(next:Filters){
    setFilters(next);
    history.replaceState(history.state,'','/memes'+queryFor(next));
  }
  useEffect(()=>{
    const id=location.hash.slice(1);
    if(id.startsWith('release-'))document.getElementById(id)?.focus();
  },[]);
  return <>
    <div className="release-intro month-heading">
      <h1>Memes<span>.</span></h1>
      <a className="link" href={doc('/memes/releases/')}>How releases work <Icon name="external"/></a>
    </div>
    {spotlight&&<Spotlight release={spotlight} filtered={!!filters.search.trim()}/>}
    <section aria-label="Launch library" className="month-library">
      <div className="month-tools">
        <div role="group" aria-label="Filter launches by reward status">
          {flags.map(([key,label])=><button key={key} aria-pressed={key===filters.phase}
            onClick={()=>change({...filters,phase:key})}>
            {label} <span>{releases.filter(r=>key==='all'||r.phase===key).length}</span>
          </button>)}
        </div>
        <label>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
          <input ref={searchInput} type="search" aria-label="Search memes" aria-controls="release-results" autoComplete="off" placeholder="Topic, name, ticker or month"
            maxLength={48} value={filters.search} onChange={e=>change({...filters,search:e.target.value})}/>
        </label>
      </div>
      <div className="month-count">
        <strong role="status">{list.length} {list.length===1?'release':'releases'}</strong>
        <div className="view-choice" role="group" aria-label="Meme layout">
          <button type="button" aria-pressed={!filters.list} onClick={()=>change({...filters,list:false})}>
            <Icon name="gallery"/>Gallery
          </button>
          <button type="button" aria-pressed={filters.list} onClick={()=>change({...filters,list:true})}>
            <Icon name="list"/>List
          </button>
        </div>
      </div>
      {filters.list&&<p className="small list-units">Newest first · Estimated valuations in SOL</p>}
      {filters.phase==='historical'&&<p className="small list-units">Rewards ended. New posts can still qualify for weekly Earn.</p>}
      <div id="release-results">{list.length?<ul className={filters.list?'':'poster-wall'}>{list.map(item=><MonthlyRow list={filters.list} key={item.id} release={item} query={query} now={now}/>)}</ul>:
        <div className="box"><p>No matching memes. Try a different month or reward status.</p>
          <button className="text" onClick={()=>{change({...filters,phase:'all',search:''});searchInput.current?.focus();}}>Reset filters</button></div>}</div>
    </section>
  </>;
}

export default function MonthlyReleases({releases,release,children}:{
  releases:Release[];release?:Release;children?:ReactNode;
}){
  // A direct dashboard link can arrive before the lazy detail chunk mounts.
  useEffect(()=>{
    if(release&&location.hash==='#position'){
      const panel=document.getElementById('position');
      if(panel){panel.tabIndex=-1;panel.focus({preventScroll:true});panel.scrollIntoView();}
    }
  },[release]);
  if(!release)return <Discovery releases={releases}/>;
  const filters=initialFilters();
  const list=releases.filter(r=>matches(r,filters));
  const index=list.indexOf(release);
  const query=index>=0?queryFor(filters):'';
  const previous=index>=0?list[index+1]:undefined,next=list[index-1];
  return <>
    <div className="month-pager">
      <a className="link" href={'/memes'+query+'#release-'+release.id}><Icon name="back"/> {query?'Results':'All memes'}</a>
      {previous&&<a className="link" href={pathFor(previous)+query} aria-label={'Older meme, $'+previous.ticker}>‹ ${previous.ticker}</a>}
      {next&&<a className="link" href={pathFor(next)+query} aria-label={'Newer meme, $'+next.ticker}>${next.ticker} ›</a>}
    </div>
    <Spotlight release={release} detail/>
    {children}
  </>;
}
