import {Icon} from './icon';
import {useState} from 'react';
import {Claims, doc, featured, format, PersonalStatus, positive, useFeed, usePortfolio, type Position} from './ecosystem';
import {isCurrent, pathFor, phaseDeadline, useSnapshotTime} from './release-data';
import {links} from './community-links';
import {short} from './wallet';
import {actionFor} from './home';
import {Facts} from './facts';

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
  const [filter,show]=useState('All');
  const [opened,open]=useState(positions[0]?.ticker);
  const rows=positions.map(p=>({p,r:releases.find(r=>r.ticker===p.ticker)!}));
  return <>
    <div className="hold-filters" role="group" aria-label="Token positions">
      {['All','Staked','Past releases'].map(v=><button key={v} aria-pressed={filter===v} onClick={()=>show(v)}>{v}</button>)}
    </div>
    {rows.filter(({p,r})=>filter==='Staked'?positive(p.staked):filter==='Past releases'?r.phase==='historical':true)
      .map(({p,r})=><article className="sample-holding holding" key={p.ticker}>
        <button aria-expanded={opened===p.ticker} aria-controls={'holding-'+p.ticker} onClick={()=>open(opened===p.ticker?'':p.ticker)}>
          <strong>${p.ticker}</strong>
          <small>{r.phase==='historical'?'Ended':'Active'}</small>
          <span>{format(p.liquid)} liquid</span><b aria-hidden="true"><Icon name={opened===p.ticker?'minus':'plus'}/></b>
        </button>
        <div id={'holding-'+p.ticker} hidden={opened!==p.ticker}>
          {opened===p.ticker&&<div className="sample-amounts"><HoldingDetails p={p}/>
            <a className="link" href={pathFor(r)}>View ${p.ticker} <Icon name="arrow"/></a></div>}
        </div>
      </article>)}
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
  const reward=data?.positions.find(p=>[p.vested,p.cards,p.stake,p.earn].some(positive));
  const position=nextRefund??reward;
  const [label,link,explanation]=nextRefund?['Review SOL refund','#claims-'+nextRefund.ticker,
    format(nextRefund.refund)+' SOL refundable from the presale. No purchase is needed.']:
    reward?['Review claims','#claims-'+reward.ticker,'Check the amount that has vested and each reward source before claiming.']:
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
    <div className="balance-layout">
      <section><h3>My tokens</h3>
        {!data?<PersonalStatus/>:!data.positions.length?<p>No token positions or claims in this snapshot.</p>:
          months?<Holdings positions={data.positions}/>:data.positions.map(p=><article key={p.ticker} className="holding">
            <p className="kicker">${p.ticker}</p>
            <HoldingDetails p={p}/>
          </article>)}
        <p className="small">Only liquid tokens are spendable. Unvested tokens, amounts to claim and SOL refunds are shown separately.</p>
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
