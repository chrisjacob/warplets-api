import {Icon} from './icon';
import {useRef,useState} from 'react';
import {Claims, doc, featured, format, PersonalStatus, positive, useFeed, usePortfolio, type Position} from './ecosystem';
import {isCurrent, pathFor, phaseDeadline, useSnapshotTime} from './release-data';
import {links} from './community-links';
import {short} from './wallet';
import {actionFor} from './home';
import {Facts} from './facts';
import {conceptFor} from './meme-catalogue';

const hasClaim=(p:Position)=>[p.vested,p.cards,p.stake,p.earn].some(positive);
const filters=['All','Staked','Vesting','Claims','Past releases'];
type Selection={filter:string;search:string;opened:string;more:boolean};
// Only the two sample portfolios use this short-lived view state. Search
// text and selections never go into URLs, storage or an account record.
const views=new Map<string,Selection>();
window.addEventListener('studio:community-clear',()=>views.clear());

function HoldingDetails({p}:{p:Position}){
  return <>
    <Facts items={[['Liquid in wallet',format(p.liquid)],['Staked',format(p.staked)],['Unvested presale',format(p.unvested)]]}/>
    <h4 id={'claims-'+p.ticker} tabIndex={-1}>Available to claim</h4>
    <Claims position={p}/>
    {positive(p.earn)&&<p className="small">See <a className="text" href="/earn#claims">Earn claims</a> for
      separate profile awards, deadlines and fees.</p>}
  </>;
}
function Holdings({positions}:{positions:Position[]}){
  const {releases}=useFeed();
  const input=useRef<HTMLInputElement>(null);
  const [key]=useState(()=>String(history.state?.studio??0)+':'+positions.length);
  const [state,set]=useState<Selection>(()=>views.get(key)??{filter:'All',search:'',opened:'',more:false});
  const {filter,search,opened,more}=state;
  const change=(patch:Partial<Selection>)=>{
    const next={...state,...patch};
    set(next);
    views.set(key,next);
    if(views.size>12)views.delete(views.keys().next().value!);
  };
  const byTicker=new Map(releases.map(r=>[r.ticker,r]));
  const needle=search.trim().replace(/^\$/,'').toLowerCase();
  const rows=positions.map(p=>({p,r:byTicker.get(p.ticker)!})).filter(({p,r})=>{
    if(filter==='Staked'&&!positive(p.staked)||filter==='Past releases'&&r.phase!=='historical'||
      filter==='Vesting'&&!positive(p.unvested)||filter==='Claims'&&!hasClaim(p)&&!positive(p.refund))return false;
    const subject=conceptFor(p.ticker);
    return !needle||[p.ticker,r.name,subject?.topic,subject?.character].some(text=>text?.toLowerCase().includes(needle));
  });
  const limit=more?rows.length:8;
  return <>
    <label className="hold-search">Find a holding
      <input ref={input} type="search" maxLength={48} autoComplete="off" placeholder="Ticker, name, topic or character"
        value={search} onChange={e=>change({search:e.target.value,more:false})}/></label>
    <div className="hold-filters" role="group" aria-label="Token positions">
      {filters.map(v=><button type="button" key={v} aria-pressed={filter===v} onClick={()=>change({filter:v,more:false})}>{v}</button>)}
    </div>
    <div className="hold-count"><span role="status">{rows.length?
      Math.min(limit,rows.length)+' of '+rows.length+' matching holdings':'No holdings match these filters.'}</span>
      {(search||filter!=='All')&&<button className="text" onClick={()=>{
        change({filter:'All',search:'',more:false,opened:''});input.current?.focus();
      }}>Reset filters</button>}</div>
    {rows.map(({p,r},index)=><article className="sample-holding holding" key={p.ticker} hidden={index>=limit}>
        <button aria-expanded={opened===p.ticker} aria-controls={'holding-'+p.ticker}
          onClick={()=>change({opened:opened===p.ticker?'':p.ticker})}>
          <strong>${p.ticker}</strong>
          <small>{r.phase==='historical'?'Ended':'Active'}</small>
          <span>{format(p.liquid)} liquid</span><b aria-hidden="true"><Icon name={opened===p.ticker?'minus':'plus'}/></b>
        </button>
        <div id={'holding-'+p.ticker} hidden={opened!==p.ticker}>
          {index<limit&&opened===p.ticker&&<div className="sample-amounts"><HoldingDetails p={p}/>
            <div className="actions">
              <a className="link" href={pathFor(r)}>View ${p.ticker} <Icon name="arrow"/></a>
              {positive(p.staked)&&<a className="link" href={'/stake?meme='+r.id+'#my-stakes'}>Manage or withdraw <Icon name="arrow"/></a>}
            </div></div>}
        </div>
      </article>)}
    {rows.length>8&&<button className="link" aria-expanded={more} onClick={()=>{
      change({more:!more});
      if(more)input.current?.focus();
      else requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.sample-holding:nth-of-type(9)>button')?.focus());
    }}>{more?'Show fewer':'Show all '+rows.length+' holdings'}</button>}
  </>;
}

export function Dashboard({alias,portrait}:{alias?:string;portrait?:import('react').ReactNode}){
  const {access,data,wallet}=usePortfolio();
  const {releases,months}=useFeed();
  const release=featured(releases);
  const deadline=phaseDeadline(release);
  const start=release.phase==='presale'?release.opensAt:release.activatedAt;
  const now=useSnapshotTime(deadline&&release.validUntil?Math.min(deadline,release.validUntil):release.validUntil);
  const event=release.phase==='presale'||release.phase==='launch';
  const reviewOnly=event&&(!start||!deadline||now<start||now>=deadline||!isCurrent(release,now)||!!release.deviations);
  if(!wallet)return null;
  const count=data?.cards.filter(c=>c.active).length;
  const nextRefund=data?.positions.find(p=>positive(p.refund));
  const claims=data?.positions.filter(hasClaim);
  const reward=claims?.[0];
  const position=nextRefund??reward;
  const [label,link,explanation]=nextRefund?['Review SOL refund','#claims-'+nextRefund.ticker,
    format(nextRefund.refund)+' SOL refundable from the presale. No purchase is needed.']:
    reward?['Review claims','#claims-'+reward.ticker,'Start with $'+reward.ticker+'. Review vested tokens and rewards separately.']:
    reviewOnly?['Check release status',pathFor(release)+'#event','The current terms or timing are unconfirmed. Review the latest release record.']:
    release.phase==='presale'&&access?.eligible!==true?['Check eligibility','/eligibility','Look up your public address without another signature.']:
    release.phase==='active'||release.phase==='historical'?['Explore Social',links.feed(),'Discover new ideas or respond with your own. A free profile is all you need to post.']:
    [actionFor(release),pathFor(release),release.phase==='upcoming'?'Start with the story and the planned terms. No funds are needed.':'Review this release and your options.'];
  return <div className="account">
    <div className="account-heading"><h1>My 10X<span>.</span></h1>
      <p className="kicker">{alias?
        <a className="account-person" href={links.profile}>{portrait}@{alias}</a>:
        <><span className="dot"/>{months?'Portfolio':'Signed in · '+short(wallet)}</>}</p></div>
    <section className="next"><div><p className="kicker">Up next</p><h2>{label}</h2><p>{explanation}</p>
      <a href={months&&position?'/memes/'+position.ticker.toLowerCase()+'#position':link} className="action">{link.startsWith('#')?'View amounts':'Explore'} <Icon name="arrow"/></a></div>
    </section>
    {months&&data&&<div className="asset-summary" role="group" aria-label="Portfolio overview">
      <a href="#holdings"><strong>{data.positions.length}</strong> Tokens</a>
      <a href="/cards#mine"><strong>{data.cards.length}</strong> Cards</a>
      <a href="/stake#my-stakes"><strong>{data.positions.filter(p=>positive(p.staked)).length}</strong> Stakes</a>
      <a href="/earn#claims"><strong>Earn</strong> Deadlines</a>
    </div>}
    <div className="balance-layout">
      <section><h3 id="holdings" tabIndex={-1}>My tokens</h3>
        {months&&data&&<p className="small">{claims?.length} with claims · {data.positions.filter(p=>positive(p.unvested)).length} vesting. Only liquid tokens are spendable.</p>}
        {!data?<PersonalStatus/>:!data.positions.length?<p>No token positions or claims in this snapshot.</p>:
          months?<Holdings positions={data.positions}/>:data.positions.map(p=><article key={p.ticker} className="holding">
            <p className="kicker">${p.ticker}</p>
            <HoldingDetails p={p}/>
          </article>)}
        {!months&&<p className="small">Only liquid tokens are spendable. Unvested tokens, amounts to claim and SOL refunds are shown separately.</p>}
        <a className="link" href={doc('/memes/vesting/')}>How vesting works <Icon name="external"/></a>
      </section>
      <section><h3>My status</h3>
        <Facts items={[
          ['Active Cards',count===undefined?'Unavailable':String(count)],
          ['Highest active Level',data?(data.highestLevel?data.highestLevel+'X':'None'):'Unavailable'],
          ['Long-Term Holder rank',access?.rank?'#'+access.rank:'Unconfirmed'],
          ['Presale list',access?.eligible==null?'Unknown':access.eligible?'Eligible':'Not listed'],
        ]}/>
        {access&&<p className="small">As of {new Date(access.asOf).toISOString().slice(0,19).replace('T',' ')} UTC. A rank alone does not confirm presale access.</p>}
        <div className="actions"><a className="link" href="/cards#mine">My Cards <Icon name="arrow"/></a><a className="link" href="/stake#my-stakes">My stakes <Icon name="arrow"/></a></div>
        <h3>Weekly Earn</h3>
        <p>Eligible posts and responses enter Earn automatically, including new work about past releases.</p>
        <p className="small">No stake required. Your highest usable Card at posting multiplies points.
          A Card already used by someone else this week can’t help until Monday at 00:00 UTC.
          Without a usable Card you start at 1X. Check weekly use on your profile.</p>
        <div className="actions"><a className="link" href={links.profile}>My profile <Icon name="arrow"/></a>
          <a className="link" href="/earn#score">My scores <Icon name="arrow"/></a></div>
      </section>
    </div>
  </div>;
}
