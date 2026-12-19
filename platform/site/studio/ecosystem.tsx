import {Icon} from './icon';
import {createContext, useContext, useEffect, useState, type ReactNode} from 'react';
import {founding, type Release} from './release-data';
import {isPool,type Pool,type Post} from './participate-data';
import {readJson, requestSignal} from './response';
import standard from '../../studio/standard-v1.json';
export {standard};

import {doc} from './guide';
export {doc};

export type Feed={releases:Release[];pools:Pool[];posts:Post[];simulation:boolean;months?:true;collector?:boolean};
const announcement:Feed={releases:[founding],pools:[],posts:[],simulation:false};
export const FeedContext=createContext(announcement);
export const useFeed=()=>useContext(FeedContext);
export function SelectionHeading({name}:{name?:string}){
  return <div className="selection-heading"><div><p className="kicker">Social</p>
    <h2>{name?'Welcome back, '+name:'From the community'}<span>.</span></h2></div>
    <a className="link" href="/social">See all posts <Icon name="arrow"/></a></div>;
}
export function featured(releases:Release[]) {
  return releases.find(r=>r.phase==='launch'||r.phase==='presale')??
    releases.find(r=>r.phase==='upcoming')??releases.find(r=>r.phase==='active')??releases[0];
}
export const distinct=(ids:string[])=>new Set(ids).size===ids.length;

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
  return <FeedContext.Provider value={feed}>
    {failed&&<div className="notice" role="alert">Release updates unavailable. Showing the founding plan. <button onClick={()=>location.reload()}>Retry</button></div>}
    {children}
  </FeedContext.Provider>;
}

export type Position={ticker:string;liquid:string;staked:string;unvested:string;vested:string;
  cards:string;stake:string;earn:string;refund:string};
export type Collectible={id:string;collection:string;level:number;active:boolean;remaining:string;
  pairable:boolean;rewards:{ticker:string;amount:string}[]};
export type Portfolio={positions:Position[];cards:Collectible[];highestLevel:number;
  submission:{available:boolean;eligibleTickers:string[];status:string;score:number|null;rank:number|null}};
export type Snapshot={asOf:number;eligible:boolean|null;rank:number|null;simulation:boolean;balances:Portfolio|null};
type State='disconnected'|'loading'|'ready'|'unavailable'|'stale'|'error';
export type Account={state:State;wallet:string|null;data:Portfolio|null;access:Snapshot|null;retry:()=>void};
export const PortfolioContext=createContext<Account>({state:'disconnected',wallet:null,data:null,access:null,retry:()=>{}});
export const usePortfolio=()=>useContext(PortfolioContext);

// A fictional member before the first release has no issued assets or rank.
// This context supplies display data only. It cannot create a wallet session.
export function FoundingSample({children}:{children:ReactNode}){
  const [sample]=useState<Account>(()=>{
    const balances:Portfolio={positions:[],cards:[],highestLevel:0,
      submission:{available:false,eligibleTickers:[],status:'No release yet',score:null,rank:null}};
    return {wallet:'Sample collector',state:'ready',data:balances,retry:()=>{},
      access:{simulation:true,asOf:Date.now(),eligible:null,rank:null,balances}};
  });
  return <PortfolioContext.Provider value={sample}>{children}</PortfolioContext.Provider>;
}

export const amount=(s:string)=>typeof s==='string'&&/^(0|[1-9]\d{0,10})(\.\d{1,9})?$/.test(s);
export const positive=(s:string)=>amount(s)&&/[1-9]/.test(s);
export function format(value:string) {
  const [whole,fraction]=value.split('.');
  return BigInt(whole).toLocaleString('en-US')+(fraction?'.'+fraction:'');
}

export const freshnessMs=5*60_000; // local display expiry only, never a price or settlement rule

export function PersonalStatus(){
  const {state,retry}=usePortfolio();
  const {months}=useFeed();
  if(months&&state==='disconnected')return <p>Choose <b>My portfolio</b> in the footer to view your positions.</p>;
  if(state==='ready')return null;
  if(state==='disconnected')return <p>Check a public address without signing. You can sign in for a personal rank once a holder list is available. <a className="text" href="/eligibility">Check eligibility <Icon name="arrow"/></a></p>;
  if(state==='loading')return <p role="status">Checking your balances…</p>;
  if(state==='unavailable')return <p>Balances and rewards are unavailable. You can still check eligibility and holder rank.</p>;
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
    <a className="link" href={doc(k==='refund'?'/memes/commitments/':k==='cards'?'/cards/rewards/':'/stake/claims/')}>How {k==='refund'?'refunds':'claims'} work <Icon name="arrow"/></a>
  </details>)}</div>;
}
