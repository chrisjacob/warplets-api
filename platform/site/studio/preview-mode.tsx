import {useEffect,useState} from 'react';

// Navigation is document-based. Remember only the selected view in this tab.
// No wallet identifier, raw snapshot, URL override or persistent setting.
const local=location.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
// Only the separate, invitation-gated demo build may show this UI over HTTPS.
// Neither a link nor a saved preference can enable it in a normal build.
export const demo=import.meta.env.MODE==='studio-preview'&&location.origin==='https://app-local.10x.meme';
const key=demo?'studio:demo-months:v1':'studio:15-month-preview:v1';
type View='public'|'collector'|null;
function read():View{
  if(local||demo)try{
    const v=sessionStorage.getItem(key);
    if(demo)return v==='collector'?v:null;
    if(v==='public'||v==='collector')return v;
  }catch{/* Storage disabled. The standard preview still works. */}
  return null;
}
export const mode=read();
if(local||demo)window.addEventListener('pageshow',e=>{
  if(e.persisted&&mode!==read())location.replace(location.pathname.startsWith('/memes/')?'/memes':location.pathname);
});

function save(next:View){
  if(next)sessionStorage.setItem(key,next);
  else sessionStorage.removeItem(key);
  if(read()!==next)throw Error();
}

export function DemoTimeline(){
  const [failed,setFailed]=useState(false);
  const [selected,select]=useState(!!mode);
  function choose(months:boolean){
    if(!demo||months===selected)return;
    try{save(months?'collector':null);}catch{setFailed(true);return;}
    const path=location.pathname;
    // Social uses its own records in both scenarios. Leave drafts untouched.
    if(path==='/social'||path.startsWith('/social/'))select(months);
    else if(path.startsWith('/memes/'))location.replace('/memes');
    else if((path==='/cards'||path==='/stake'||path==='/earn')&&location.search)location.replace(path+location.hash);
    else location.reload();
  }
  return <aside className="demo-timeline" aria-label="Preview data">
    <div className="wrap"><strong>Demo</strong>
      <div role="group" aria-label="Example data">
        <button type="button" aria-pressed={!selected} onClick={()=>choose(false)}>First launch</button>
        <button type="button" aria-pressed={selected} onClick={()=>choose(true)}>15 months</button>
      </div>
    </div>
    {failed&&<p role="alert">Enable tab storage to change the example.</p>}
  </aside>;
}

export function PreviewButton({position}:{position:'footer'|'bar'|'wallet'}){
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(position==='footer'&&location.hash==='#local-preview')document.getElementById('local-preview')?.focus();
  },[position]);
  if(!local)return null;
  const account=position==='wallet';
  const next:View=account?(mode==='collector'?'public':'collector'):mode?null:'public';
  const label=account?(mode==='collector'?'Public view':'Sample wallet'):mode?
    (position==='bar'?'Exit preview':'Return to first launch'):'Preview 15 months';
  function change(){
    try{
      save(next);
    }catch{setFailed(true);return;}
    const path=location.pathname;
    // On exit a fictional detail page has no counterpart in the founding view.
    if(account)location.reload();
    else location.assign(path.startsWith('/memes/')?'/memes':path);
  }
  return <><button type="button" id={position==='footer'?'local-preview':undefined}
    className={account?'wallet':position==='bar'?'preview-end':'preview-switch'} onClick={change}>
    {position==='footer'&&<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6m10-6v6M3 11h18m-13 5h8"/></svg>}{label}</button>
    {failed&&<span role="alert">This preview needs tab storage. Check your browser settings.</span>}</>;
}
