import { useEffect, useState, type FormEvent } from 'react';
import { Facts } from './launch';

type Step={at:number;label:string;staked:string;liquid:string;paid:string;claimable:string;pool:string;founderStake:string};
type Report={start:number;close:number;reviewAt:number;qaAt:number;settledAt:number;
  model:string;breakdown:{raw:number;level:number;points:number;rankScaled:number;
    relevance:number;originality:number;community:number;impact:number;awards:string[]}[];
  promptVersion:string;influenceBps:number;submissions:number;winners:number;points:number;denominator:number;threshold:number;
  budgets:{meme:string;accrued:string;paid:string;toBurn:string}[]};
type Amounts={claimed:string;claimable:string};
type Mark={at:number;nanoUsd:string;usdCents:string};
type Sample='missing'|'stale'|'current';
type Rewards={
  vault:Amounts & {at:number;owned:number;cards:Amounts;earn:Amounts;stake:Amounts};
  prices:Record<Sample,{current:Mark|null;hypotheticalHigh:Mark|null}>;
};
type Example={qa:{report:Report;reviewRounds:number;integrityExclusions:number;stakeExclusions:number;
  assessed:number;correctedIssues:number};rewards:Rewards;simulation:true;executable:false;timeline:Step[];review:Report;multiToken:Report;
  card:{nextSubmissionLevel:number;levelAtSubmission:number;prior:string;transferred:string;paid:string;remaining:string}};

export function quantity(units:string) {
  const n=BigInt(units);
  const digits=String(n%1_000_000_000n).padStart(9,'0').replace(/0+$/,'');
  return (n/1_000_000_000n).toLocaleString('en-US')+(digits?'.'+digits:'');
}
function RewardVault({rewards}:{rewards:Rewards}) {
  const [sample,select]=useState<Sample>('missing');
  const {vault,prices}=rewards;
  const {current,hypotheticalHigh:high}=prices[sample];
  const stamp=(at:number)=>new Date(at*1000).toISOString().slice(0,10)+' UTC';
  const money=(mark:Mark|null)=>{
    if (!mark) return 'Unavailable';
    const cents=BigInt(mark.usdCents);
    if (!cents&&BigInt(vault.claimable)>0n) return '< US$0.01';
    return 'US$'+(cents/100n).toLocaleString('en-US')+'.'+String(cents%100n).padStart(2,'0');
  };
  return <>
    <div><p className="kicker">Simulation · {stamp(vault.at)}</p>
      <h2>Reward vault<span>.</span></h2>
      <p className="lead">See what the same participant could claim after leaving the stake pool.</p>
      <p>They still own one Card. The buyer of their other Card received its unpaid rewards. The balances below exclude presale tokens and withdrawn stake.</p>
      <label htmlFor="vault-prices">Illustrative price history</label>
      <select id="vault-prices" value={sample} onChange={e=>select(e.target.value as Sample)}>
        <option value="missing">No price data</option>
        <option value="current">Complete sample</option>
        <option value="stale">Stale sample</option>
      </select>
      <div aria-live="polite">
        <Facts items={[['Current example value',money(current)],['Hypothetical value at ATH',money(high)],['Realised proceeds','Unknown']]}/>
        {sample==='stale'&&<p className="small">The last sample is stale. Both estimates are hidden.</p>}
        {current&&high&&<p className="small">Sample price US${quantity(current.nanoUsd)} on {stamp(current.at)}. Sample all-time high US${quantity(high.nanoUsd)} on {stamp(high.at)}.</p>}
      </div>
      <p className="small">Both estimates use the same unclaimed quantity. Tokens may have accrued after the high. These test prices say nothing about a possible sale, profit or future returns.</p>
    </div>
    <div className="box vault-totals">
      <p className="kicker">Claimable · $10X example</p>
      <strong>{quantity(vault.claimable)}</strong>
      <Facts items={[['Cards',quantity(vault.cards.claimable)],['Stake',quantity(vault.stake.claimable)],['Earn',quantity(vault.earn.claimable)]]}/>
      <details><summary>Previously claimed $10X</summary>
        <Facts items={[['Cards',quantity(vault.cards.claimed)],['Stake',quantity(vault.stake.claimed)],['Earn',quantity(vault.earn.claimed)],['Total claimed',quantity(vault.claimed)]]}/>
      </details>
      <p className="small">Claims are disabled. This example is separate from any connected wallet.</p>
    </div>
  </>;
}

function Position({steps}:{steps:Step[]}) {
  const [selected,setSelected]=useState(0);
  const row=steps[selected];
  return <div className="box">
    <label htmlFor="step">Wallet activity</label>
    <select id="step" value={selected} onChange={e=>setSelected(Number(e.target.value))}>
      {steps.map((s,i)=><option key={s.at} value={i}>{i+1}. {s.label}</option>)}
    </select>
    <div aria-live="polite"><p className="small">{new Date(row.at*1000).toISOString().slice(0,10)} UTC · $10X units</p>
      <Facts items={[
        ['In wallet',quantity(row.liquid)],['Staked',quantity(row.staked)],
        ['Total pool',quantity(row.pool)],['Founder seed',quantity(row.founderStake)],
        ['Stake rewards due',quantity(row.claimable)],['Stake rewards claimed',quantity(row.paid)],
      ]}/></div>
    <div className="actions sequence">
      <button className="text" disabled={!selected} onClick={()=>setSelected(selected-1)}>← Previous</button>
      <button className="text" disabled={selected===steps.length-1} onClick={()=>setSelected(selected+1)}>Next →</button>
    </div>
  </div>;
}
function WinnerMath({week}:{week:Report}) {
  const [index,choose]=useState(0);
  const row=week.breakdown[index];
  if(!row)return null;
  return <details className="winner-math">
    <summary>How each award was calculated</summary>
    <p>Simulated scoring with {week.model} and prompt {week.promptVersion}. The minimum applies before Card weighting.</p>
    {week.breakdown.length>1&&<>
      <label htmlFor="winner">Final ranking</label>
      <select id="winner" value={index} onChange={e=>choose(Number(e.target.value))}>
        {week.breakdown.map((w,i)=><option key={i} value={i}>#{i+1} · {w.points} points</option>)}
      </select>
    </>}
    <Facts items={[
      ['Relevance',row.relevance+' / 25'],['Originality',row.originality+' / 35'],
      ['Community value',row.community+' / 25'],['Organic impact',row.impact+' / 15'],
      ['Raw score',row.raw+' / 100'],['Card factor at entry',row.level+'×'],
      ['Ranking influence',week.influenceBps/100+'%'],['Ranking score',String(row.rankScaled/10000)],
      ['Reward points',row.raw+' × '+row.level+' = '+row.points],
    ]}/>
    <p>The award uses the full Card factor. This entry receives {row.points} of {week.denominator.toLocaleString('en-US')} shares from each budget. Each award rounds down to whole token units at nine decimals.</p>
    <Facts items={week.budgets.map((b,i)=>['$'+b.meme+' award',quantity(row.awards[i])])}/>
  </details>;
}
function Weekly({data}:{data:Example}) {
  const [example,choose]=useState('one');
  const {qa}=data;
  const week=example==='qa'?qa.report:example==='two'?data.multiToken:data.review;
  const date=(ts:number)=>new Date(ts*1000).toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  return <div className="box">
    <label htmlFor="report">Synthetic weekly report</label>
    <select id="report" value={example} onChange={e=>choose(e.target.value)}>
      <option value="one">One original meme</option><option value="two">Two overlapping budgets</option>
      <option value="qa">Technical correction</option>
    </select>
    <div aria-live="polite">
      <p className="small">Submissions from {date(week.start)} until {date(week.close)} at 00:00 UTC</p>
      {example==='qa'&&<div className="review-steps">
        <p><b>{date(week.reviewAt)} · Provisional review</b><br/>
          One removed post was excluded. The other {qa.assessed} received simulated scores after 48 hours.</p>
        <p><b>{date(week.qaAt)} · Correction</b><br/>
          A technical report identified a capture error. A reviewer corrected the evidence, reran the full cohort and approved the new results.</p>
        <p><b>{date(week.settledAt)} · Settlement</b><br/>
          One participant withdrew their stake. The final check excluded their entry before ranking.</p>
        <Facts items={[['Review rounds',String(qa.reviewRounds)],['Resolved issues',String(qa.correctedIssues)],
          ['Excluded before scoring',String(qa.integrityExclusions)],['Below stake minimum',String(qa.stakeExclusions)]]}/>
      </div>}
      <Facts items={[['Contributions',String(week.submissions)],['Winners',String(week.winners)],
        ['Minimum raw score',week.threshold+' / 100'],['Points / denominator',week.points+' / '+week.denominator.toLocaleString('en-US')]]}/>
      <WinnerMath key={example} week={week}/>
      {week.budgets.map(b=><div className="allocation" key={b.meme}>
        <p className="kicker">${b.meme} · Example units</p>
        <Facts items={[['Emitted',quantity(b.accrued)],['Awarded',quantity(b.paid)],['To burn',quantity(b.toBurn)]]}/>
      </div>)}
    </div>
    <p className="small">All scores and posts are synthetic. There were no model calls, token payouts or burns.</p>
  </div>;
}
const notes={
  stake:['Follow a stake.', 'A sample participant stakes 100,000 claimed tokens. A 200,000-token founder stake shares the pool on the same terms. Follow the changes as the participant earns a weekly award, withdraws part of the stake, claims and exits.'],
  cards:['Rewards move with the Card.', 'A sample holder upgrades a Card and submits a contribution, then transfers the Card. The buyer can claim its full balance. The seller keeps the Level already recorded for that submission.'],
  earn:['Follow the points.', 'In the first example a score of 80 and a 2X Card give 160 points. The winner receives 160 of 10,000 shares. Switch examples to see two budgets share the same global winners or follow a technical correction through review and settlement.'],
};
export function ExamplePanel({section}:{section:keyof typeof notes}) {
  const [data,setData]=useState<Example|null>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/studio/example',{signal:controller.signal,redirect:'error',cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error();return r.json();})
      .then(value=>{if(value.simulation!==true||value.executable!==false)throw Error();setData(value);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    return ()=>controller.abort();
  },[]);
  const [title,description]=notes[section];
  return <><section className="split block" id="example">
    <div><p className="kicker">Local simulation</p><h2>{title}</h2>
      <p>{description}</p><p className="small">These figures come from test accounts. They have no market value and do not reflect your wallet or predict returns.</p></div>
    {!data?<p role="status">{error?'Example unavailable.':'Loading example…'}</p>:
      section==='stake'?<Position steps={data.timeline}/>:section==='earn'?<Weekly data={data}/>:<div className="box">
        <p className="kicker">Simulated transfer · $10X</p>
        <Facts items={[['Seller’s first submission',data.card.levelAtSubmission+'X'],
          ['Seller’s next submission',data.card.nextSubmissionLevel+'X'],['Before transfer',quantity(data.card.prior)],
          ['After transfer',quantity(data.card.transferred)],['Buyer claims',quantity(data.card.paid)],['Still available',quantity(data.card.remaining)]]}/>
        <a className="link" href="/earn#example">See the weekly award →</a>
      </div>}
  </section>
  {section==='stake'&&<section id="vault" className="split block">
    {data?<RewardVault rewards={data.rewards}/>:<p>{error?'Reward example unavailable.':'Loading balances…'}</p>}
  </section>}</>;
}

function source() {
  const label=new URLSearchParams(location.search).get('source');
  return label&&['meteora','nft-collectors','long-term-holders','fomo','warplets'].includes(label)?label:'studio';
}
export function AnnouncementDemo() {
  const [consent,agree]=useState(false);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function send(e:FormEvent) {
    e.preventDefault();
    if (!consent||busy)return;
    setBusy(true);
    try {
      const response=await fetch('/api/studio/announcements/signup',{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',credentials:'omit',
        body:JSON.stringify({email:'demo@example.com',source:source(),terms:'studio-launch-v1',consent}),
      });
      if(response.status!==202)throw Error();
      setMessage('Demo request recorded. No email was sent or subscription created.');
      agree(false);
    } catch {setMessage('The demo is unavailable. No email was sent.');}
    finally {setBusy(false);}
  }
  return <details className="announcements">
    <summary>Launch announcement demo</summary>
    <p>Try the opt-in with a reserved test address. The example uses a confirmation step and supports unsubscribe. The preview cannot send email.</p>
    <form onSubmit={send}>
      <label className="ack"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>Use demo@example.com to test launch updates. Include the campaign label “{source()}”.</label>
      <button className="action" disabled={!consent||busy}>Test opt-in</button>
      <p className="result" role="status">{message}</p>
    </form>
  </details>;
}
