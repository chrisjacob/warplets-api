import {createContext,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Placeholder} from './deferred';
import {count,demo} from './preview-mode';
import {loadBriefs,topicBook,topicRoute,type Briefs,type Topics} from './community-topics';
import type {Score} from '../../studio/community/earn.mjs';
import type {ResultsData} from './results';
import outrun from '../../studio/community/outrun.json';

export type Creator={
  id:string; name:string; avatar?:number|null; wallet:string|null; streak:number; badges:number[]; title:string; percent:number;
  highest:number|null; discovery:{usd:number|null;weight:number;missing:number;asOf:number|null};
  positions:{token:string;quantity:number;at:number;verified:boolean;active:boolean}[];
  following:boolean; muted:boolean;
};
type Card={id:string;level:number;status:string};
type Settings={email:boolean;push:boolean;permission:string;quiet:boolean;responses:boolean;milestones:boolean;results:boolean;rewards:boolean};
export type Member=Omit<Creator,'following'|'muted'>&{
  bank:string[];breakdown:number[];penalty:number;used:number;limit:number;settings:Settings;social:boolean;
  linked:number|null;walletChanged:number|null;recovered:number|null;cards:Card[];usable?:Card|null;reset:number;sustained:boolean;
};
export type Contribution={
  id:string;revision:number;author:Creator;original:number;at:number;article:boolean;excerpt?:boolean;text:string;tags:string[];
  parent:string|null;credit:string;source:string;video:{id:string;available:boolean}|null;media:string[];alt?:string[];copies:string[];
  liked:boolean;likes:number;replies:number;score:Score|null;
};
export type Community={
  releaseTags?:boolean;avatarPresets?:boolean;
  compact?:boolean;expires:number|null;now:number;me:Member|null;revisionKey:string|null;topics:Record<string,[string,string,string]>;boost:boolean;paused:boolean;
  posts:Contribution[];post?:Contribution;parent?:Contribution;creator?:Creator;owner?:Creator;notice:string;before?:number;after?:string;older?:number;
  unread:boolean;notices:{id:number;kind:string;target:string;label:string;at:number;seen:number;deliveries:Record<string,{status:string}>}[];
  queue:{id:string;action:string;at:number;reason:string}[];controls:{id:string;name:string;kind:string;avatar?:number|null}[];
  challenge?:{id:string;pin:string;message:string;until:number};fixtureWallets:string[];closed?:boolean;more?:boolean;
  referrals?:{shares:number;visits:number;joins:number};action?:string;id?:string;receipt?:string;reason?:string;draft?:Contribution&{edit?:string};image?:string;
}&Partial<Omit<ResultsData,'now'|'me'>>;
function communityRoute(url:URL){
  const query=url.searchParams;
  const [,area,part,id]=url.pathname.split('/');
  const page=area==='social'?(part||'feed'):area||'home';
  const context={page,score:page==='earn'&&/^#score-[a-z0-9-]{1,80}$/.test(url.hash)?url.hash.slice(7):undefined,
    post:page==='post'?id:page==='compose'?query.get('edit')||query.get('parent'):null,
    creator:page==='creator'?id:null,wallet:page==='wallet'?id:null,feed:query.get('feed'),
    tag:query.get('tag'),notice:Number(query.get('notice'))||undefined,after:query.get('after'),before:Number(query.get('before'))||undefined};
  return {url,query,area,page,context,length:count};
}
type Route=ReturnType<typeof communityRoute>;
type State=Route&{data:Community;topics:Topics;send:(input:Record<string,unknown>)=>Promise<Community|null>;busy:boolean};
const CommunityContext=createContext<State|null>(null);
export function useCommunity(){
  const state=useContext(CommunityContext);
  if(!state)throw Error('Community unavailable');
  return state;
}
// Preserve stored receipts, consent text and user content. Only map known
// service messages when they are displayed, including older inbox entries.
const serviceLabels=new Map([
  ['Use a fictional alias of 3–20 letters, numbers or dashes.','Start your username with a letter. Use 3–20 letters, numbers, underscores or dashes.'],
  ['Use the original sign-in method or choose another alias.','Use your original sign-in method or choose another username.'],
  ['Check the local clock and restart recovery.','Check your clock and restart recovery.'],
  ['Confirm your alias to close the profile.','Confirm your username to close the profile.'],
  ['Local sessions full. Sign out of unused sessions.','Sign out of unused sessions and try again.'],
  ['Local assessment paused. Your submission is saved for later review.','Assessment paused. Your submission is saved for later review.'],
  ['Offline screen passed.','Review complete.'],
  ['Media is paused. Keep your local draft.','Uploads are paused. Keep your draft and try again later.'],
  ['Sample wallet verified. Check your public details.','Wallet linked. Check your public details.'],
  ['Your sample awards are ready to review.','Your awards are ready to review.'],
  ['Sample history already exists.','Reward history is already available.'],
  ['Verify a sample wallet before quoting.','Verify a wallet before reviewing costs.'],
  ['Choose a simulated outcome.','Choose an outcome.'],
  ['Recheck your selection, deadline and quote. A fresh sample wallet proof is required within five minutes.',
    'Recheck your selection, deadline and quote. Verify your wallet within five minutes of claiming.']
]);
export const serviceLabel=(message:string)=>serviceLabels.get(message)??message;

async function request({area,page,context,length}:Route,input:Record<string,unknown>,revisionKey?:string|null,signal?:AbortSignal){
  // A preview header outside Social only needs the bounded Home summary.
  const summary=area==='social'?null:page==='earn'?(context.score?null:'earn'):'home';
  const plainRead=input.kind==='read'&&summary;
  const route=area==='social'&&context.tag?{...context,...await topicRoute(context.tag,length)}:context;
  const response=await fetch('/api/studio/community'+(plainRead?'/'+summary:''),
    plainRead?{credentials:'same-origin',signal}:{method:'POST',credentials:'same-origin',signal,
    headers:{'content-type':'application/json'},body:JSON.stringify({...input,context:route,revisionKey})});
  const json=await response.json().catch(()=>null);
  if(!json||typeof json!=='object'||Array.isArray(json))throw Error('We couldn’t verify the response.');
  if(!response.ok)throw Error(serviceLabel(json.message||'Please try again shortly.'));
  if(input.kind==='publish'&&(!json.me||!json.topics||!Array.isArray(json.posts)||
    typeof json.action!=='string'||json.action==='approve'&&!json.id))throw Error('We couldn’t verify the publication.');
  // Older workspaces retain the first editorial posts. Update only their
  // original seed revisions for display, preserving IDs, replies and records.
  if(json.topics?.pico)json.topics.pico[2]=outrun.title;
  for(const p of [json.post,json.parent,...(json.posts??[])]){
    if(p?.revision!==1)continue;
    if(p.id==='lunar-relay'&&p.author?.id==='studio-0')p.text=outrun.post;
    if(p.id==='race-day'&&p.author?.id==='studio-2')p.text=outrun.reply;
  }
  return json as Community;
}

type Snapshot={data:Community;briefs:Briefs};
async function readCommunity(route:Route,signal?:AbortSignal):Promise<Snapshot>{
  const [data,briefs]=await Promise.all([request(route,{kind:'read'},null,signal),
    loadBriefs(route.area==='earn'?1:route.length)]);
  signal?.throwIfAborted();
  const retry=route.page==='compose'&&route.query.get('retry');
  if(data.me&&retry){
    try{
      const saved=await request(route,{kind:'queued',id:retry},data.revisionKey,signal);
      if(saved.revisionKey===data.revisionKey)data.draft=saved.draft;
    }catch(error){
      // A resolved moderation entry has no draft any more. Keep the profile
      // link available in the composer instead of failing the entire page.
      if(!(error instanceof Error&&error.message==='This draft is no longer in the queue.'))throw error;
    }
  }
  signal?.throwIfAborted();
  if(data.expires&&Date.now()>=data.expires)throw Error('Your profile session expired.');
  return {data,briefs};
}

// Keep one committed navigation only. The next route consumes this read on
// mount. A speculative import must never record a visit or an eligible view.
let epoch=0;
let staged:{href:string;length:number;value:Snapshot}|undefined;
let pendingAction:Promise<Community>|undefined;
function discard(){
  ++epoch;
  staged=undefined;
}
export async function preloadCommunity(url:URL,signal?:AbortSignal){
  signal?.throwIfAborted();
  const route=communityRoute(new URL(url.href));
  discard();
  const id=epoch;
  // A navigation immediately following e.g. a like or sign-out must read
  // the state after that action. An action failure belongs to its own page.
  if(pendingAction)await pendingAction.catch(()=>null);
  signal?.throwIfAborted();
  if(id!==epoch)return;
  const value=await readCommunity(route,signal);
  if(signal?.aborted||id!==epoch)return;
  staged={href:route.url.href,length:route.length,value};
  signal?.addEventListener('abort',()=>{if(id===epoch)discard();},{once:true});
}
function clearProfile(){
  discard();
  window.dispatchEvent(new Event('studio:community-clear'));
}
window.addEventListener('pagehide',clearProfile);

type ProviderProps={children:ReactNode;pending?:ReactNode};
export function CommunityProvider({children,pending}:ProviderProps){
  // In the invited preview the mast and the current page share one read.
  const inherited=useContext(CommunityContext);
  return inherited?<>{children}</>:<CommunitySession pending={pending}>{children}</CommunitySession>;
}
function CommunitySession({children,pending}:ProviderProps){
  // Snapshot URL and query on each keyed navigation. In a transition the
  // previous view can still be mounted after the browser URL has changed.
  const [route]=useState(()=>communityRoute(new URL(location.href)));
  const {url,area,page,query}=route;
  const snapshot=staged?.href===url.href&&staged.length===route.length?staged.value:undefined;
  const ready=snapshot?.data.expires&&Date.now()>=snapshot.data.expires?undefined:snapshot;
  const [data,setData]=useState<Community|null>(()=>ready?.data??null);
  const [briefs,setBriefs]=useState<Briefs>(()=>ready?.briefs??[]);
  const [length,setLength]=useState(route.length);
  const life=useRef<AbortController|null>(null);
  const current=()=>!!life.current&&!life.current.signal.aborted&&(area==='social'||area==='earn'?
    url.pathname===location.pathname&&url.search===location.search:
    !/^\/(?:social|earn)(?:\/|$)/.test(location.pathname));
  useLayoutEffect(()=>{
    if(snapshot&&staged?.value===snapshot)discard();
  },[]);
  const topics=useMemo(()=>data&&topicBook(data.topics,briefs,length),[data,briefs,length]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef(false);
  const updates=useRef<BroadcastChannel|null>(null);
  async function send(input:Record<string,unknown>){
    if(active.current||!life.current||!current()||data?.expires&&Date.now()>=data.expires)return null;
    const {signal}=life.current;
    let action:Promise<Community>|undefined;
    active.current=true;setBusy(true);setError('');
    try{
      // Preserve the server-wide 32 KiB transport limit even for a 10,000
      // character article made entirely of four-byte Unicode code points.
      if(input.kind==='publish'&&typeof input.text==='string'&&new Blob([JSON.stringify(input)]).size>26000){
        const upload=crypto.randomUUID(),text=input.text;
        let parts=0;
        for(let i=0;i<text.length;i+=4000){
          if(!current())return null;
          await request(route,{kind:'textPart',upload,index:parts++,part:text.slice(i,i+4000)},data?.revisionKey,signal);
        }
        input={...input,upload,parts,text:''};
      }
      if(!current())return null;
      const changesSession=['verify','logout','deleteAccount'].includes(String(input.kind));
      discard();
      // Let a requested account change finish even if the user leaves the
      // profile. A new route must not keep showing the previous identity.
      action=pendingAction=request(route,input,data?.revisionKey,changesSession?undefined:signal);
      const next=await action;
      if(changesSession){
        clearProfile();
        if(updates.current)updates.current.postMessage('changed');
        else if('BroadcastChannel' in window){
          const channel=new BroadcastChannel('10x-profile');
          channel.postMessage('changed');channel.close();
        }
        if(!current()){location.reload();return null;}
      }
      if(!current())return null;
      if(!next.compact)setData(next);
      return next;
    }catch(e){
      if(current())setError(e instanceof Error?e.message:'Please try again.');
      return null;
    }finally{
      if(pendingAction===action)pendingAction=undefined;
      active.current=false;setBusy(false);
    }
  }
  useEffect(()=>{
    const end=data?.expires;
    if(!end)return;
    function expire(){
      if(Date.now()>=end!){clearProfile();life.current?.abort();setData(null);setError('Your profile session expired. Reload to sign in again.');}
    }
    const timer=setTimeout(expire,Math.max(0,end-Date.now()));
    window.addEventListener('focus',expire);
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',expire);};
  },[data?.expires]);
  useEffect(()=>{
    // A Suspense boundary can hide and reveal a mounted composer. Dispose
    // the session only on unmount, never on layout-effect cleanup.
    const controller=life.current=new AbortController();
    const {signal}=controller;
    function record(result:Community){
      if(!current()||page!=='post'||!result.post)return;
      const {id,revision,author}=result.post;
      if(query.get('via')==='share'){
        try{sessionStorage.setItem('10x-via',id);}catch{/* Optional conversion attribution. */}
        void request(route,{kind:'referredVisit',id},result.revisionKey,signal).catch(()=>null);
      }
      if(result.me&&result.me.id!==author.id)
        void request(route,{kind:'view',id,revision},result.revisionKey,signal).catch(()=>null);
    }
    if(ready)record(ready.data);
    else void readCommunity(route,signal).then(({data:result,briefs:items})=>{
      if(signal.aborted||!current())return;
      setBriefs(items);
      setData(result);
      record(result);
    }).catch(()=>{if(!signal.aborted&&current())setError('Couldn’t load your feed. Please try again.');});
    function invalidate(){
      clearProfile();
      controller.abort();
      setData(null);
      location.reload();
    }
    const resume=(e:PageTransitionEvent)=>{if(e.persisted)invalidate();};
    function timeline(e:Event){
      const n=(e as CustomEvent).detail;
      if(n!==1&&n!==15&&n!==60)return;
      setLength(n);
      if(n>1)void loadBriefs(n).then(items=>{if(current())setBriefs(items);})
        .catch(()=>{if(current())setError('Couldn’t load the Meme topics.');});
    }
    if(demo&&area==='social')window.addEventListener('studio:timeline',timeline);
    const channel='BroadcastChannel' in window?new BroadcastChannel('10x-profile'):null;
    updates.current=channel;
    if(channel)channel.onmessage=invalidate;
    window.addEventListener('pageshow',resume);
    return ()=>{
      controller.abort();
      updates.current=null;
      channel?.close();window.removeEventListener('pageshow',resume);
      window.removeEventListener('studio:timeline',timeline);
    };
  },[]);
  return <>
    {error&&<div className="community-error" role="alert">{error} <button onClick={()=>location.reload()}>Reload</button></div>}
    {data&&topics?<CommunityContext.Provider value={{...route,data,topics,send,busy}}>{children}</CommunityContext.Provider>:
      !error&&(pending??<Placeholder/>)}
  </>;
}
