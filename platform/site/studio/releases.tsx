import {Icon} from './icon';
import './releases.css';
import {links} from './community-links';
import {lazy, useEffect, useState} from 'react';
import {Deferred} from './deferred';
import participation from '../../studio/participation-v3.json';
import {Claims, doc, format, PersonalStatus, standard, useFeed, usePortfolio} from './ecosystem';
import {Facts, quantity} from './facts';
import {isCurrent, pathFor, useReleaseTime, type Release} from './release-data';
import art from './assets/warplet-exponential.webp';

const LaunchExamples=lazy(()=>import('./launch').then(m=>({default:m.LaunchExamples})));
const Archive=lazy(()=>import('./archive').then(m=>({default:m.Archive})));
const ReleaseEvent=lazy(()=>import('./release-event').then(m=>({default:m.ReleaseEvent})));
const StakePanel=lazy(()=>import('./participate').then(m=>({default:m.StakePanel})));
const MonthlyReleases=lazy(()=>import('./monthly-releases'));

const phases={upcoming:'Upcoming',presale:'Presale',launch:'Public launch',active:'Active',historical:'Reward Period Complete'};
const action={upcoming:'Explore',presale:'Review presale',launch:'Review launch',active:'View',historical:'Revisit'};
const dollars=(range:number[])=>'US$'+range.map(n=>n.toLocaleString('en-US')).join('–');
const date=(ms:number)=>new Date(ms).toISOString().slice(0,16).replace('T',' ')+' UTC';
const hasEvent=(r:Release)=>r.phase==='presale'||r.phase==='launch';

function LaunchPlan() {
  return <details className="release-plan">
    <summary>How the planned presale works</summary>
    <p>Commit {dollars(standard.commitmentUsd)} in SOL at the opening conversion rate. Withdraw before close. At least {standard.minWallets} eligible wallets must fund {dollars(standard.raiseUsd)} in accepted commitments.</p>
    <p>Everyone pays the same final price. Commitments are allocated proportionally up to {standard.capPercent}% of supply per wallet. Excess SOL is refundable. Tokens vest continuously over {standard.vestingDays} days from public launch, with no upfront unlock.</p>
    <p>The founding sale targets {participation.presale.targetHours} hours. Early closing requires all funding conditions and at least {participation.presale.noticeHours} hours’ notice. Missing the announced instant requires fresh notice for another early close. The one-year deadline stays fixed.</p>
    <p>The window starts at close and ends {participation.presale.recoveryMinutes} minutes after closing. Public trading must start before the window ends. A delayed check cannot extend it. If the opening or recovery of funds is unknown, refunds wait for reconciliation.</p>
    <p>Regular sales last {standard.presaleHours} hours. If you qualify through a Card, hold the same active Card each time you add funds and at closing. You can regain eligibility by getting it back before closing. It cannot qualify a second buyer.</p>
    <p>If eligibility at closing cannot be verified, the sale is cancelled. Once non-opening is confirmed, remaining commitments are refundable in full. There is no rollover. A failed regular sale cancels its Card drop.</p>
    <a href={doc('/memes/commitments/')} className="link">Commitments and refunds <Icon name="external"/></a>
  </details>;
}

function ReleaseCover({release:r,detail=false}:{release:Release;detail?:boolean}) {
  const founding=r.id==='10x';
  const Heading=detail?'h1':'h2';
  const upcoming=r.phase==='upcoming';
  return <section className={'release-cover'+(hasEvent(r)&&detail?' release-compact':'')}>
    {founding&&<img src={art} alt="Purple astronaut above Earth" fetchPriority="high"/>}
    <div className="release-title">
      <p className="kicker"><i className="dot"/>{founding?'Founding meme':'10X Meme'} · {phases[r.phase]}</p>
      <Heading>${r.ticker}</Heading>
      <p className="lead">{r.name}<span>.</span></p>
      {r.story&&<p>{r.story}</p>}
      {upcoming&&<p className="release-date">{r.opensAt?'Presale scheduled for '+date(r.opensAt):'Launch date pending · No sale open'}</p>}
      <div className="actions">
        {!detail?<a className="action" href={pathFor(r)}>{action[r.phase]} ${r.ticker} <span aria-hidden="true"><Icon name="arrow"/></span></a>:
          upcoming?<a className="action" href="/eligibility">Check eligibility <Icon name="arrow"/></a>:
          <a className="action" href={hasEvent(r)?'#event':'#position'}>{hasEvent(r)?action[r.phase]:'Holdings & claims'} <Icon name="down"/></a>}
        {upcoming&&(!detail?<a className="link" href="/eligibility">Check eligibility <Icon name="arrow"/></a>:
          <a className="link" href={doc('/memes/eligibility/')}>How eligibility works <Icon name="external"/></a>)}
      </div>
      {upcoming&&detail&&<p className="small">Public address only. No wallet connection, signature or fee.</p>}
    </div>
  </section>;
}

function MarketRow({release:r}:{release:Release}) {
  const now=useReleaseTime(r);
  const fdv=r.market&&isCurrent(r,now)?quantity(r.market.fdv)+' SOL':'Unavailable';
  return <a className="release-row" href={pathFor(r)}>
    <strong>${r.ticker}</strong><span>{r.name}</span>
    <span>{r.activatedAt?date(r.activatedAt):phases[r.phase]}</span>
    <span>FDV · {fdv}</span><b aria-hidden="true"><Icon name="arrow"/></b>
  </a>;
}

function Library({releases,phase}:{releases:Release[];phase:'active'|'historical'}) {
  const list=releases.filter(r=>r.phase===phase);
  const active=phase==='active';
  return <section className="release-shelf">
    <h2>{active?'Active memes':'Launch history'}</h2>
    {list.length?list.map(item=><MarketRow key={item.id} release={item}/>):<p>{active?
      'No active memes yet. After launch, compare market values and explore rewards here.':
      'No past releases yet. Once rewards end, each meme keeps its place in Long-Term Holder rankings.'}</p>}
  </section>;
}

function Discovery({releases}:{releases:Release[]}) {
  const featured=releases.find(hasEvent)??releases.find(r=>r.phase==='upcoming');
  return <>
    <div className="release-intro">
      <h1>Memes<span>.</span></h1>
      <a className="link" href={doc('/memes/releases/')}>How releases work <Icon name="external"/></a>
    </div>
    {featured&&<ReleaseCover release={featured}/>}
    {releases.filter(r=>r!==featured&&(hasEvent(r)||r.phase==='upcoming')).map(r=>
      <a key={r.id} className="release-row" href={pathFor(r)}><strong>${r.ticker}</strong>{r.name} · {phases[r.phase]} <Icon name="arrow"/></a>)}
    <Library releases={releases} phase="active"/>
    <Library releases={releases} phase="historical"/>
    {featured?.phase==='upcoming'&&!featured.deviations&&<LaunchPlan/>}
    <Examples/>
  </>;
}

function Supply({release:r}:{release:Release}) {
  const a=standard.allocation;
  return <div className="box supply">
    <p className="kicker">Planned supply · ${r.ticker}</p>
    <h2>{standard.supply.toLocaleString('en-US')}</h2>
    <div className="distribution" aria-hidden="true"><i/><i/><i/><i/><i/></div>
    <Facts items={[
      ['Presale',a.presale+'%'],['Permanent initial liquidity',a.liquidity+'%'],
      ['Card rewards',a.cards+'%'],['Stake rewards',a.stake+'%'],['Earn or Burn',a.earn+'%'],['Founder allocation',a.founder+'%'],
    ]}/>
    <p className="small">The plan pairs all accepted SOL with tokens in permanently locked initial liquidity. Prices can still collapse.</p>
  </div>;
}

function Position({ticker}:{ticker:string}) {
  const {wallet,data}=usePortfolio();
  const position=data?.positions.find(p=>p.ticker===ticker);
  return <div id="position" className="box">
    <p className="kicker">Your ${ticker}</p><h2>Holdings & claims</h2>
    {position&&wallet?<><Facts items={[
      ['Liquid',format(position.liquid)],['Staked',format(position.staked)],['Unvested',format(position.unvested)],
    ]}/><Claims position={position}/></>:data?<p>No recorded position.</p>:<PersonalStatus/>}
    <a className="link" href={doc('/memes/vesting/')}>How vesting works <Icon name="external"/></a>
  </div>;
}

function TradingHistory({release:r}:{release:Release}) {
  const now=useReleaseTime(r);
  const {market}=r;
  const {posts,months}=useFeed();
  const earn=months?'/earn?meme='+r.id:'/earn';
  const highlights=posts.filter(p=>p.ticker===r.ticker&&p.settled).slice(0,2);
  const legacy=r.phase==='historical';
  return <>
    <section className="split block release-info">
      <div><p className="kicker">{legacy?'Reward Period Complete':'Active meme'}</p>
        <h2>Market history</h2>
        {market&&r.asOf&&r.asOf<=now?<><Facts items={[
          ['Opening FDV',quantity(market.openFdv)+' SOL'],
          ['Peak FDV',quantity(market.highFdv)+' SOL'],
          ['Current FDV',isCurrent(r,now)?quantity(market.fdv)+' SOL':'Stale · unavailable'],
        ]}/><p className="small">Snapshot · {date(r.asOf)}. FDV values the full supply at the observed price. Peak values are historical.</p></>:
          <p>Market data unavailable.</p>}
        {legacy&&<p>New rewards have ended. Claimed tokens held in a wallet or staked can still count toward Long-Term Holder status.</p>}
        <a className="link" href={doc('/memes/holders/')}>Long-Term Holder rankings <Icon name="external"/></a>
      </div>
      <div className="box"><p className="kicker">Community</p><h3>Creator highlights</h3>
        {highlights.length?highlights.map(p=><p key={p.url||p.week+'-'+p.rank}><strong>{p.author}</strong> · {p.excerpt}</p>):<p>No settled creator highlights yet.</p>}
        <div className="actions"><a className="link" href={earn+'#weekly'}>Weekly results <Icon name="arrow"/></a>
          <a className="link" href={earn+'#submit'}>Explore Earn <Icon name="arrow"/></a></div>
      </div>
    </section>
    <Deferred label="staking"><StakePanel ticker={r.ticker} embedded/></Deferred>
  </>;
}

function Detail({release:r}:{release:Release}) {
  const upcoming=r.phase==='upcoming';
  const {months}=useFeed();
  return <>
    <div className="topic-actions">
      <a className="link" href={links.feed(r.id)}>See all posts about {r.name} <Icon name="arrow"/></a>
      <a className="option" href={links.compose(r.id)}>Post about ${r.ticker}</a>
      {r.phase==='historical'&&<p>This topic stays open. New work can qualify for current rewards.</p>}
    </div>
    {!months&&<>
      <a href="/memes" className="link release-back"><Icon name="back"/> All memes</a>
      <ReleaseCover release={r} detail/>
    </>}
    {r.deviations&&<p className="event-warning"><strong>Changes from the 10X Standard</strong> · {r.deviations}</p>}
    {hasEvent(r)&&<Deferred label="launch window" anchors="event"><ReleaseEvent release={r}/></Deferred>}
    <section className="split block release-info">
      <div>
        <p className="kicker">Release guide</p>
        <h2>{upcoming?'Before launch':'Launch record'}</h2>
        {upcoming&&<p>{r.id==='10x'?'Founding access uses a curated list of Solana wallets. A Card alone does not guarantee entry. The founder can open this presale while Cards remain unsold.':'Check the published eligibility rules before committing.'}</p>}
        {!r.deviations&&(months?
          <p>Presale vesting lasts {standard.vestingDays} days and community rewards run for {standard.rewardMonths} months from launch.</p>:
          <p>Under the plan, presale tokens vest over {standard.vestingDays} days from actual public launch. Community rewards run for {standard.rewardMonths} months.</p>)}
        <Facts items={[
          ['Public launch',r.activatedAt?date(r.activatedAt):'Unconfirmed'],
          ['Token address',months?'No real token':r.mint??'Not published'],
        ]}/>
        <div className="actions">
          <a className="link" href={doc('/archive/'+r.spec+'/')}>{r.deviations?'Baseline rules':'Launch rules'} <Icon name="external"/></a>
          <a className="link" href={doc('/memes/protection/')}>Trading fees <Icon name="external"/></a>
        </div>
        {upcoming&&!r.deviations&&<LaunchPlan/>}
      </div>
      {upcoming&&!r.deviations?<Supply release={r}/>:<Position key={r.id} ticker={r.ticker}/>}
    </section>
    {(r.phase==='active'||r.phase==='historical')&&!r.deviations&&<TradingHistory release={r}/>}
    {!months&&r.id==='10x'&&!r.deviations&&<Examples/>}
  </>;
}

// The legacy lab stays opt-in. Lazy imports and synthetic history are skipped
// until requested, including when navigating directly to a saved example.
const anchors='presale trading close-result scenario quote-details spend';
const linkedExample=()=>[...anchors.split(' '),'history'].includes(location.hash.slice(1));
function Examples() {
  const [open,setOpen]=useState(linkedExample);
  useEffect(()=>{
    const follow=()=>{if(linkedExample())setOpen(true);};
    window.addEventListener('hashchange',follow);
    return ()=>window.removeEventListener('hashchange',follow);
  },[]);
  return <details id="release-examples" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Presale calculator, trading fees and launch history</summary>
    {open&&<>
      <p>Compare how demand and timing affect allocations, refunds and trading costs. These calculations exclude live orders.</p>
      <Deferred label="launch calculator" anchors={anchors}><LaunchExamples/></Deferred>
      <Deferred label="launch history"><Archive/></Deferred>
    </>}
  </details>;
}

export function Memes({releases,slug}:{releases:Release[];slug?:string}) {
  const {months}=useFeed();
  const selected=releases.find(r=>r.id===slug);
  if(months&&(!slug||selected))return <MonthlyReleases releases={releases} release={selected}>
    {selected&&<Detail release={selected}/>}
  </MonthlyReleases>;
  if(!slug)return <Discovery releases={releases}/>;
  return selected?<Detail release={selected}/>:<><h1>Meme unavailable</h1><a className="link" href="/memes"><Icon name="back"/> All memes</a></>;
}
