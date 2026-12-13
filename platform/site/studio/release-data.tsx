import {useEffect, useState} from 'react';
import art from './assets/warplet-exponential.webp';
import standard from '../../studio/standard-v1.json';
import './releases.css';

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

const record=(x:unknown):x is Record<string,unknown> => !!x && typeof x==='object' && !Array.isArray(x);
const bounded=(x:unknown,n:number) => typeof x==='string' && !!x.trim() && x.length<=n &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x);
const amount=(x:unknown):x is string=>typeof x==='string' && /^(0|[1-9]\d{0,19})$/.test(x) && BigInt(x)<2n**64n;
const match=(x:unknown,pattern:RegExp)=>typeof x==='string' && pattern.test(x);

// Reject unsupported rule sets instead of attributing current terms to an earlier launch.
// Structural checks never establish chain finality, ownership, or eligibility.
export function isRelease(x:unknown):x is Release {
  if(!record(x) || !match(x.id,/^[a-z0-9-]{1,32}$/) || !match(x.ticker,/^[A-Z0-9]{1,12}$/)
    || (x.id==='10x')!==(x.ticker==='10X')
    || !bounded(x.name,70) || x.spec!==standard.version || !match(x.phase,/^(upcoming|presale|launch|active|historical)$/)
    || (x.story!==undefined&&!bounded(x.story,400)) || (x.deviations!==undefined&&!bounded(x.deviations,400))
    || (x.mint!==undefined&&!match(x.mint,/^[1-9A-HJ-NP-Za-km-z]{32,44}$/))) return false;
  for(const t of [x.opensAt,x.closesAt,x.activatedAt,x.asOf,x.validUntil]) {
    if(t!==undefined && (typeof t!=='number'||!Number.isSafeInteger(t)||t<=0||t>253370764799000)) return false;
  }
  if(x.opensAt && x.closesAt && x.opensAt>=x.closesAt) return false;
  if(x.validUntil && (!x.asOf||x.asOf>=x.validUntil)) return false;
  const {sale,pool,market}=x;
  if(sale!==undefined && (!record(sale) || !amount(sale.funded) || !amount(sale.max) || sale.max==='0'
    || !amount(sale.min) || sale.min==='0' || BigInt(sale.min)>BigInt(sale.max)
    || !amount(sale.feasible) || !amount(sale.peak) || BigInt(sale.funded)>BigInt(sale.peak)
    || BigInt(sale.feasible)>BigInt(sale.funded) || BigInt(sale.feasible)>BigInt(sale.max)
    || typeof sale.wallets!=='number'||!Number.isSafeInteger(sale.wallets)||sale.wallets<0)) return false;
  if(pool!==undefined && (!record(pool) || pool.schedule!==previewSchedule || !amount(pool.quote)|| pool.quote==='0'
    || !amount(pool.tokens)||pool.tokens==='0'||BigInt(pool.tokens)>BigInt(standard.supply)*10n**9n)) return false;
  if(market!==undefined && (!record(market)|| !amount(market.fdv) || !amount(market.highFdv)
    || !amount(market.openFdv)|| BigInt(market.highFdv)<BigInt(market.fdv)
    || BigInt(market.highFdv)<BigInt(market.openFdv))) return false;
  return true;
}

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
      <b>{sale?'Review presale':'Review fees'} <span aria-hidden="true">→</span></b>
    </a>
  </aside>;
}
