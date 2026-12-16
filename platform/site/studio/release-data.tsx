import {Icon} from './icon';
import {useEffect, useState} from 'react';
import art from './assets/warplet-exponential.webp';
import standard from '../../studio/standard-v1.json';
import './event-band.css';

// Only the review server's static announcement and read-only test snapshots.
// Times are UTC milliseconds. Amounts are base-unit strings, never JSON floats.
// Only this schedule has been selected for the one-second preview.
export const previewSchedule='exact-finish';
export type Release = {
  id:string; ticker:string; name:string; spec:string;
  phase:'upcoming'|'presale'|'launch'|'active'|'historical';
  story?:string; deviations?:string; mint?:string;
  opensAt?:number; closesAt?:number; activatedAt?:number; asOf?:number; validUntil?:number;
  sale?:{funded:string; peak:string; min:string; max:string; feasible:string; wallets:number};
  pool?:{quote:string; tokens:string; schedule:typeof previewSchedule};
  market?:{fdv:string; openFdv:string; highFdv:string};
};
export const founding:Release={
  id:'10x', ticker:'10X', name:'10X Everything', phase:'upcoming', spec:standard.version,
  story:'For the people who look at an impossible idea and ask what it would take to make it real.',
};

export const pathFor=(release:Release)=>'/memes/'+release.id;
export const isCurrent=(r:Release,now:number)=>!!r.asOf && !!r.validUntil && r.asOf<=now && now<r.validUntil;
export function phaseDeadline(r:Release) {
  if(r.phase==='presale')return r.closesAt;
  if(r.phase==='launch' && r.activatedAt)return r.activatedAt+standard.protectionSeconds*1000;
}
export function remaining(deadline:number, now:number) {
  const s=Math.max(0,Math.ceil((deadline-now)/1000));
  const clock=[Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0'));
  return (s>=86400?Math.floor(s/86400)+'d ':'')+clock.join(':');
}

// Repaint only the local clock. Tab suspension never stretches a fee window,
// advances a presale to a funded launch, or starts another network request.
export function useReleaseTime(release:Release) {
  return useSnapshotTime(release.validUntil,phaseDeadline(release));
}

// With no event deadline a snapshot needs only a single expiry wakeup.
export function useSnapshotTime(validUntil?:number,deadline?:number) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if(!deadline&&!validUntil)return;
    let timer:number;
    function tick(){
      window.clearTimeout(timer);
      const current=Date.now();
      setNow(current);
      const expiry=validUntil&&validUntil>current?validUntil-current:Infinity;
      const change=deadline&&deadline>current&&expiry!==Infinity?(deadline-current-1)%1000+1:Infinity;
      const delay=Math.min(expiry,change);
      if(Number.isFinite(delay)) timer=window.setTimeout(tick,Math.min(delay,2147483647));
    }
    tick();
    document.addEventListener('visibilitychange',tick);
    window.addEventListener('pageshow',tick);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange',tick);
      window.removeEventListener('pageshow',tick);
    };
  },[deadline,validUntil]);
  return now;
}

export function LaunchBanner({release:r}:{release:Release}) {
  const now=useReleaseTime(r);
  const deadline=phaseDeadline(r);
  const sale=r.phase==='presale';
  if(!sale&&r.phase!=='launch')return null;
  const start=sale?r.opensAt:r.activatedAt;
  const available=deadline && start && start<=now && now<deadline && isCurrent(r,now);
  const status=sale?'Presale':'Public launch';
  return <aside aria-label="Launch event" className={'event-band'+(sale?'':' protection-band')}>
    <a className="wrap" href={pathFor(r)+'#event'}>
      {r.id==='10x'&&<img src={art} alt=""/>}
      <strong>${r.ticker} · {status}</strong>
      <span>{available?<>{sale?'Until close':'Protection left'} <b role="timer">{remaining(deadline,now)}</b></>:
        (deadline&&deadline<=now?(sale?'Awaiting settlement':'Protection ended'):'Timing unconfirmed')}</span>
      <b>{sale?'Review presale':'Review fees'} <span aria-hidden="true"><Icon name="arrow"/></span></b>
    </a>
  </aside>;
}
