import {createContext,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {count,demo} from './preview-mode';
import {loadBriefs,topicBook,topicRoute,type Briefs,type Topics} from './community-topics';
import type {Score} from '../../studio/community/earn.mjs';
import type {ResultsData} from './results';
import outrun from '../../studio/community/outrun.json';

export type Creator={
  id:string; name:string; wallet:string|null; streak:number; badges:number[]; title:string; percent:number;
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
  releaseTags?:boolean;
  compact?:boolean;expires:number|null;now:number;me:Member|null;revisionKey:string|null;topics:Record<string,[string,string,string]>;boost:boolean;paused:boolean;
  posts:Contribution[];post?:Contribution;parent?:Contribution;creator?:Creator;owner?:Creator;notice:string;before?:number;after?:string;older?:number;
  unread:boolean;notices:{id:number;kind:string;target:string;label:string;at:number;seen:number;deliveries:Record<string,{status:string}>}[];
  queue:{id:string;action:string;at:number;reason:string}[];controls:{id:string;name:string;kind:string}[];
  challenge?:{id:string;pin:string;message:string;until:number};fixtureWallets:string[];closed?:boolean;more?:boolean;
  referrals?:{shares:number;visits:number;joins:number};action?:string;id?:string;receipt?:string;reason?:string;draft?:Contribution&{edit?:string};image?:string;
}&Partial<Omit<ResultsData,'now'|'me'>>;
export const query=new URLSearchParams(location.search);
const [,area,part,id]=location.pathname.split('/');
export const page=area==='social'?(part||'feed'):area||'home';
export const context={page,score:page==='earn'&&/^#score-[a-z0-9-]{1,80}$/.test(location.hash)?location.hash.slice(7):undefined,post:page==='post'?id:page==='compose'?query.get('edit')||query.get('parent'):null,
  creator:page==='creator'?id:null,wallet:page==='wallet'?id:null,feed:query.get('feed'),
  tag:query.get('tag'),notice:Number(query.get('notice'))||undefined,after:query.get('after'),before:Number(query.get('before'))||undefined};
type State={data:Community;topics:Topics;send:(input:Record<string,unknown>)=>Promise<Community|null>;busy:boolean};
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

async function request(input:Record<string,unknown>,revisionKey?:string|null){
  // A preview header outside Social only needs the bounded Home summary.
  const summary=area==='social'?null:page==='earn'?(context.score?null:'earn'):'home';
  const plainRead=input.kind==='read'&&summary;
  const route=area==='social'&&context.tag?{...context,...await topicRoute(context.tag,count)}:context;
  const response=await fetch('/api/studio/community'+(plainRead?'/'+summary:''),
    plainRead?{credentials:'same-origin'}:{method:'POST',credentials:'same-origin',
    headers:{'content-type':'application/json'},body:JSON.stringify({...input,context:route,revisionKey})});
  const json=await response.json();
  if(!response.ok)throw Error(serviceLabel(json.message||'Please try again shortly.'));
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
export function CommunityProvider({children}:{children:ReactNode}){
  // In the invited preview the mast and the current page share one read.
  const inherited=useContext(CommunityContext);
  return inherited?<>{children}</>:<CommunitySession>{children}</CommunitySession>;
}
function CommunitySession({children}:{children:ReactNode}){
  const [data,setData]=useState<Community|null>(null);
  const [briefs,setBriefs]=useState<Briefs>([]);
  const [length,setLength]=useState(count);
  const topics=useMemo(()=>data&&topicBook(data.topics,briefs,length),[data,briefs,length]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const active=useRef(false);
  const updates=useRef<BroadcastChannel|null>(null);
  async function send(input:Record<string,unknown>){
    if(active.current)return null;
    active.current=true;setBusy(true);setError('');
    try{
      // Preserve the server-wide 32 KiB transport limit even for a 10,000
      // character article made entirely of four-byte Unicode code points.
      if(input.kind==='publish'&&typeof input.text==='string'&&new Blob([JSON.stringify(input)]).size>26000){
        const upload=crypto.randomUUID(),text=input.text;
        let parts=0;
        for(let i=0;i<text.length;i+=4000){
          await request({kind:'textPart',upload,index:parts++,part:text.slice(i,i+4000)},data?.revisionKey);
        }
        input={...input,upload,parts,text:''};
      }
      const next=await request(input,data?.revisionKey);
      if(!next.compact)setData(next);
      if(['verify','logout','deleteAccount'].includes(String(input.kind))&&'BroadcastChannel' in window){
        updates.current?.postMessage('changed');
      }
      return next;
    }catch(e){
      setError(e instanceof Error?e.message:'Please try again.');
      return null;
    }finally{active.current=false;setBusy(false);}
  }
  useEffect(()=>{
    const end=data?.expires;
    if(!end)return;
    function expire(){
      if(Date.now()>=end!){setData(null);setError('Your profile session expired. Reload to sign in again.');}
    }
    const timer=setTimeout(expire,Math.max(0,end-Date.now()));
    window.addEventListener('focus',expire);
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',expire);};
  },[data?.expires]);
  useEffect(()=>{
    let cancelled=false;
    void Promise.all([request({kind:'read'}),loadBriefs(area==='social'||page==='home'?count:1)]).then(async ([result,items])=>{
      if(cancelled)return;
      setBriefs(items);
      if(page==='post'&&result.post){
        if(query.get('via')==='share'){
          try{sessionStorage.setItem('10x-via',result.post.id);}catch{/* Optional conversion attribution. */}
          await request({kind:'referredVisit',id:result.post.id},result.revisionKey).catch(()=>null);
        }
        if(result.me&&result.me.id!==result.post.author.id)
          await request({kind:'view',id:result.post.id,revision:result.post.revision},result.revisionKey).catch(()=>result);
      }
      if(!cancelled)setData(result);
    }).catch(()=>{if(!cancelled)setError('Couldn’t load your feed. Please try again.');});
    const resume=(e:PageTransitionEvent)=>{if(e.persisted)location.reload();};
    function timeline(e:Event){
      const n=(e as CustomEvent).detail;
      if(n!==1&&n!==15&&n!==60)return;
      setLength(n);
      if(n>1)void loadBriefs(n).then(items=>{if(!cancelled)setBriefs(items);})
        .catch(()=>{if(!cancelled)setError('Couldn’t load the Meme topics.');});
    }
    if(demo&&area==='social')window.addEventListener('studio:timeline',timeline);
    const channel='BroadcastChannel' in window?new BroadcastChannel('10x-profile'):null;
    updates.current=channel;
    if(channel)channel.onmessage=()=>{setData(null);location.reload();};
    window.addEventListener('pageshow',resume);
    return ()=>{
      cancelled=true;channel?.close();window.removeEventListener('pageshow',resume);
      window.removeEventListener('studio:timeline',timeline);
    };
  },[]);
  return <>
    {error&&<div className="community-error" role="alert">{error} <button onClick={()=>location.reload()}>Reload</button></div>}
    {data&&topics?<CommunityContext.Provider value={{data,topics,send,busy}}>{children}</CommunityContext.Provider>:
      !error&&<p role="status" className="reading-community">Opening community…</p>}
  </>;
}
