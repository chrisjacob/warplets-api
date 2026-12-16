import {useEffect,useState} from 'react';

// Navigation is document-based. Remember only the selected view in this tab.
// No wallet identifier, raw snapshot, URL override or persistent setting.
const local=location.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
const key='studio:15-month-preview:v1';
type View='public'|'collector'|null;
function read():View{
  if(local)try{
    const v=sessionStorage.getItem(key);
    if(v==='public'||v==='collector')return v;
  }catch{/* Storage disabled. The standard preview still works. */}
  return null;
}
export const mode=read();
if(local)window.addEventListener('pageshow',e=>{
  if(e.persisted&&mode!==read())location.replace(location.pathname.startsWith('/memes/')?'/memes':location.pathname);
});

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
      if(next)sessionStorage.setItem(key,next);
      else sessionStorage.removeItem(key);
      if(read()!==next)throw Error();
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
