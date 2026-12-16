import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';
import {founding, type Release} from './release-data';
import {isPool,type Pool,type Post} from './participate-data';
import {sessionConflict, type Session} from './wallet';
import {readJson, requestSignal} from './response';
import standard from '../../studio/standard-v1.json';
export {standard};

import {doc} from './guide';
export {doc};

export type Feed={releases:Release[];pools:Pool[];posts:Post[];simulation:boolean;months?:true;collector?:boolean};
const announcement:Feed={releases:[founding],pools:[],posts:[],simulation:false};
const Public=createContext(announcement);
export const useFeed=()=>useContext(Public);
export function featured(releases:Release[]) {
  return releases.find(r=>r.phase==='launch'||r.phase==='presale')??
    releases.find(r=>r.phase==='upcoming')??releases.find(r=>r.phase==='active')??releases[0];
}
const distinct=(ids:string[])=>new Set(ids).size===ids.length;

// A nonempty snapshot is permitted ONLY as a marked exercise. No live
// publication authority, query-string switches or local storage overrides.
async function parseFeed(x:Feed) {
  if(!Array.isArray(x.releases)||!Array.isArray(x.pools)||!Array.isArray(x.posts)) throw Error();
  if(x.simulation===false && !x.releases.length && !x.pools.length && !x.posts.length) return announcement;
  if(x.simulation!==true||!x.releases.length)throw Error();
  const {isRelease,isPost}=await import('./simulation-checks');
  if(!x.releases.every(isRelease)||
      !distinct(x.releases.map(r=>r.id))||!distinct(x.releases.map(r=>r.ticker))||
      !x.pools.every(isPool)||!distinct(x.pools.map(p=>p.ticker))||!x.posts.every(isPost)) throw Error();
  // Only the separate local scenario can enable sample wallet controls.
  return {simulation:true,releases:x.releases,pools:x.pools,posts:x.posts};
}

export function FeedProvider({children}:{children:ReactNode}) {
  const [feed,setFeed]=useState(announcement);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    fetch('/api/studio/ecosystem',{cache:'no-store',credentials:'omit',redirect:'error',
      signal:requestSignal(controller.signal)})
      .then(readJson).then(parseFeed)
      .then(snapshot=>{if(!controller.signal.aborted)setFeed(snapshot);})
      .catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[]);
  return <Public.Provider value={feed}>
    {failed&&<div className="notice" role="alert">Release updates unavailable. Showing the founding plan. <button onClick={()=>location.reload()}>Retry</button></div>}
    {feed.simulation&&<div className="notice">Simulation · Sample releases and activity only</div>}
    {children}
  </Public.Provider>;
}

export type Position={ticker:string;liquid:string;staked:string;unvested:string;vested:string;
  cards:string;stake:string;earn:string;refund:string};
export type Collectible={id:string;collection:string;level:number;active:boolean;remaining:string;
  pairable:boolean;rewards:{ticker:string;amount:string}[]};
export type Portfolio={positions:Position[];cards:Collectible[];highestLevel:number;
  submission:{available:boolean;eligibleTickers:string[];status:string;score:number|null;rank:number|null}};
type Snapshot={asOf:number;eligible:boolean|null;rank:number|null;simulation:boolean;balances:Portfolio|null};
type State='disconnected'|'loading'|'ready'|'unavailable'|'stale'|'error';
type Account={state:State;wallet:string|null;data:Portfolio|null;access:Snapshot|null;retry:()=>void};
const Private=createContext<Account>({state:'disconnected',wallet:null,data:null,access:null,retry:()=>{}});
export const usePortfolio=()=>useContext(Private);

// A fictional member before the first release has no issued assets or rank.
// This context supplies display data only. It cannot create a wallet session.
export function FoundingSample({children}:{children:ReactNode}){
  const [sample]=useState<Account>(()=>{
    const balances:Portfolio={positions:[],cards:[],highestLevel:0,
      submission:{available:false,eligibleTickers:[],status:'No release yet',score:null,rank:null}};
    return {wallet:'Sample collector',state:'ready',data:balances,retry:()=>{},
      access:{simulation:true,asOf:Date.now(),eligible:null,rank:null,balances}};
  });
  return <Private.Provider value={sample}>{children}</Private.Provider>;
}

// The scenario never mounts the identity, eligibility or portfolio readers.
export function PreviewProvider({feed,balances,children}:{feed:Feed;balances:Portfolio;children:ReactNode}){
  if(!feed.simulation||!feed.months||!validPortfolio(balances))throw Error('Invalid sample wallet');
  const sample:Account={wallet:'Sample collector',state:'ready',data:balances,retry:()=>{},
    access:{simulation:true,asOf:feed.releases[0].asOf!,eligible:null,rank:34,balances}};
  return <Public.Provider value={feed}>{feed.collector?<Private.Provider value={sample}>{children}</Private.Provider>:children}</Public.Provider>;
}

const ticker=(v:string)=>typeof v==='string'&&/^[A-Z0-9]{1,12}$/.test(v);
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const amount=(s:string)=>typeof s==='string'&&/^(0|[1-9]\d{0,10})(\.\d{1,9})?$/.test(s);
const label=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=80&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s);
export const positive=(s:string)=>amount(s)&&/[1-9]/.test(s);
export function format(value:string) {
  const [whole,fraction]=value.split('.');
  return BigInt(whole).toLocaleString('en-US')+(fraction?'.'+fraction:'');
}
const units=(s:string)=>{const [w,f='']=s.split('.');return BigInt(w+f.padEnd(9,'0'));};

function validPortfolio({positions,cards,highestLevel,submission:s}:Portfolio){
  if(!Array.isArray(positions)||!Array.isArray(cards)||!distinct(positions.map(p=>p.ticker))||
      !distinct(cards.map(c=>c.id))||!positions.every(p=>ticker(p.ticker)&&
        [p.liquid,p.staked,p.unvested,p.vested,p.cards,p.stake,p.earn,p.refund].every(amount))) return false;
  // Per-asset amounts drill into the Card total. Never add them to it.
  const rewards=new Map<string,bigint>();
  let best=0;
  for(const c of cards){
    if(!label(c.id)||!label(c.collection)||!label(c.remaining)||!count(c.level)||c.level<1||c.level>10||
      typeof c.active!=='boolean'||typeof c.pairable!=='boolean'||!Array.isArray(c.rewards)||
      !distinct(c.rewards.map(r=>r.ticker)))return false;
    if(c.active)best=Math.max(best,c.level);
    for(const r of c.rewards){
      if(!ticker(r.ticker)||!amount(r.amount))return false;
      rewards.set(r.ticker,(rewards.get(r.ticker)??0n)+units(r.amount));
    }
  }
  for(const p of positions){
    if((rewards.get(p.ticker)??0n)!==units(p.cards))return false;
    rewards.delete(p.ticker);
  }
  return rewards.size===0 && highestLevel===best && typeof s.available==='boolean'&&label(s.status)&&
    Array.isArray(s.eligibleTickers)&&s.eligibleTickers.every(ticker)&&
    (s.rank===null||(count(s.rank)&&s.rank>0))&&(s.score===null||(count(s.score)&&s.score<=100));
}

export const freshnessMs=5*60_000; // local display expiry only, never a price or settlement rule
async function readSnapshot(session:Session,signal:AbortSignal):Promise<Snapshot>{
  const r=await fetch('/api/studio/portfolio',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({revision:session.revision}),credentials:'same-origin',cache:'no-store',redirect:'error',
    signal:requestSignal(signal)});
  if(r.status===409&&!signal.aborted)window.dispatchEvent(new Event(sessionConflict));
  const x=await readJson(r);
  if(x.wallet!==session.wallet||x.revision!==session.revision||!count(x.asOf)||x.asOf>Date.now()||
    (x.eligible!==null&&typeof x.eligible!=='boolean')||(x.rank!==null&&(!count(x.rank)||!x.rank))||
    (x.simulation===false?x.balances!==null:x.simulation!==true||!validPortfolio(x.balances)))throw Error();
  return x;
}

// Key this subtree by the non-authenticating revision. Account changes
// synchronously discard form drafts, pair selections and pending reads.
export function PortfolioProvider({session,children}:{session:Session|null;children:ReactNode}){
  const feed=useFeed();
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<State>(session?'loading':'disconnected');
  const [access,setAccess]=useState<Snapshot|null>(null);
  useEffect(()=>{
    if(!session)return;
    const controller=new AbortController();
    let timeout:number;
    let expiresAt=Infinity;
    function expire(){
      if(controller.signal.aborted)return;
      setAccess(null);
      setState('stale');
    }
    readSnapshot(session,controller.signal).then(x=>{
      if(controller.signal.aborted)return;
      expiresAt=x.asOf+freshnessMs;
      const ttl=expiresAt-Date.now();
      if(ttl<=0){expire();return;}
      setAccess(x);
      setState(x.balances?'ready':'unavailable');
      timeout=window.setTimeout(expire,ttl);
    }).catch(()=>{if(!controller.signal.aborted){setAccess(null);setState('error');}});
    // A restored tab may resume before its queued timeout fires.
    const checkExpiry=()=>{if(Date.now()>=expiresAt)expire();};
    document.addEventListener('visibilitychange',checkExpiry);
    window.addEventListener('pageshow',checkExpiry);
    return ()=>{
      controller.abort();
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange',checkExpiry);
      window.removeEventListener('pageshow',checkExpiry);
    };
  },[session,attempt]);
  function retry(){setState('loading');setAccess(null);setAttempt(n=>n+1);}
  return <Private.Provider value={{state,wallet:session?.wallet??null,data:access?.balances??null,access,retry}}>
    {access?.simulation&&!feed.simulation&&<div className="notice">Sample wallet · All positions and rewards are simulated</div>}
    {children}
  </Private.Provider>;
}

export function PersonalStatus(){
  const {state,retry}=usePortfolio();
  const {months}=useFeed();
  if(months&&state==='disconnected')return <p>Choose <b>Sample wallet</b> above to explore a collector’s positions without signing in.</p>;
  if(state==='ready')return null;
  if(state==='disconnected')return <p>Check a public address without signing. You can sign in for a personal rank once a holder list is available. <a className="text" href="/eligibility">Check eligibility →</a></p>;
  if(state==='loading')return <p role="status">Checking your local snapshot…</p>;
  if(state==='unavailable')return <p>Balances and rewards are unavailable. This preview can only check local eligibility and holder records.</p>;
  return <p role="alert">{state==='stale'?'Snapshot expired. Amounts are hidden until refreshed.':'Your records could not be verified.'} <button className="text" onClick={retry}>Check again</button></p>;
}

const categories={refund:'Refundable SOL',vested:'Vested tokens',cards:'Card rewards',stake:'Staking rewards',earn:'Earn rewards'};
type Category=keyof typeof categories;
export function Claims({position,only}:{position:Position;only?:Category}) {
  const rows=(Object.keys(categories) as Category[]).filter(k=>(!only||only===k)&&positive(position[k]));
  if(!rows.length)return <p className="small">Nothing to claim here.</p>;
  return <div className="claims">{rows.map(k=><details key={k}>
    <summary>{categories[k]} <strong>{format(position[k])} {k==='refund'?'SOL':'$'+position.ticker}</strong></summary>
    {k==='refund'?<p>A refund returns SOL to the original wallet. No reinvestment or fee payment is requested here.</p>:
      <>{k==='cards'&&<>
        <p>Only the current Card owner can request the unpaid amount. A transfer passes that right to the new owner. The app must recheck ownership before each claim.</p>
        <p className="small">In this example you pay the network fee. A failed transaction can still cost a fee. Check who pays and compare the SOL needed upfront with the final cost. Token accounts, claim records and Card updates can require separate deposits.</p>
      </>}
      <p>Claim to your wallet first. If you later choose to stake, verify the claim settled before approving a separate stake. A failed stake leaves the claimed tokens in your wallet.</p>
      <div className="actions"><button disabled className="option">Claim</button><button disabled className="option">Claim &amp; {k==='stake'?'Restake':'Stake'}</button></div></>}
    <p className="small">Transfers are unavailable. Fees, delivery and recovery have yet to be verified. No automatic staking.</p>
    <a className="link" href={doc(k==='refund'?'/memes/commitments/':k==='cards'?'/cards/rewards/':'/stake/claims/')}>How {k==='refund'?'refunds':'claims'} work →</a>
  </details>)}</div>;
}
