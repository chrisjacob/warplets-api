import {Icon} from './icon';
import {lazy, useEffect, useState} from 'react';
import {Claims, doc, format, PersonalStatus, standard, useFeed, usePortfolio, type Collectible} from './ecosystem';
import {Deferred} from './deferred';
import {Facts,quantity as sol} from './facts';
import {links} from './community-links';
import art from './assets/cards-campaign.webp';
import preview from './preview-v1.json';
import founding from '../../studio/founding-terms-v1.json';
import './cards.css';
import './mint-example.css';

// Display-only example, in lamports. Never a current price or a wallet read.
const mint=10_000_000n,accounts=5_105_280n,network=10_000n;
function MintExample(){
  return <section className="mint-example" aria-label="First mint example">
    <p className="kicker">First mint example</p>
    <p><strong>{sol(String(mint+accounts+network))} SOL</strong> total from your wallet</p>
    <p className="small">{sol(String(mint))} SOL for the Card + {sol(String(accounts))} SOL in account deposits + {sol(String(network))} SOL network fee.</p>
    <p className="small">The final price and fees are unconfirmed. Priority fees and platform charges could raise the total.</p>
  </section>;
}

const Archive=lazy(()=>import('./archive').then(m=>({default:m.Archive})));
const Market=lazy(()=>import('./market').then(m=>({default:m.MarketExample})));
const Example=lazy(()=>import('./examples').then(m=>({default:m.ExamplePanel})));
const SeriesCards=lazy(()=>import('./series-cards'));
const levels=standard.levels;
function Upgrade({level,age}:{level:number;age?:number}){
  const [reroll,choose]=useState(false);
  const cycles=age===undefined?null:Math.max(0,level+1-age);
  const inactive=age===undefined?null:levels.slice(0,age).reduce((sum,n)=>sum+n,0);
  return <div className="upgrade">
    <p><strong>Primary <Icon name="arrow"/> {level+1}X.</strong> Its artwork stays the same. The second Card gets a random Level using the original mint odds. Both stay in your wallet.</p>
    <p>The second Card can go down, stay the same or go up. A low result could end its utility immediately. Neither Card restarts its reward period.</p>
    {cycles!==null&&inactive!==null&&<p className="small">Primary after pairing · {cycles} active {cycles===1?'cycle':'cycles'} left.
      At this collection age, {inactive} of the {standard.cardCount.toLocaleString('en-US')} original draws
      would leave the second Card inactive.</p>}
    <label className="ack"><input type="checkbox" checked={reroll} onChange={e=>choose(e.target.checked)}/>
      Also reroll Model, Backdrop and Symbol on the second Card only</label>
    <div role="status"><strong>Upgrade fee · US${level*(reroll?2:1)}</strong></div>
    <p className="small">Planned fee only. Network costs and randomness still need verification.
      You can’t choose a result after the draw. Upgrades are unavailable.</p>
  </div>;
}

function LevelStudy(){
  const [level,select]=useState(1);
  const [age,change]=useState(0);
  return <section className="split block" id="level-study">
    <div><p className="kicker">Example · Successful launch cycles</p>
      <h2>Try a pairing<span>.</span></h2>
      <p>Use two Cards you own from the same collection. Failed launches and skipped months don’t advance the clock.
        Even inactive Cards can pair until ten more launches succeed after the collection starts.</p>
      <label htmlFor="level">Pair two Cards of the same Level and collection</label>
      <select id="level" value={level} onChange={e=>select(Number(e.target.value))}>
        {levels.map((count,i)=><option key={i} value={i+1}>{i+1}X · {count} of 1,000 at mint</option>)}
      </select>
      <label htmlFor="age">Successful launches since activation · {age}</label>
      <input id="age" type="range" min={0} max={10} value={age} aria-valuetext={age+' successful launches since activation'} onChange={e=>change(Number(e.target.value))}/>
    </div>
    <div className="box" aria-live="polite">
      <p className="kicker">{level}X · {levels[level-1]/10}% of initial inventory</p>
      <h3>{age<level?'Active':'Reward Period Complete'}</h3>
      <Facts items={[['Example cycles left',String(Math.max(0,level-age))],['Reward weight',String(age<level?level:0)]]}/>
      <p className="small">{age<level?'An eligible post with a raw score of 80 would earn '+(80*level)+' points if this is your highest usable Card.':
        'This Card can’t multiply points on a new post. With no other eligible Card, 80 raw points give 80 weekly points.'}</p>
      {age<10&&level<10?<Upgrade key={level} level={level} age={age}/>:<p>{age>=10?'Legacy Collection. You keep both Cards and any existing balances.':'10X is the highest Level.'}</p>}
    </div>
  </section>;
}

function compatible(card:Collectible,all:Collectible[]){
  return card.level===10||!card.pairable?[]:all.filter(c=>c.pairable&&c.collection===card.collection&&c.id!==card.id&&c.level===card.level);
}
function Mine(){
  const {data}=usePortfolio();
  const [id,select]=useState('');
  if(!data)return <div className="box"><h2>My Cards</h2><PersonalStatus/></div>;
  if(!data.cards.length)return <div className="box"><h2>My Cards</h2><p>No minted Cards in this snapshot. Browse the collection to explore Levels.</p></div>;
  const primary=data.cards.find(c=>c.id===id)??data.cards[0];
  return <section className="split owned">
    <div><h2>My Cards</h2>
      <p>Choose a Card to inspect its utility and rewards.</p>
      <div className="inventory" role="group" aria-label="Select a Card">{data.cards.map(c=><button key={c.id} aria-pressed={primary.id===c.id}
        onClick={()=>select(c.id)}>
        <img src={art} loading="lazy" alt=""/><strong>{c.level}X · {c.id}</strong><span>{c.collection}</span>
        <span>{c.active?'Active':'Inactive'} · {c.remaining}</span></button>)}</div>
    </div>
    <InspectCard key={primary.id} primary={primary}/>
    <div><h3>All Card rewards</h3><p className="small">These totals already include each Card’s unclaimed balance.</p>
      {data.positions.map(p=><Claims key={p.ticker} position={p} only="cards"/>)}</div>
  </section>;
}
function InspectCard({primary,age}:{primary:Collectible;age?:number}){
  const {data,access}=usePortfolio();
  const {months}=useFeed();
  const [material,pair]=useState('');
  if(!data||!access)return null;
  const matches=compatible(primary,data.cards);
  return <div className="box"><p className="kicker">{months?primary.id:primary.collection+' · '+primary.id}</p><h3>{primary.level}X · {primary.active?'Active':'Inactive'}</h3>
      <p>{!months&&'Utility left · '}{primary.remaining}</p>
      {primary.rewards.length?<Facts items={primary.rewards.map(r=>['Unclaimed $'+r.ticker,format(r.amount)])}/>:<p>No unclaimed rewards.</p>}
      <p className="small">As of {new Date(access.asOf).toISOString().slice(0,19).replace('T',' ')} UTC. Unclaimed rewards travel with a Card, even after utility ends. A seller can claim before a transfer.</p>
      <p><strong>Weekly Earn · {primary.active?'Use unverified':'Inactive'}</strong></p>
      <p className="small">{primary.active?
        'This balance doesn’t verify weekly use. If another profile used this Card, the next owner must wait until Monday at 00:00 UTC.':
        'This Level is unavailable for new posts.'} A sale or upgrade preserves existing scores. Earn awards stay with the creator.</p>
      <a className="link" href={links.profile}>Check usable Level on my profile <Icon name="arrow"/></a>
      {matches.length?<>{months&&!primary.active&&<p>Pairing is still possible. Utility returns only if the new Level exceeds the number of successful launches since activation.</p>}
      <label htmlFor="material">Second Card for this upgrade</label><select id="material" value={material} onChange={e=>pair(e.target.value)}>
        <option value="">Choose a matching Card</option>{matches.map(m=><option key={m.id} value={m.id}>{m.id} · {m.level}X</option>)}
      </select>{matches.some(m=>m.id===material)&&<Upgrade key={primary.id+':'+material} level={primary.level} age={age}/>}</>:
      <p>{primary.level===10?'Highest Level reached.':!primary.pairable?'This Card cannot be upgraded.':'No matching Card in this wallet.'}</p>}
      <a className="link" href={doc('/cards/upgrades/')}>Pairing rules <Icon name="external"/></a>
    </div>;
}

function Collection(){
  const [level,select]=useState(10);
  const supply=standard.cardCount.toLocaleString('en-US');
  const quantity=levels[level-1];
  return <>
    <section className="split intro showcase">
      <figure><img src={art} alt="Founding campaign artwork of a purple grinning collector in pixel sunglasses" fetchPriority="high"/>
        <figcaption>Concept art</figcaption></figure>
      <div className="collection-title"><p className="kicker">01 / Mint closed</p>
        <h2>10X Everything<span>.</span></h2>
      </div>
      <div className="collection-info">
        <p className="lead">The founding collection is planned before $10X launches. Each wallet on the list can mint one Card to start.</p>
        <dl className="mint-facts">
          <div><dt>Collection</dt><dd>{supply}</dd></div>
          <div><dt>Opening cap</dt><dd>{founding.caps[0]} per wallet</dd></div>
          <div><dt>Mint price</dt><dd>Fixed {founding.currency}</dd></div>
        </dl>
        <p className="small">At opening, each Card must cost more than {founding.minExclusiveCents} US cents and less than US${founding.maxExclusiveCents/100}. The SOL price stays fixed as its dollar value changes. Buyers pay transaction fees.</p>
        <MintExample/>
        <p className="small">List status and remaining allowance are unavailable. A listed wallet starts with one mint left and has none left after minting. Selling never resets it.</p>
        <p className="small">Artwork and traits have yet to be revealed. Without a token launch you can keep or trade the Card, but it has no active benefits.</p>
        <a className="link" href="#before-collecting">Review the terms <Icon name="down"/></a>
        <h3>Explore the Levels</h3>
        <div className="level-grid" role="group" aria-label="Explore initial Levels">
          {levels.map((_,i)=><button key={i} aria-pressed={i+1===level} onClick={()=>select(i+1)}>{i+1}X</button>)}
        </div>
        <div className="rarity" aria-live="polite"><strong>{quantity} of {supply}</strong><span>{100*quantity/standard.cardCount}% of Cards · {level}X reward weight while active</span></div>
        <p className="small">A mint draws a random Level from the Cards left. Exploring a Level here doesn’t reserve it.</p>
        <div className="actions"><a className="link" href={doc('/cards/levels/')}>Levels &amp; rarity <Icon name="external"/></a>
          <a className="link" href={doc('/cards/rewards/')}>Card rewards <Icon name="external"/></a></div>
      </div>
    </section>
    <section className="card-terms split">
      <div><h3 id="before-collecting" tabIndex={-1}>Before you collect</h3>
        <p>A founding Card gives no automatic entry to the $10X presale. The founder can open that presale while Cards remain unsold.</p>
        <p>If $10X never launches, you can keep or trade your Card, but it has no active benefits. There’s no guaranteed buyer or resale price.</p>
        <details><summary>Can I mint more than one Card?</summary>
          <p>If supply remains and the platform supports it, later rounds could raise the lifetime limit per listed wallet to {founding.caps[1]}, then {founding.caps[2]}. Exact times are unconfirmed.</p>
          <p>Mint one and you could add two at a limit of three. Selling a Card never restores a mint.</p>
        </details>
        <details><summary>When will I see my artwork?</summary>
          <p>The team plans to reveal artwork and traits after sellout or during the sale. Only minted Cards can be revealed. Unsold Cards stay available to mint at the same SOL price.</p>
        </details>
        <details><summary>How do rewards reach my wallet?</summary>
          <p>Rewards build up on a minted, active Card. They don’t arrive in your wallet automatically. The current owner can request a claim, even after utility ends.</p>
          <p>Under the proposed rules, the owner pays a network fee when claiming. Token accounts and claim records can require separate SOL deposits. Claims are unavailable and final costs are unconfirmed.</p>
          <a className="link" href={doc('/cards/rewards/')}>How Card claims work <Icon name="external"/></a>
        </details>
        <details><summary>Mint price, ownership and refunds</summary>
          <p>Paid founding mints and reservations are closed. Check the final terms before buying a transferable Card. Assume no discretionary refund. Statutory rights are unaffected.</p>
          <p>Regular mints are planned to open around {preview.regularMintDelayHours} hours after a successful launch. Previous active Cards can keep earning during the wait.</p>
          <p>Regular collections have a planned fixed price in SOL plus buyer-paid fees. Their limit of {standard.mintLimit} lifetime primary mints per wallet per collection does not limit secondary ownership.</p>
        </details>
        <a className="link" href={doc('/cards/collecting/')}>Collecting guide <Icon name="external"/></a></div>
      <div><h3>Pair to upgrade</h3><p>Choose two Cards you own from the same collection and Level. Your primary moves up one Level. Your second Card draws again and may lose utility. Both survive.</p>
        <p>Unclaimed rewards stay with the Card. Check again before any secondary purchase. No compatible marketplace listing has been verified.</p>
        <div className="actions"><a className="link" href={doc('/cards/upgrades/')}>Upgrade rules <Icon name="external"/></a><a className="link" href={doc('/cards/markets/')}>Marketplace safety <Icon name="external"/></a></div>
      </div>
      <div><h3>Weekly Earn</h3>
        <p>Your highest usable Level when you post multiplies that post’s points. Your best raw score decides rank.
          The weekly budget and all winners’ points determine each payout.</p>
        <p>A verified active 1X Card and the default 1X give equal points. Each Card serves one profile per week.
          Check weekly use before buying. It resets Monday at 00:00 UTC.</p>
        <a className="link" href={doc('/earn/multipliers/')}>How weekly use works <Icon name="external"/></a></div>
      <div><h3>Count launches</h3>
        <p>A 5X Card lasts for five successful launch cycles, starting with the collection’s launch. Even a 1X Card
          can qualify for the next regular presale while active. Late mints earn only from minting and keep the same clock.</p>
        <p>Each Meme releases Card rewards over {standard.rewardMonths} months. Active Cards share them by Level.
          Card rewards released with no eligible Cards are set aside to burn.</p>
        <a className="link" href={doc('/cards/utility/')}>How utility works <Icon name="external"/></a></div>
    </section>
  </>;
}
const exampleHashes=['#level-study','#collection','#pair-history','#market','#example','#edition','#card-details'];
export function Cards(){
  const {months}=useFeed();
  const [mine,view]=useState(location.hash==='#mine');
  const [show,expand]=useState(exampleHashes.includes(location.hash));
  useEffect(()=>{
    function navigate(){view(location.hash==='#mine');if(exampleHashes.includes(location.hash))expand(true);}
    window.addEventListener('hashchange',navigate);
    return ()=>window.removeEventListener('hashchange',navigate);
  },[]);
  return <div className={months?'card-page monthly-cards':'card-page'}>
    <div className="card-heading">
      <h1>10X Cards<span>.</span></h1>
      <div className="shelf"><a href={months?'/cards':'#collections'} aria-current={!mine?'page':undefined}>Collections</a><a href={months?'/cards#mine':'#mine'} aria-current={mine?'page':undefined}>My Cards</a></div>
    </div>
    <div id={mine?'mine':'collections'} tabIndex={-1}>
      {months?<Deferred label="Card gallery" blocking><SeriesCards key={String(mine)} mine={mine} Inspect={InspectCard}/></Deferred>:
        mine?<Mine/>:<Collection/>}
    </div>
    {!months&&<details id="card-examples" open={show} onToggle={e=>expand(e.currentTarget.open)}>
      <summary>Try a pairing and explore collections</summary>
      {show&&<><LevelStudy/><Deferred label="marketplace example" anchors="market"><Market/></Deferred>
        <Deferred label="Card collection"><Archive cards/></Deferred>
        <Deferred label="reward example" anchors="example"><Example section="cards"/></Deferred></>}
    </details>}
  </div>;
}
