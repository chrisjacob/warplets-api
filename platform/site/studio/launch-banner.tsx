import {Icon} from './icon';
import {isCurrent,pathFor,phaseDeadline,remaining,useReleaseTime,type Release} from './release-data';
import art from './assets/warplet-exponential.webp';
import './event-band.css';

export default function LaunchBanner({release:r}:{release:Release}) {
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
