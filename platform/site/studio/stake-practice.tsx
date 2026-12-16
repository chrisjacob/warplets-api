import {Icon} from './icon';
import {useRef,useState,type ReactNode} from 'react';
import {StakeSession,founderSeed,tokenAmount,type PracticePosition} from '../../studio/rewards/practice/session.mjs';
import { Facts, quantity } from './facts';
import {doc} from './guide';
import './stake-practice.css';

const tokens=(value:bigint)=>quantity(String(value));

function Balance({label,units,children}:{label:string;units:bigint;children:ReactNode}) {
  return <div className="practice-row">
    <div><span>{label}</span><strong>{tokens(units)}</strong></div>
    <div className="practice-controls">{children}</div>
  </div>;
}

export function StakePractice() {
  const session=useRef<StakeSession|null>(null);
  if (session.current===null) session.current=new StakeSession();
  const [position,show]=useState<PracticePosition>(()=>session.current!.view());
  const [notice,say]=useState('');
  const [entry,setEntry]=useState('');
  // A settled claim offers a second, explicit action for that credit alone.
  // Any other action dismisses it. The credit remains in the sample wallet.
  const [credit,offer]=useState<{units:bigint;label:string}|null>(null);
  const amount=tokenAmount(entry);
  const {day,remainingDays,allocation,unlocked,availableVested,liquid,staked,rewardsDue}=position;
  const complete=remainingDays===0;
  const exceeds=!!amount&&amount>staked&&(amount>liquid||complete);
  const seeded=position.founderStake>0n;
  const half=staked/2n;
  const percent=Number(unlocked*10000n/allocation)/100;

  function restart(seed:boolean) {
    session.current=new StakeSession(seed);
    show(session.current.view());
    setEntry('');
    offer(null);
    say('');
  }
  function act(change:(run:StakeSession)=>PracticePosition,message:string,next:typeof credit=null) {
    const run=session.current!;
    try {
      show(change(run));
      setEntry('');
      offer(next);
      say(message);
    } catch {
      show(run.view());
      offer(null);
      say('Check the available balance and try again.');
    }
  }
  function claim(source:'vested'|'rewards'){
    const units=source==='vested'?availableVested:rewardsDue;
    const label=source==='vested'?'Stake vested tokens':'Restake rewards';
    act(run=>source==='vested'?run.claimVested():run.claimRewards(),
      tokens(units)+' $10X added to the liquid balance.'+(complete?'':' Staking takes a separate step.'),
      complete?null:{units,label});
  }
  function advance(days:number) {
    act(run=>run.advance(days),days===remainingDays?'Reward period complete. You can still withdraw and claim.':
      'Day '+(day+days)+'. Balances now include the time you advanced.');
  }
  function withdraw(amount:bigint) {
    act(run=>run.withdraw(amount),tokens(amount)+' $10X returned to the liquid balance. Earned rewards stay available.');
  }

  return <section className="split block" id="stake-practice" aria-labelledby="practice-heading">
    <div>
      <p className="kicker">Staking calculator · $10X</p>
      <h2 id="practice-heading">Try staking<span>.</span></h2>
      <p className="lead">A presale allocation of {tokens(allocation)} $10X unlocks over 30 days. Nothing is available at launch.</p>
      <label className="ack"><input type="checkbox" disabled={day>0} checked={seeded}
        onChange={event=>restart(event.target.checked)}/>
        Include a separate {tokens(founderSeed)} $10X founder stake</label>
      <div className="practice-clock">
        <strong>Day {day}</strong><span>{percent}% vested</span>
      </div>
      <progress aria-label="Presale allocation vested" value={percent} max={100}/>
      <div className="practice-controls">
        <button className="action" disabled={complete} onClick={()=>advance(1)}>Advance 1 day</button>
        <button className="practice-button" disabled={remainingDays<10} onClick={()=>advance(10)}>Advance 10 days</button>
        <button className="text" disabled={complete} onClick={()=>advance(remainingDays)}>Jump to end</button>
      </div>
      <p className="small">{complete?'Reward period complete.':remainingDays+' days left in the 10-calendar-month pool.'} Reset to change the founder stake. With at most two stakers, rewards can look unusually large. These figures say nothing about future returns.</p>
      <p className="small">The optional founder stake uses separately acquired tokens. There’s no founder allocation.
        When nobody is staked, that interval’s rewards go to the 10X Treasury. The Treasury can hold, burn or sell them after a separate decision.</p>
      <a className="link" href={doc('/stake/compounding/')}>How manual restaking works <Icon name="external"/></a>
    </div>
    <div className="box practice-wallet">
      <div className="practice-top">
        <p className="kicker">Projected balance · $10X</p>
        <button className="text" onClick={()=>restart(true)}>Reset example</button>
      </div>
      <Balance label="Vested and unclaimed" units={availableVested}>
        <button className="practice-button" disabled={!availableVested}
          onClick={()=>claim('vested')}>Claim vested</button>
      </Balance>
      <Balance label="In wallet" units={liquid}>
        <button className="practice-button" disabled={!liquid||complete}
          onClick={()=>act(run=>run.stake(liquid),'Advance time to see rewards on this stake.')}>Stake all</button>
      </Balance>
      <Balance label="Staked" units={staked}>
        <button className="text" disabled={!half} onClick={()=>withdraw(half)}>Withdraw half</button>
        <button className="practice-button" disabled={!staked} onClick={()=>withdraw(staked)}>Withdraw all</button>
      </Balance>
      <Balance label="Stake rewards due" units={rewardsDue}>
        <button className="practice-button" disabled={!rewardsDue}
          onClick={()=>claim('rewards')}>Claim rewards</button>
      </Balance>
      {credit&&credit.units<=liquid&&!complete&&<div className="practice-row">
        <div><span>Last claim · included in wallet</span><strong>{tokens(credit.units)} $10X</strong></div>
        <div className="practice-controls">
          <button className="practice-button" onClick={()=>act(run=>run.stake(credit.units),
            tokens(credit.units)+' $10X staked. Other liquid tokens are unchanged.')}>{credit.label}</button>
          <button className="text" onClick={()=>{offer(null);say('Tokens kept liquid.');}}>Keep liquid</button>
        </div>
      </div>}
      <details>
        <summary>Choose an exact amount</summary>
        <label htmlFor="stake-amount">Amount in $10X</label>
        <input id="stake-amount" inputMode="decimal" value={entry} maxLength={20}
          aria-invalid={entry!==''&&(!amount||exceeds)} aria-describedby="stake-hint"
          onChange={event=>setEntry(event.target.value)}/>
        <p className="small" id="stake-hint" role="status">{exceeds?
          'That exceeds the available balance.':!amount?'Enter a positive amount with up to nine decimal places.':
          complete?'Rewards ended. You can still withdraw.':amount>liquid?'Available to withdraw only.':
          amount>staked?'Available to stake only.':'Choose whether to stake or withdraw.'}</p>
        <div className="practice-controls">
          <button className="practice-button" disabled={!amount||amount>liquid||complete}
            onClick={()=>amount&&act(run=>run.stake(amount),tokens(amount)+' $10X added to the stake.')}>Stake amount</button>
          <button className="practice-button" disabled={!amount||amount>staked}
            onClick={()=>amount&&withdraw(amount)}>Withdraw amount</button>
        </div>
      </details>
      <p className="practice-status" role="status">{notice||'Advance time, then claim vested tokens to start staking.'}</p>
      <details>
        <summary>Pool and claim history</summary>
        <Facts items={[
          ['Presale claimed',tokens(position.claimedVested)],['Rewards claimed',tokens(position.rewardsClaimed)],
          ['Total staked',tokens(position.totalStake)],['Founder stake',tokens(position.founderStake)],
          ['Founder rewards due',tokens(position.founderRewards)],['Empty pool · 10X Treasury',tokens(position.toTreasury)],
        ]}/>
        {position.founderSeedDisclosed&&<p>The founder uses separately acquired tokens and earns on the same terms.</p>}
        {position.treasuryDecision==='pending'&&<p>Treasury decision pending. A later staker cannot claim these units.
          Nothing is sold or burned automatically.</p>}
      </details>
      <p className="small">The calculator cannot move or burn tokens. It excludes fees and automatic compounding.</p>
    </div>
  </section>;
}
