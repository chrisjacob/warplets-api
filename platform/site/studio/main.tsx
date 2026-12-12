import { lazy, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { EligibilityPage, Wallet } from './wallet';
import { Facts } from './facts';
import { Deferred } from './deferred';
import hero from './assets/warplet-exponential.webp';
import cardArt from './assets/cards-campaign.webp';
import './studio.css';

const LaunchExamples=lazy(()=>import('./launch').then(m=>({default:m.LaunchExamples})));
const StakePractice=lazy(()=>import('./stake-practice').then(m=>({default:m.StakePractice})));
const MarketExample=lazy(()=>import('./market').then(m=>({default:m.MarketExample})));
const Archive=lazy(()=>import('./archive').then(m=>({default:m.Archive})));
const ExamplePanel=lazy(()=>import('./examples').then(m=>({default:m.ExamplePanel})));

const links=[['/','Home'],['/memes','Memes'],['/cards','Cards'],['/stake','Stake'],['/earn','Earn']];
const path=location.pathname;
const page=links.find(([url])=>url===path)?.[1]??'Eligibility';
document.title=page+' · 10X.meme';
function Logo(){return <a className="logo" aria-label="10X.meme home" href="/">10X<span>.</span>meme</a>;}
function Arrow(){return <span className="arrow" aria-hidden="true">↗</span>;}
function Supply() {
  return <div className="box supply">
    <p className="kicker">01 / Founding meme</p>
    <h2>1 billion $10X</h2>
    <div className="distribution" aria-hidden="true"><i/><i/><i/><i/><i/></div>
    <Facts items={[['Presale','40% · 400M'],['Initial liquidity','40% · 400M'],['Cards','10% · 100M'],['Stake','5% · 50M'],['Earn or burn','5% · 50M'],['Founder allocation','0%']]}/>
    <p className="small">Proposed token supply. No transfer tax. The three reward pools release linearly over ten calendar months.</p>
  </div>;
}
function Home() {
  return <>
    <section className="hero"><img src={hero} alt="A purple astronaut stepping out above Earth" fetchPriority="high"/>
      <div className="wrap hero-copy">
        <p className="kicker"><span className="dot"/> Solana memecoin studio</p>
        <h1>Make memecoins<br/><span>long-term</span><br/>again.</h1>
        <p className="lead">One original meme each month. A collection of 1,000 upgradable Cards with every successful launch.</p>
        <div className="actions"><a className="action" href="/memes">Explore $10X <Arrow/></a>
          <a className="link" href="/eligibility">Check eligibility →</a></div>
      </div>
    </section>
    <div className="wrap">
      <section className="split block intro">
        <div><p className="kicker">Founding meme · Launch date pending</p><h2>10X Everything<span>.</span></h2>
          <p className="lead">$10X celebrates the people who turn an impossible idea into the next leap forward.</p>
          <p>The launch plan gives every presale participant one price, caps each wallet at 1% of supply and pairs all accepted SOL with tokens in locked liquidity.</p>
          <a className="link" href="/memes#presale">Try the presale simulator <Arrow/></a></div>
        <Supply/>
      </section>
      <section className="split block intro">
        <img className="campaign" src={cardArt} alt="10X Cards campaign illustration" loading="lazy"/>
        <div><p className="kicker">Collect · Upgrade · Keep</p><h2>10X Cards<span>.</span></h2>
          <p className="lead">Each Card has a Level from 1X to 10X. Its Level counts successful launches, so a skipped month never uses up a cycle.</p>
          <a className="action" href="/cards">Explore Cards <Arrow/></a></div>
      </section>
    </div>
  </>;
}
function Memes(){
  return <>
    <section className="split"><div><p className="kicker">Founding meme · Solana</p>
      <h1>$10X<span>.</span></h1><p className="lead">10X Everything. A celebration of exponential progress and human achievement.</p>
      <p>The presale has not opened. Dates, token address and pool are unconfirmed. No previous launches yet.</p>
      <a className="action" href="/eligibility">Check eligibility <Arrow/></a>
      <details><summary>How the planned presale works</summary>
        <p>Commit US$10–10,000 in SOL at the opening conversion rate. Withdraw before close. A successful sale requires at least 40 qualifying funded wallets and US$4,000–40,000 accepted.</p>
        <p>All buyers share one final price. Excess commitments are refundable. Presale tokens vest continuously over 30 days from successful public launch, with no upfront unlock.</p>
        <p>The founding sale targets three days with a one-year hard deadline. Closing early needs a published policy and verified settlement. No countdown has started.</p>
        <p>Regular presales would run for 48 hours. If one fails, participants can reclaim their commitments and the associated Card drop is cancelled.</p>
      </details>
    </div><Supply/></section>
    <Deferred label="launch simulator" anchors="presale trading close-result scenario quote-details spend"><LaunchExamples/></Deferred>
    <Deferred label="launch history"><Archive/></Deferred>
  </>;
}
const levels=[489,256,128,64,32,16,8,4,2,1];
function Cards(){
  const [level,setLevel]=useState(1);
  const [age,setAge]=useState(0);
  const [reroll,setReroll]=useState(false);
  return <>
    <section className="split intro"><div><p className="kicker">Founding collection · Mint unavailable</p>
      <h1>10X Cards<span>.</span></h1>
      <p className="lead">1,000 collectibles. Ten Levels. Each active, minted Card earns a Level-weighted share from every meme still releasing Card rewards.</p>
      <p>The founding mint may open before $10X. Utility begins only if the token launches successfully, which may never happen. Buying a Card does not grant automatic entry to its own presale.</p>
      <div className="actions"><a className="link" href="#collection">Browse sample Cards →</a>
        <a className="link" href="#pair-history">Follow an upgrade ↓</a></div>
      <details><summary>Mint price, ownership and refunds</summary>
        <p>The founding mint is a direct purchase of a transferable Card. The plan offers no discretionary refund, even if $10X never launches. Statutory rights are unaffected.</p>
        <p>Each collection will have one fixed SOL price plus buyer-paid network and mint costs. Price and marketplace links are pending. The planned primary limit is ten lifetime mints per wallet per collection. Secondary ownership is unrestricted.</p>
        <p>Regular mints are planned about 12 hours after a successful launch. Unsold Cards keep their original price. A late mint receives only the utility still remaining.</p>
      </details>
      <Deferred label="marketplace example" anchors="market"><MarketExample/></Deferred>
    </div><img className="campaign" src={cardArt} alt="Campaign concept for the founding Cards"/></section>
    <section className="split block"><div>
      <p className="kicker">Level explorer · Example</p><h2>Count launches.</h2>
      <p>Choose a minted Card and see what happens as more memes launch. A failed presale adds no cycle.</p>
      <label htmlFor="level">Card Level</label>
      <select id="level" value={level} onChange={e=>setLevel(Number(e.target.value))}>
        {levels.map((count,i)=><option key={i} value={i+1}>{i+1}X · {count} of 1,000 at mint</option>)}
      </select>
      <label htmlFor="age">Successful launches since activation · {age}</label>
      <input id="age" type="range" min={0} max={10} value={age} onChange={e=>setAge(Number(e.target.value))}/>
      <p className="small">After a transfer, any unclaimed balance stays with the Card. A seller could claim before sale. Ownership and unclaimed balances must be checked again before claiming.</p>
    </div><div className="box" aria-live="polite">
      <p className="kicker">{level}X · {levels[level-1]/10}% initial odds</p>
      <h3>{age<level?'Active':'Reward Period Complete'}</h3>
      <Facts items={[['Cycles remaining',String(Math.max(0,level-age))],['Reward weight',String(age<level?level:0)],['Can pair',age<10&&level<10?'Yes':'No']]}/>
      {age<10&&level<10?<><p>Pair two {level}X Cards you own from this collection. Your primary becomes {level+1}X. The second draws a fresh Level using the original odds. Both remain in your wallet. The clock stays the same.</p>
        <label className="ack"><input type="checkbox" checked={reroll} onChange={e=>setReroll(e.target.checked)}/>Also reroll Model, Backdrop and Symbol on the second Card</label>
        <strong>Upgrade fee · US${level*(reroll?2:1)}</strong></>:<p>{age>=10?'This collection has completed ten cycles. Your collectible and existing balance remain yours.':'10X is the highest Level.'}</p>}
    </div></section>
    <Deferred label="Card collection"><Archive cards/></Deferred>
    <Deferred label="reward example" anchors="example"><ExamplePanel section="cards"/></Deferred>
  </>;
}
function Stake(){
  return <><section className="split"><div><p className="kicker">Stake · $10X</p><h1>Stake<span>.</span></h1>
    <p className="lead">Stake claimed tokens to share that meme’s reward pool. Your share follows the amount staked, with no Card multiplier.</p>
    <p>There is no minimum ordinary stake or lockup. Withdraw any portion, including the full stake. Accrued rewards remain claimable.</p>
    <div className="actions"><a className="link" href="#stake-practice">Try staking ↓</a>
      <a className="link" href="#vault">Explore the reward vault ↓</a>
      <a className="link" href="/memes">Explore the token supply <Arrow/></a></div></div>
    <div className="box"><p className="kicker">Before launch</p><h2>50M $10X</h2>
      <Facts items={[['Reserve','5% of supply'],['Emission period','10 calendar months'],['Wallet balance','Unavailable'],['Staked','Unavailable'],['Claimable','Unavailable']]}/>
      <p className="small">No pool is live. Deposits, withdrawals and claims are disabled. Any founder seed stake will be disclosed separately.</p>
    </div></section>
    <Deferred label="staking simulator" anchors="stake-practice"><StakePractice/></Deferred>
    <Deferred label="reward example" anchors="example"><ExamplePanel section="stake"/></Deferred></>;
}
function Earn(){
  return <><section className="split"><div><p className="kicker">Weekly community rewards</p><h1>Earn<br/><span>or burn.</span></h1>
    <p className="lead">The weekly plan rewards up to 100 original contributions across all active memes. Unused allocations are burned.</p>
    <p>One submission per wallet per UTC day, with at least US$10 of the relevant meme staked at submission and settlement. Posts mature for 48 hours.</p>
    <p className="small">Submissions are closed. Social platform permissions and independent review are pending. No paid posting campaign is active.</p>
  </div><div className="box"><p className="kicker">Proposed assessment</p><h2>100 points</h2>
    <Facts items={[['Relevance','25'],['Originality and creativity','35'],['Community value','25'],['Organic impact','15']]}/>
    <p>At least 20 raw points are needed initially. The highest active Card Level at submission weights eligible scores. Without a Card the multiplier is 1.</p>
    <details><summary>Weekly settlement</summary><p>The global winners share each active token budget separately. A minimum denominator of 10,000 points limits payouts in quiet weeks. Factual and technical issues can be reviewed before settlement.</p></details>
  </div></section><Deferred label="reward example" anchors="example"><ExamplePanel section="earn"/></Deferred><a className="link" href="/stake#vault">Explore the reward vault →</a></>;
}
function App(){
  const [canRank,setCanRank]=useState(false);
  const [wallet,setWallet]=useState<string|null>(null);
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><div className="wrap mast"><Logo/>
      <nav aria-label="Main">{links.map(([url,label])=><a key={url} href={url} aria-current={url===path?'page':undefined}>{label}</a>)}</nav>
      <span className="preview">Local preview</span><Wallet wallet={wallet} setWallet={setWallet} canRank={canRank}/>
    </div></header>
    <main id="main" className={path==='/'?'':'wrap inner'}>
      {path==='/'?<Home/>:path==='/memes'?<Memes/>:path==='/cards'?<Cards/>:path==='/stake'?<Stake/>:path==='/earn'?<Earn/>:<EligibilityPage key={wallet} wallet={wallet} setCanRank={setCanRank}/>}
    </main>
    <footer className="wrap"><Logo/><p>Local preview · No live sales, trades or claims.</p><a className="link" href="/eligibility">Check eligibility →</a></footer>
  </>;
}
createRoot(document.getElementById('studio')!).render(<App/>);
