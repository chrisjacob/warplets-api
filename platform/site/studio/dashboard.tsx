import {Claims, doc, featured, format, PersonalStatus, positive, useFeed, usePortfolio} from './ecosystem';
import {pathFor} from './release-data';
import {short} from './wallet';
import {actionFor} from './home';
import {Facts} from './facts';

export function Dashboard(){
  const {access,data,wallet}=usePortfolio();
  const {releases}=useFeed();
  const release=featured(releases);
  if(!wallet)return null;
  const count=data?.cards.filter(c=>c.active).length;
  const active=releases.filter(r=>r.phase==='active');
  const eligible=active.some(r=>data?.submission.eligibleTickers.includes(r.ticker));
  const daily=!data?'Unavailable':!active.length?'Closed':!data.submission.available?'No entries left':
    eligible?'Available':'Stake unconfirmed';
  const nextRefund=data?.positions.find(p=>positive(p.refund));
  const reward=data?.positions.find(p=>[p.vested,p.cards,p.stake,p.earn].some(positive));
  const [label,link,explanation]=nextRefund?['Review SOL refund','#claims-'+nextRefund.ticker,
    format(nextRefund.refund)+' SOL refundable from the presale. No purchase is needed.']:
    reward?['Review claims','#claims-'+reward.ticker,'Check the amount that has vested and each reward source before claiming.']:
    release.phase==='presale'&&access?.eligible!==true?['Check eligibility','/eligibility','Look up your public address without another signature.']:
    data?.submission.available&&eligible?['Review today’s entry','/earn#submit','One entry per wallet today across all memes.']:
    [actionFor(release),pathFor(release),release.phase==='upcoming'?'Start with the story and the planned terms. No funds are needed.':'Review this release and your options.'];
  return <div className="account">
    <div className="account-heading"><h1>My 10X<span>.</span></h1>
      <p className="kicker"><span className="dot"/>{access?.simulation?'Sample wallet':'Signed in'} · {short(wallet)}</p></div>
    <section className="next"><div><p className="kicker">Up next</p><h2>{label}</h2><p>{explanation}</p>
      <a href={link} className="action">{link.startsWith('#')?'View amounts':'Explore'} →</a></div>
    </section>
    <div className="balance-layout">
      <section><h3>My tokens</h3>
        {!data?<PersonalStatus/>:!data.positions.length?<p>No token positions or claims in this snapshot.</p>:
          data.positions.map(p=><article key={p.ticker} className="holding">
            <p className="kicker">${p.ticker}</p>
            <Facts items={[['Liquid in wallet',format(p.liquid)],['Staked',format(p.staked)],['Unvested presale',format(p.unvested)]]}/>
            <h4 id={'claims-'+p.ticker}>Available to claim</h4>
            <Claims position={p}/>
          </article>)}
        <p className="small">Only liquid tokens are spendable. Unvested tokens, amounts to claim and SOL refunds are shown separately.</p>
        <a className="link" href={doc('/memes/vesting/')}>How vesting works ↗</a>
      </section>
      <section><h3>My status</h3>
        <Facts items={[
          ['Active Cards',count===undefined?'Unavailable':String(count)],
          ['Highest active Level',data?(data.highestLevel?data.highestLevel+'X':'None'):'Unavailable'],
          ['Earn multiplier',data?(data.highestLevel||1)+'X':'Unavailable'],
          ['Long-Term Holder rank',access?.rank?'#'+access.rank:'Unconfirmed'],
          ['Local presale list',access?.eligible==null?'Unknown':access.eligible?'Eligible':'Not listed'],
          ['Today’s entry',daily],
        ]}/>
        {access&&<p className="small">Local snapshot · {new Date(access.asOf).toISOString().slice(0,19).replace('T',' ')} UTC. A rank alone does not confirm presale access.</p>}
        <div className="actions"><a className="link" href="/cards#mine">My Cards →</a><a className="link" href="/stake#my-stakes">My stakes →</a></div>
      </section>
    </div>
  </div>;
}
