import {lazy, useEffect, useState} from 'react';
import {Claims, doc, format, PersonalStatus, standard, usePortfolio, type Collectible} from './ecosystem';
import {Deferred} from './deferred';
import {Facts} from './facts';
import art from './assets/cards-campaign.webp';
import preview from './preview-v1.json';
import './cards.css';

const Archive=lazy(()=>import('./archive').then(m=>({default:m.Archive})));
const Market=lazy(()=>import('./market').then(m=>({default:m.MarketExample})));
const Example=lazy(()=>import('./examples').then(m=>({default:m.ExamplePanel})));
const levels=standard.levels;
function Upgrade({level}:{level:number}){
  const [reroll,choose]=useState(false);
  return <div className="upgrade">
    <p><strong>Primary → {level+1}X.</strong> Its artwork stays the same. The second Card gets a random Level using the original mint odds. Both stay in your wallet.</p>
    <p>The second Card can go down, stay the same or go up. A lower result could end its utility immediately. Neither Card restarts its reward period.</p>
    <label className="ack"><input type="checkbox" checked={reroll} onChange={e=>choose(e.target.checked)}/>
      Also reroll Model, Backdrop and Symbol on the second Card only</label>
    <strong>Upgrade fee · US${level*(reroll?2:1)}</strong>
    <p className="small">Both results are final. Network costs and verifiable randomness still need confirmation. Upgrades are unavailable.</p>
  </div>;
}

function LevelStudy(){
  const [level,select]=useState(1);
  const [age,change]=useState(0);
  return <section className="split block" id="level-study">
    <div><p className="kicker">Example · Successful launch cycles</p>
      <h2>Try a pairing<span>.</span></h2>
      <p>This example counts successful launches since the collection’s meme launched. Failed launches and skipped months don’t advance the clock. Only minted, active Cards can accrue rewards.</p>
      <label htmlFor="level">Pair two Cards of the same Level and collection</label>
      <select id="level" value={level} onChange={e=>select(Number(e.target.value))}>
        {levels.map((count,i)=><option key={i} value={i+1}>{i+1}X · {count} of 1,000 at mint</option>)}
      </select>
      <label htmlFor="age">Successful launches since activation · {age}</label>
      <input id="age" type="range" min={0} max={10} value={age} onChange={e=>change(Number(e.target.value))}/>
    </div>
    <div className="box" aria-live="polite">
      <p className="kicker">{level}X · {levels[level-1]/10}% of initial inventory</p>
      <h3>{age<level?'Active':'Reward Period Complete'}</h3>
      <Facts items={[['Example cycles left',String(Math.max(0,level-age))],['Reward weight',String(age<level?level:0)]]}/>
      {age<10&&level<10?<Upgrade key={level} level={level}/>:<p>{age>=10?'Legacy Collection. You keep both Cards and any existing balances.':'10X is the highest Level.'}</p>}
    </div>
  </section>;
}

function compatible(card:Collectible,all:Collectible[]){
  return card.level===10||!card.pairable?[]:all.filter(c=>c.pairable&&c.collection===card.collection&&c.id!==card.id&&c.level===card.level);
}
function Mine(){
  const {data,access}=usePortfolio();
  const [id,select]=useState('');
  const [material,pair]=useState('');
  if(!data)return <div className="box"><h2>My Cards</h2><PersonalStatus/></div>;
  if(!data.cards.length)return <div className="box"><h2>My Cards</h2><p>No minted Cards in this snapshot. Browse the collection to explore Levels.</p></div>;
  const primary=data.cards.find(c=>c.id===id)??data.cards[0];
  const matches=compatible(primary,data.cards);
  return <section className="split owned">
    <div><h2>My Cards</h2>
      <p>Sample art · Choose a Card to inspect its utility and rewards.</p>
      <div className="inventory">{data.cards.map(c=><button key={c.id} aria-pressed={primary.id===c.id}
        onClick={()=>{select(c.id);pair('');}}>
        <img src={art} loading="lazy" alt=""/><strong>{c.level}X · {c.id}</strong><span>{c.collection}</span>
        <span>{c.active?'Active':'Inactive'} · {c.remaining}</span></button>)}</div>
    </div>
    <div className="box"><p className="kicker">{primary.collection} · {primary.id}</p><h3>{primary.level}X · {primary.active?'Active':'Inactive'}</h3>
      <p>Utility left · {primary.remaining}</p>
      {primary.rewards.length?<Facts items={primary.rewards.map(r=>['Unclaimed $'+r.ticker,format(r.amount)])}/>:<p>No unclaimed rewards.</p>}
      <p className="small">As of {new Date(access!.asOf).toISOString().slice(0,19).replace('T',' ')} UTC. Unclaimed rewards travel with a Card, even after utility ends. A seller can claim before a transfer.</p>
      {matches.length?<><label htmlFor="material">Second Card for this upgrade</label><select id="material" value={material} onChange={e=>pair(e.target.value)}>
        <option value="">Choose a matching Card</option>{matches.map(m=><option key={m.id} value={m.id}>{m.id} · {m.level}X</option>)}
      </select>{matches.some(m=>m.id===material)&&<Upgrade key={primary.id+':'+material} level={primary.level}/>}</>:
      <p>{primary.level===10?'Highest Level reached.':!primary.pairable?'This Card cannot be upgraded.':'No matching Card in this wallet.'}</p>}
      <a className="link" href={doc('/cards/upgrades/')}>Pairing rules ↗</a>
    </div>
    <div><h3>All Card rewards</h3>{data.positions.map(p=><Claims key={p.ticker} position={p} only="cards"/>)}</div>
  </section>;
}

function Collection(){
  const [level,select]=useState(10);
  return <>
    <section className="split intro showcase">
      <figure><img src={art} alt="Founding campaign artwork of a purple grinning collector in pixel sunglasses" fetchPriority="high"/>
        <figcaption>Founding collection · Concept art</figcaption></figure>
      <div><p className="kicker"><span className="dot"/>Collection 01 · Mint unavailable</p>
        <h2>10X Everything<span>.</span></h2>
        <p className="lead">{standard.cardCount.toLocaleString('en-US')} collectibles. Ten Levels. Each minted, active Card shares in rewards across all emitting memes.</p>
        <div className="level-grid" role="group" aria-label="Explore initial Levels">
          {levels.map((_,i)=><button key={i} aria-pressed={i+1===level} onClick={()=>select(i+1)}>{i+1}X</button>)}
        </div>
        <div className="rarity" aria-live="polite"><strong>{levels[level-1]} of 1,000</strong><span>{levels[level-1]/10}% initial share · {level}X weight while active</span></div>
        <p className="small">Explore the distribution. A mint would draw randomly from the remaining inventory. You cannot choose the Level.</p>
        <div className="actions"><a className="link" href={doc('/cards/levels/')}>Levels &amp; rarity ↗</a>
          <a className="link" href={doc('/cards/rewards/')}>Card rewards ↗</a></div>
      </div>
    </section>
    <section className="card-terms split">
      <div><h3>Before you collect</h3><p>The founding collection has no confirmed sale date or price. If $10X never launches, utility may never start. A Card gives no automatic entry to its own presale.</p>
        <details><summary>How do rewards reach my wallet?</summary>
          <p>Rewards build up on a minted, active Card. They don’t arrive in your wallet automatically. The current owner can request a claim, even after utility ends.</p>
          <p>In the example the owner pays a network fee when claiming. Token accounts and claim records can require separate SOL deposits. Claims are unavailable and final costs are unconfirmed.</p>
          <a className="link" href={doc('/cards/rewards/')}>How Card claims work ↗</a>
        </details>
        <details><summary>Mint price, ownership and refunds</summary>
          <p>Paid founding mints and reservations are closed. Refund terms still need confirmation. Check the final terms before buying a transferable Card. Assume no discretionary refund. Statutory rights are unaffected.</p>
          <p>Regular mints in the preview open around {preview.regularMintDelayHours} hours after a successful launch. Previous active Cards can keep earning during the wait.</p>
          <p>The planned price is fixed in SOL per collection, plus buyer-paid fees. The limit of {standard.mintLimit} lifetime primary mints per wallet per collection does not limit secondary ownership.</p>
        </details>
        <a className="link" href={doc('/cards/collecting/')}>Collecting guide ↗</a></div>
      <div><h3>Pair to upgrade</h3><p>Choose two Cards you own from the same collection and Level. Your primary moves up one Level. Your second Card draws again and may lose utility. Both survive.</p>
        <p>Unclaimed rewards stay with the Card. Check again before any secondary purchase. No compatible marketplace listing has been verified.</p>
        <div className="actions"><a className="link" href={doc('/cards/upgrades/')}>Upgrade rules ↗</a><a className="link" href={doc('/cards/markets/')}>Marketplace safety ↗</a></div>
      </div>
    </section>
  </>;
}
const exampleHashes=['#level-study','#collection','#pair-history','#market','#example','#edition','#card-details'];
export function Cards(){
  const [mine,view]=useState(location.hash==='#mine');
  const [show,expand]=useState(exampleHashes.includes(location.hash));
  useEffect(()=>{
    function navigate(){view(location.hash==='#mine');if(exampleHashes.includes(location.hash))expand(true);}
    window.addEventListener('hashchange',navigate);
    return ()=>window.removeEventListener('hashchange',navigate);
  },[]);
  return <div className="card-page">
    <div className="card-heading">
      <h1>10X Cards<span>.</span></h1>
      <div className="shelf"><a href="#collections" aria-current={!mine?'page':undefined}>Collections</a><a href="#mine" aria-current={mine?'page':undefined}>My Cards</a></div>
    </div>
    {mine?<Mine/>:<Collection/>}
    <details id="card-examples" open={show} onToggle={e=>expand(e.currentTarget.open)}>
      <summary>Try a pairing and explore sample collections</summary>
      {show&&<><LevelStudy/><Deferred label="marketplace example" anchors="market"><Market/></Deferred>
        <Deferred label="Card collection"><Archive cards/></Deferred>
        <Deferred label="reward example" anchors="example"><Example section="cards"/></Deferred></>}
    </details>
  </div>;
}
