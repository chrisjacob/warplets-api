import {Icon} from './icon';
import {lazy,Suspense,useEffect,useRef,useState,type ReactNode} from 'react';
import {Deferred} from './deferred';
const Selections=lazy(()=>import('./social').then(m=>({default:m.Selections})));
import {doc, featured, SelectionHeading, standard, useFeed} from './ecosystem';
import {pathFor, type Release} from './release-data';
import hero from './assets/warplet-exponential.webp';
import cardArt from './assets/cards-campaign.webp';

export function actionFor(r:Release){
  switch(r.phase){
    case 'presale':return 'Review presale';
    case 'launch':return 'Review launch fees';
    case 'active':return 'Explore participation';
    case 'historical':return 'View release history';
    default:return 'Explore $'+r.ticker;
  }
}
const steps=[
  ['/memes','Hold','Follow the release. Once launched, claimed tokens can build your holder history.'],
  ['/cards','Collect','Find a Card you love. Minted, active Cards share in rewards across releases.'],
  ['/stake','Stake','Stake claimed tokens for a share of that meme’s staking pool. Withdraw any portion.'],
  ['/social','Create','Publish an idea or respond to another creator. Eligible work enters Earn automatically.'],
];

export function Framework(){
  const {capPercent,vestingDays,rewardMonths,allocation:a}=standard;
  return <section className="block standard" id="standard">
    <div><p className="kicker">Regular launch rules</p>
      <h2>The 10X <br/>Standard<span>.</span></h2>
      <p>Different memes. Same principles. Each launch needs proof before it can carry the Standard.</p>
      <a className="link" href={doc('/standard/fair-launch/')}>Read the Standard <Icon name="external"/></a></div>
    <dl>
      <div><dt>One presale price</dt><dd>{capPercent}% supply cap per wallet</dd></div>
      <div><dt>Permanent initial liquidity</dt><dd>All accepted SOL goes to the pool</dd></div>
      <div><dt>Founder allocation</dt><dd>{a.founder}% of supply</dd></div>
      <div><dt>Linear presale vesting</dt><dd>{vestingDays} days from launch</dd></div>
      <div><dt>Community rewards</dt><dd>{a.cards+a.stake+a.earn}% over {rewardMonths} months</dd></div>
    </dl>
  </section>;
}
export function Home(){
  const {releases,posts}=useFeed();
  const current=featured(releases);
  const planned=current.phase==='upcoming';
  const founding=current.id==='10x';
  const released=releases.filter(r=>['active','historical','launch'].includes(r.phase));
  const highlight=posts.find(p=>p.settled&&p.rank===1);
  return <>
    <section className="hero"><img src={hero} alt="A purple astronaut steps into orbit above Earth" fetchPriority="high"/>
      <div className="wrap hero-copy">
        <p className="kicker"><span className="dot"/>10X on Solana</p>
        <h1>Make memecoins<br/><span>long-term</span><br/>again.</h1>
        <p className="lead">Celebrate today’s breakthroughs. Turn them into memes. Imagine the next 10X leap.</p>
        <div className="actions"><a className="action" href={pathFor(current)}>{actionFor(current)} <span aria-hidden="true"><Icon name="external"/></span></a>
          <a className="link" href="/social">Explore Social <Icon name="arrow"/></a>
          <a className="link" href="#participate">How it works <Icon name="down"/></a></div>
      </div>
    </section>
    <div className="wrap">
      <section className="billboard">
        <div className="stamp" aria-hidden="true">{founding?'10X':'$'}</div>
        <div><p className="kicker">{founding?'Founding meme':'Featured release'} · {planned?'Upcoming':current.phase}</p>
          <h2>{current.name}<span>.</span></h2></div>
        <div><p>{current.story??'Meet the community behind this release.'}</p>
          {planned&&!current.opensAt&&<p className="small">Dates pending. Presale hasn’t opened yet.</p>}</div>
        <a className="link" href={planned?'/eligibility':pathFor(current)}>{planned?'Check eligibility':actionFor(current)} <Icon name="arrow"/></a>
      </section>
      <CommunitySection/>
      <Framework/>
      <section className="block cycle" id="participate">
        <p className="kicker">How it works</p><h2>Collect. Hold. <span>Create.</span></h2>
        <div className="cycle-grid">{steps.map(([url,title,copy],i)=><a href={url} key={url}>
          <span>0{i+1} <b aria-hidden="true"><Icon name="external"/></b></span><h3>{title}</h3><p>{copy}</p></a>)}</div>
        <p>Come back for the next release. Your holder history and active Cards can matter again, even when a meme’s rewards finish.</p>
        <a href={doc('/start/flywheel/')} className="link">See how releases connect <Icon name="external"/></a>
      </section>
      <section className="split block intro collection-feature">
        <img className="campaign" src={cardArt} alt="Concept art for the founding collection, a grinning purple mascot in pixel sunglasses" loading="lazy"/>
        <div><p className="kicker">Founding collection · Concept art</p><h2>10X Cards<span>.</span></h2>
          <p className="lead">Ten Levels. A thousand Cards. A new theme with each collection.</p>
          <p>{planned&&founding?'The first collection is planned before $10X launches, starting with one Card per listed wallet.':'Keep your favourites or pair two matching Levels to upgrade one. Both Cards stay in your collection.'}</p>
          <a className="action" href="/cards">Explore Cards <Icon name="external"/></a></div>
      </section>
      <section className="split block community">
        <div><p className="kicker">Community</p><h2>{highlight?'Winning work':'The first brief'}<span>.</span></h2>
          {highlight?<><p className="lead">“{highlight.excerpt}”</p><p>{highlight.author} · Week of {highlight.week}</p></>:
          <><p className="lead">What would you 10X?</p><p>The founding theme is exponential progress. Tell the story of a leap you wish the world would take. Publish once with a free profile.</p></>}
          <a href="/earn" className="link">{highlight?'View results':'Explore Earn or Burn'} <Icon name="arrow"/></a></div>
        <div className="ledger"><p className="kicker">Release record</p>
          {released.length?released.map(r=><a className="link" key={r.id} href={pathFor(r)}>${r.ticker} · {r.phase} <Icon name="arrow"/></a>):
            <p>The first release is still ahead. Look here for confirmed launches, reward distributions and weekly winners.</p>}
          <a className="link" href={doc('/resources/history/')}>Launch history <Icon name="external"/></a>
        </div>
      </section>
      <section className="sendoff"><h2>The future is exponential<span>.</span></h2>
        <a className="action" href={pathFor(current)}>{actionFor(current)} <Icon name="external"/></a></section>
    </div>
  </>;
}

// Reserve the three stories above the timeline controls during both the
// module load and the feed read. Keep Social reachable throughout.
export function HomeSelections({fallback}:{fallback?:ReactNode}){
  const pending=fallback??<section className="community selections"><SelectionHeading/>
    <div className="selection-preview" aria-hidden="true"><i/><i/><i/></div>
  </section>;
  return <Suspense fallback={pending}><Deferred label="Community" blocking><Selections pending={pending}/></Deferred></Suspense>;
}

// Keep the first paint independent of the optional below-fold feed.
function CommunitySection(){
  const node=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>{
      if(entry.isIntersecting){setVisible(true);observer.disconnect();}
    });
    observer.observe(node.current!);
    return ()=>observer.disconnect();
  },[]);
  const link=<a className="link" href="/social">From the community <Icon name="arrow"/></a>;
  return <div ref={node} className="selection-slot">{visible?<HomeSelections fallback={link}/>:link}</div>;
}
