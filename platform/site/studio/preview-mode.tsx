import {useEffect,useState} from 'react';
import {Icon} from './icon';

// One tab, no account identifier, snapshot or URL override.
const local=location.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(location.hostname);
export const demo=import.meta.env.MODE==='studio-preview'&&location.origin==='https://app-local.10x.meme';
const key=demo?'studio:demo-months:v1':'studio:15-month-preview:v1';
type View='public'|'collector'|null;
type Length=1|15|60;
function read(){
  if(local||demo)try{
    const v=sessionStorage.getItem(key);
    if(v==='collector'||v==='collector60'||(local&&(v==='public'||v==='public60')))return v;
  }catch{/* Storage disabled. The standard view still works. */}
  return null;
}
const stored=read();
export const count:Length=!stored?1:stored.endsWith('60')?60:15;
export const mode:View=!stored?null:stored.startsWith('collector')?'collector':'public';
if(local||demo)window.addEventListener('pageshow',e=>{
  if(e.persisted&&stored!==read())location.replace(location.pathname.startsWith('/memes/')?'/memes':location.pathname);
});

export function DemoTimeline(){
  const [failed,setFailed]=useState(false);
  const [selected,setSelected]=useState<Length>(count);
  useEffect(()=>{
    if(local&&location.hash==='#local-preview')document.getElementById('local-preview')?.focus();
  },[]);
  if(!local&&!demo)return null;
  function change(length:Length,view=mode??(demo?'collector':'public')){
    const next=length===1?null:view+(length===60?'60':'');
    try{
      if(next)sessionStorage.setItem(key,next);
      else sessionStorage.removeItem(key);
      if(read()!==next)throw Error();
    }catch{setFailed(true);return;}
    setFailed(false);
    const path=location.pathname;
    // Keep the editor mounted and let the community refresh only its topics.
    if(demo&&(path==='/social'||path.startsWith('/social/'))){
      setSelected(length);
      window.dispatchEvent(new CustomEvent('studio:timeline',{detail:length}));
      return;
    }
    history.scrollRestoration='manual';
    if(length===count)location.reload();
    else if(path.startsWith('/memes/'))location.replace('/memes');
    else if(local)location.assign(path);
    else if(['/cards','/stake','/earn'].includes(path)&&location.search)location.replace(path+location.hash);
    else location.reload();
  }

  return <div className="timeline-picker">
    <span id="timeline-label"><Icon name="clock"/>Demo</span>
    <div role="group" aria-labelledby="timeline-label" id="timeline-options">
      {([1,15,60] as const).map(length=><button type="button" key={length}
        aria-pressed={selected===length} id={local&&length===(selected===1?15:1)?'local-preview':undefined}
        onClick={()=>length!==selected&&change(length)}>
        {length===1?'First launch':length+' months'}
      </button>)}
    </div>
    {local&&mode&&<button type="button" className="timeline-account" onClick={()=>change(count,mode==='collector'?'public':'collector')}>
      {mode==='collector'?'Public view':'My portfolio'}
    </button>}
    {failed&&<p role="alert">Enable tab storage to switch views.</p>}
  </div>;
}
