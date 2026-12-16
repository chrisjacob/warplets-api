import {useEffect,useState} from 'react';
import {Icon} from './icon';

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
  const [months,setMonths]=useState(!!mode);
  useEffect(()=>{
    if(local&&location.hash==='#local-preview')document.getElementById('local-preview')?.focus();
  },[]);
  if(!local&&!demo)return null;

  function change(next:View){
    try{save(next);}catch{setFailed(true);return;}
    setFailed(false);
    const path=location.pathname;
    // The same community is available in both timelines. Keep unfinished posts.
    if(demo&&(path==='/social'||path.startsWith('/social/'))){
      setMonths(!!next);
      return;
    }
    // A timeline change starts at the new content, not the old footer position.
    history.scrollRestoration='manual';
    if(next&&mode)location.reload();
    else if(path.startsWith('/memes/'))location.replace('/memes');
    else if(local)location.assign(path);
    else if(['/cards','/stake','/earn'].includes(path)&&location.search)location.replace(path+location.hash);
    else location.reload();
  }

  return <div className="timeline-picker">
    <span id="timeline-label"><Icon name="clock"/>Demo</span>
    <div role="group" aria-labelledby="timeline-label" id="timeline-options">
      <button type="button" aria-pressed={!months} id={local&&months?'local-preview':undefined}
        onClick={()=>months&&change(null)}>First launch</button>
      <button type="button" aria-pressed={months} id={local&&!months?'local-preview':undefined}
        onClick={()=>!months&&change(demo?'collector':'public')}>15 months</button>
    </div>
    {local&&mode&&<button type="button" className="timeline-account" onClick={()=>change(mode==='collector'?'public':'collector')}>
      {mode==='collector'?'Public view':'My portfolio'}
    </button>}
    {failed&&<p role="alert">Enable tab storage to switch views.</p>}
  </div>;
}
