import {useSyncExternalStore} from 'react';
import {demo} from './preview-mode';
import portraits from './assets/avatars.webp';
import './avatar.css';

export type Person={name:string;id?:string;avatar?:number|null};

// The invitation may already be running an older in-memory service. Its
// choice is scoped to this tab and public creator ID. Server choices win.
const changed='studio:portrait';
const key=(id:string)=>'studio:portrait:'+id;
export function saveTabPortrait(id:string,value:number){
  sessionStorage.setItem(key(id),String(value));
  window.dispatchEvent(new Event(changed));
}
function listen(refresh:()=>void){
  window.addEventListener(changed,refresh);
  return ()=>window.removeEventListener(changed,refresh);
}
export function portraitFor({id,name,avatar}:Person){
  if(demo&&id&&avatar===undefined){
    try{
      const v=sessionStorage.getItem(key(id));
      if(v!==null)avatar=Number(v);
    }catch{/* A private tab may block storage. */}
  }
  if(typeof avatar==='number'&&Number.isInteger(avatar)&&avatar>=0&&avatar<16)return avatar;
  if(id&&/^studio-[0-5]$/.test(id))return Number(id.at(-1));
  // Original six are reserved for the founders of the sample feed.
  let n=0;
  for(const ch of id||name)n=(31*n+ch.charCodeAt(0))>>>0;
  return 6+n%10;
}
export function Avatar({person,className=''}:{person:Person;className?:string}){
  const slot=demo?useSyncExternalStore(listen,()=>portraitFor(person)):portraitFor(person);
  return <span className={'profile-avatar '+className} data-avatar={slot} aria-hidden="true">
    <img alt="" width="544" height="544" src={portraits}
      style={{transform:'translate('+(-25*(slot%4))+'%,'+(-25*Math.floor(slot/4))+'%)'}}/>
  </span>;
}
