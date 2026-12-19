import {startTransition} from 'react';
import {demo,mode,syncTimeline} from './preview-mode';

// Match only the Studio document routes. Keep the browser in charge of
// fragments, downloads, new tabs, other origins and all non-document URLs.
const route=/^\/(?:cards|stake|earn|eligibility|memes(?:\/[a-z0-9-]{1,32})?|social(?:\/(?:compose|profile|join|inbox|(?:post|creator|wallet)\/[a-zA-Z0-9_-]{1,64}))?)?$/;
export const summary=(path:string)=>!/^\/(social|earn)(\/|$)/.test(path);
type Render=(url:URL,revision:number,y?:number)=>void;
let render:Render;
let current=new URL(location.href),revision=0;
let task:AbortController|undefined;
// One bounded per-document trail. Keep focus by repeated link index so a
// return to a feed lands on the exact card without storing its contents.
type Place={y:number;path:string;focus?:{href:string;index:number}};
const positions=new Map<number,Place>();
const previous=new Map<number,number>();
function matches(root:HTMLElement,href:string){
  return Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a=>a.href===href);
}
window.addEventListener('studio:community-clear',()=>{positions.clear();previous.clear();});
let entry=0,next=0;

function link(e:Event){
  const a=e.target instanceof Element?e.target.closest<HTMLAnchorElement>('a[href]'):null;
  if(!a||a.target||a.hasAttribute('download')||a.origin!==location.origin||!route.test(a.pathname))return;
  return a;
}

// Preload only public modules on user intent. No background data/identity reads.
async function prepare(url:URL){
  const p=url.pathname;
  if(p.startsWith('/social'))return (await import('./social')).preloadSocial(url);
  if(p.startsWith('/memes'))return Promise.all([import('./releases'),mode&&import('./monthly-releases')]);
  if(p==='/cards')return Promise.all([import('./cards'),mode&&import('./series-cards')]);
  if(p==='/stake')return Promise.all([import('./participate'),mode&&import('./monthly-pools')]);
  if(p==='/earn')return Promise.all([import('./earn-page'),mode&&import('./past-results')]);
  if(p==='/'&&mode)return Promise.all([mode==='collector'?import('./dashboard'):import('./month-home'),import('./social')]);
}

export function navigate(href:string,replace=false){
  void change(new URL(href,location.href),replace?'replace':'push');
}

async function change(url:URL,action:'push'|'replace'|'back',trigger?:HTMLAnchorElement){
  task?.abort();
  const {signal}=task=new AbortController();
  syncTimeline();
  const shared=summary(url.pathname);
  const read=demo?action==='replace'||!shared||!summary(current.pathname):!shared||url.pathname==='/'&&mode;
  try{
    await Promise.all([prepare(url),read&&import('./community').then(m=>m.preloadCommunity(url,signal))]);
  }catch{
    // The route boundary handles a missing chunk and the feed can retry a
    // failed read. Never leave a rejected navigation with a blank screen.
  }
  if(signal.aborted)return;
  const main=trigger?.closest('main');
  const focus=main&&trigger?{href:trigger.href,index:matches(main,trigger.href).indexOf(trigger)}:undefined;
  positions.set(entry,{y:scrollY,path:current.pathname,focus});
  if(positions.size>64){
    const oldest=positions.keys().next().value!;
    positions.delete(oldest);
    previous.delete(oldest);
  }
  if(action==='back'){
    entry=history.state?.studio??0;
  }else{
    const push=action==='push'&&url.href!==location.href;
    if(push){previous.set(++next,entry);entry=next;}
    history[push?'pushState':'replaceState']({studio:entry},'',url);
  }
  const y=action==='back'?positions.get(entry)?.y:undefined;
  startTransition(()=>render(url,++revision,y));
}

export function install(draw:Render){
  render=draw;
  history.scrollRestoration='manual';
  history.replaceState({...history.state,studio:entry},'');
  render(current,revision);
  document.addEventListener('click',e=>{
    if(e.defaultPrevented||e.button!==0||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const a=link(e);
    if(!a)return;
    if(a.pathname===location.pathname&&a.search===location.search&&(!location.hash||a.hash)){
      task?.abort();
      if(a.hash)return;
      e.preventDefault();
      scrollTo(0,0);
      return;
    }
    e.preventDefault();
    // Explicit Back links may revisit a known Social page. Direct visits,
    // native fragment entries and unrelated origins keep the safe href.
    const from=previous.get(entry);
    if(a.hasAttribute('data-return')&&history.state?.studio===entry&&from!==undefined&&
       positions.get(from)?.path===a.pathname){
      task?.abort();
      history.back();
    }else void change(new URL(a.href),'push',a);
  });
  const warm=(e:Event)=>{
    const a=link(e);
    if(a&&a.pathname!==location.pathname)void prepare(new URL(a.href)).catch(()=>{});
  };
  document.addEventListener('pointerover',warm,{passive:true});
  document.addEventListener('focusin',warm);
  window.addEventListener('popstate',()=>{
    task?.abort();
    const url=new URL(location.href);
    if(current.pathname===url.pathname&&(current.search===url.search||entry===history.state?.studio||!history.state))return;
    if(document.querySelector('dialog[open]')){location.reload();return;}
    void change(url,'back');
  });
}

export function committed(url:URL,index:number,y?:number){
  current=url;
  if(!index)return;
  const main=document.getElementById('main');
  const saved=y===undefined?undefined:positions.get(entry)?.focus;
  const anchor=main&&saved?matches(main,saved.href)[saved.index]:undefined;
  (anchor??main)?.focus({preventScroll:true});
  const target=url.hash&&document.getElementById(url.hash.slice(1));
  if(target&&y===undefined)target.scrollIntoView();
  else scrollTo(0,y??0);
}
