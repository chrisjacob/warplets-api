import {useEffect,useState,type ReactNode} from 'react';
import {amount,distinct,FeedContext,freshnessMs,PortfolioContext,
  type Account,type Feed,type Portfolio,type Snapshot} from './ecosystem';
import {readJson,requestSignal} from './response';
import {sessionConflict, type Session} from './wallet';

// The scenario never mounts the identity, eligibility or portfolio readers.
export function PreviewProvider({feed,balances,children}:{feed:Feed;balances:Portfolio;children:ReactNode}){
  if(!feed.simulation||!feed.months||!validPortfolio(balances))throw Error('Invalid sample wallet');
  const sample:Account={wallet:'Sample collector',state:'ready',data:balances,retry:()=>{},
    access:{simulation:true,asOf:feed.releases[0].asOf!,eligible:null,rank:34,balances}};
  return <FeedContext.Provider value={feed}>{feed.collector?<PortfolioContext.Provider value={sample}>{children}</PortfolioContext.Provider>:children}</FeedContext.Provider>;
}

const ticker=(v:string)=>typeof v==='string'&&/^[A-Z0-9]{1,12}$/.test(v);
const count=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const label=(s:string)=>typeof s==='string'&&s.length>0&&s.length<=80&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(s);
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

async function readSnapshot(session:Session,signal:AbortSignal):Promise<Snapshot>{
  const r=await fetch('/api/studio/portfolio',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({revision:session.revision}),credentials:'same-origin',cache:'no-store',redirect:'error',
    signal:requestSignal(signal)});
  if(r.status===409&&!signal.aborted)window.dispatchEvent(new Event(sessionConflict));
  const x=await readJson(r);
  if(x.wallet!==session.wallet||x.revision!==session.revision||!count(x.asOf)||x.asOf>Date.now()||
    (x.eligible!==null&&typeof x.eligible!=='boolean')||(x.rank!==null&&(!count(x.rank)||!x.rank))||
    (x.simulation===false?x.balances!==null:x.simulation!==true||!validPortfolio(x.balances)))throw Error();
  const {asOf,eligible,rank,simulation,balances}=x;
  return {asOf,eligible,rank,simulation,balances};
}

// Key this subtree by the non-authenticating revision. Account changes
// synchronously discard form drafts, pair selections and pending reads.
export function PortfolioProvider({session,children}:{session:Session;children:ReactNode}){
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<Account['state']>('loading');
  const [access,setAccess]=useState<Snapshot|null>(null);
  useEffect(()=>{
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
  return <PortfolioContext.Provider value={{state,wallet:session.wallet,data:access?.balances??null,access,retry}}>
    {children}
  </PortfolioContext.Provider>;
}

export default PortfolioProvider;
