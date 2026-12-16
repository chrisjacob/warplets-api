import {Icon} from './icon';
import { useEffect, useMemo, useState } from 'react';
import { Facts } from './facts';
import { previewSchedule } from './release-data';
import { illustrateBoundary, illustrateSale, parseSol, scenarios, type Boundary, type Outcome } from '../../studio/launch/disclosure.mjs';
import { entryFdv, launchRate, previewBuy, type LaunchSchedule } from '../../studio/launch/quote.mjs';
import { rehearseBuy } from '../../studio/launch/rehearse.mjs';

const fixed = (n:number,d=2) => n.toLocaleString('en-US',{maximumFractionDigits:d});
const units = (n:bigint,d=4) => {
  const fraction=(n%1_000_000_000n).toString().padStart(9,'0').slice(0,d).replace(/0+$/,'');
  return (n/1_000_000_000n).toLocaleString('en-US')+(fraction?'.'+fraction:'');
};

const sol=(n:bigint)=>units(n,9)+' SOL';
const pct=(bps:number)=>fixed(bps/100)+'%';
// At a 400M-token sale, 1M tokens cost 1/400 of the accepted SOL.
// The exact price can have fractional lamports. Display up to 13 SOL decimals.
function price(amount:bigint,denominator:bigint) {
  const scaled=amount*10000n/denominator;
  const whole=scaled/10000000000000n;
  const rest=(scaled%10000000000000n).toString().padStart(13,'0').replace(/0+$/,'');
  return whole.toLocaleString('en-US')+(rest?'.'+rest:'')+' SOL';
}
type ValidSale=Extract<ReturnType<typeof illustrateSale>,{ok:true}>;
function SaleResults({cut,added,token}:{cut:ValidSale;added:boolean;token:string}) {
  const pending=cut.status==='awaiting-pool', launched=cut.status==='launched';
  const title=pending?'Awaiting pool proof':launched?'Pool activated':cut.passed?'Pool failed · funds recovered':'Raise failed';
  const b=cut.balance, allocated=cut.accepted>0n;
  return <>
    <p className="kicker">Settlement · {title}</p>
    <h3>{sol(cut.accepted)} accepted</h3>
    <div className="funding" aria-hidden="true">
      <i style={{flex:String(cut.accepted)}}/><i style={{flex:String(cut.refund)}}/>{cut.grossWithdrawn>0n&&<i style={{flex:String(cut.grossWithdrawn)}}/>}
    </div>
    <div className="legend"><span>Accepted</span><span>Refunds</span>{cut.grossWithdrawn>0n&&<span>Withdrawn</span>}</div>
    <Facts items={[
      ['At close / peak',units(cut.current,9)+' / '+sol(cut.peak)],
      ...(cut.grossWithdrawn?[[ 'All withdrawals',sol(cut.grossWithdrawn)] as [string,string]]:[]),
      ['Qualifying wallets',String(cut.qualifying)],
      ['Demand vs 400 SOL',fixed(Number(cut.demandBps)/1e4,4)+'× · '+fixed(Number(cut.excessBps)/100)+'% excess'],
      ['Feasible raise',sol(cut.feasible)],
      [pending?'Refunds on hold':'Refunds available',sol(cut.refund)],
    ]}/>
    <p className="small">{pending?'No refunds or vesting while activation is uncertain.':
      launched?'The pool opens a day after close in this example. Vesting starts when trading opens.':
      cut.passed?'Recovery assumes proof that no pool opened and all accepted SOL came back.':
      cut.qualifying<40?'Fewer than 40 eligible wallets remained funded at close.':'The 10M cap leaves less than 40 SOL available to accept.'}</p>
    <h4>{added?'Added wallet':'First wallet'}</h4>
    <Facts items={[
      ...(added?[[ 'Already withdrawn',sol(cut.withdraw)] as [string,string]]:[]),
      ['At close',sol(cut.committed)],
      [pending?'Pending refund':'Refund available',sol(b.refund)],
      ['Allocation',units(b.tokens,9)+' '+token],
      ['Vested and unclaimed',units(b.claimable,9)+' '+token],
    ]}/>
    {allocated&&<details>
      <summary>Price, liquidity and concentration</summary>
      <Facts items={[
        ['Price per 1M '+token,price(cut.accepted,400n)],
        ['Opening FDV',price(cut.fdvNumerator,cut.fdvDenominator)],
        [pending?'Planned pool':'Example pool',sol(cut.accepted)+' + '+units(cut.lpTokens,9)+' '+token],
        ['Marked pool value',sol(cut.markedPool)],
        ['Largest allocation','≤ '+pct(cut.largestBps)],
        ['Ten largest combined','≤ '+pct(cut.topTenBps)],
      ]}/>
      <p>FDV values the full supply at the opening price. Pool value counts both sides. Wallet shares use the original billion tokens, rounded up to 0.01%. One person may control several wallets.</p>
      <p>The plan locks all accepted SOL and 400M tokens in permanent initial liquidity. No founder allocation. Target fees split 20% to the protocol, 40% to liquidity and 40% to LPs. Other LPs reduce 10X’s share. No lock or fee terms are live.</p>
    </details>}
  </>;
}
function CompareClose({example,changed,choose}:{example:Boundary;changed:boolean;choose:(value:boolean)=>void}) {
  const card=example==='transfer';
  return <div className="compare-close">
    <p className="small">{card?
      'Regular presale · 48 hours. One wallet qualifies only through a Card from an earlier launch. It leaves 1 SOL at close alongside 39 other wallets. Another participant withdrew in full.':
      'Founding example. Alongside 39 large commitments, the last wallet puts in 2 SOL. Compare two withdrawals that differ by one lamport, the smallest unit of SOL.'}</p>
    <fieldset>
      <legend>{card?'Card at close':'Withdraw before close'}</legend>
      <div>{(card?['Keep Card','Transfer Card']:['1 SOL','1 SOL + 1 lamport']).map((label,i)=>
        <label key={label}><input type="radio" name="comparison" checked={changed===Boolean(i)}
          onChange={()=>choose(Boolean(i))}/>{label}</label>)}</div>
    </fieldset>
    <p className="comparison-note" role="status">{card?
      changed?'Only 39 wallets still qualify. All 40 SOL must be returned, including the seller’s 1 SOL.':
        'All 40 qualify. The sale reaches its minimum. The qualifying Card belongs to an earlier collection.':
      changed?'40 wallets still qualify, but the last bid limits each wallet to 0.999999999 SOL. The sale misses its minimum by 40 lamports.':
        'The final wallet leaves 1 SOL. At the 10M token cap, all 40 wallets can contribute exactly 1 SOL each.'}</p>
    <p className="small">The protocol cannot enforce this rule on its own. Deposits are disabled.</p>
  </div>;
}
export function LaunchExamples() {
  const [scenario,select]=useState<number|Boundary>(0);
  const [changed,choose]=useState(false);
  const [added,add]=useState(false);
  const [commit,setCommit]=useState('2');
  const [withdraw,setWithdraw]=useState('0');
  const [outcome,setOutcome]=useState<Outcome>('pending');
  const [days,setDays]=useState(0);
  const cut=useMemo(()=>typeof scenario==='number'?
    illustrateSale({scenario,extra:added?{commit,withdraw}:undefined,outcome,days}):
    illustrateBoundary({example:scenario,changed,outcome,days}),
    [scenario,added,commit,withdraw,outcome,days,changed]);
  const token=scenario==='transfer'?'tokens':'$10X';
  function changeComparison(next:boolean) {
    choose(next);setOutcome('pending');setDays(0);
  }
  const linked=cut.ok&&cut.status==='launched'?cut.accepted:null;
  return <>
    <section id="presale" className="split block">
      <div><p className="kicker">Presale calculator</p><h2>One clearing price.</h2>
        <p>Each wallet can receive up to 10 million tokens. That cap can leave part of a raise unfilled even when demand exceeds the maximum.</p>
        <label htmlFor="scenario">Example at US$100 per SOL</label>
        <select id="scenario" value={scenario} onChange={e=>{
          const key=e.target.value;
          select(key==='withdrawal'||key==='transfer'?key:Number(key));
          changeComparison(false);
        }}>
          <optgroup label="Founding sale">
            {scenarios.map((s,i)=><option key={s.label} value={i}>{s.label}</option>)}
          </optgroup>
          <optgroup label="What can change the result?">
            <option value="withdrawal">One extra lamport</option>
            <option value="transfer">A qualifying Card transfer</option>
          </optgroup>
        </select>
        {typeof scenario==='number'?<>
        <p className="small">{scenarios[scenario].description} These figures exclude live orders.</p>
        <button type="button" className="text" aria-expanded={added} aria-controls="example-wallet" onClick={()=>add(!added)}>
          <Icon name={added?'minus':'plus'}/> {added?'Remove wallet':'Add a wallet'}
        </button>
        <div id="example-wallet" hidden={!added}>
          <label htmlFor="commit">Commitment in SOL</label>
          <input id="commit" inputMode="decimal" maxLength={64} aria-invalid={!cut.ok&&cut.field==='commit'} aria-describedby={!cut.ok&&cut.field==='commit'?'amount-error':undefined} value={commit} onChange={e=>setCommit(e.target.value)}/>
          <label htmlFor="withdraw">Withdraw before close in SOL</label>
          <input id="withdraw" inputMode="decimal" maxLength={64} aria-invalid={!cut.ok&&cut.field==='withdraw'} aria-describedby={!cut.ok&&cut.field==='withdraw'?'amount-error':undefined} value={withdraw} onChange={e=>setWithdraw(e.target.value)}/>
          {!cut.ok&&<p id="amount-error" className="small" role="alert">{cut.message}</p>}
        </div>
        </>:<CompareClose example={scenario} changed={changed} choose={changeComparison}/>}
        {cut.ok&&cut.passed&&<>
          <label htmlFor="pool-state">After the presale</label>
          <select id="pool-state" value={outcome} onChange={e=>setOutcome(e.target.value as Outcome)}>
            <option value="pending">Awaiting pool proof</option><option value="launched">Pool opens</option>
            <option value="recovered">No pool · full recovery</option>
          </select>
          {linked&&<><label htmlFor="vest-days">Days since trading opened · {days}</label>
            <input type="range" id="vest-days" min="0" max="30" value={days} onChange={e=>setDays(Number(e.target.value))}/>
            <p className="small">The allocation vests continuously over 30 days. No upfront unlock. This wallet has made no claims.</p>
            <a className="link" href="#trading">Try this pool at launch <Icon name="down"/></a></>}
        </>}
        {cut.ok&&<a href="#close-result" className="link result-jump">View settlement <Icon name="down"/></a>}
      </div>
      <div id="close-result" tabIndex={-1} className="box" aria-live="polite">
        {cut.ok?<SaleResults cut={cut} token={token} added={typeof scenario!=='number'||added}/>:<p>Check the wallet amounts to see the result.</p>}
        <a href="#scenario" className="link result-jump">Change example <Icon name="up"/></a>
      </div>
    </section>
    <Trading key={token+':'+(linked?.toString()??'standalone')} reserve={linked} token={linked?token:'$10X'}/>
  </>;
}

const options:Record<LaunchSchedule,string>={
  'exact-finish':'Default · 1s steps, exact 1% end',
  target:'Ideal curve · 1s steps',
  sdk:'SDK · ends at 1.000008%',
  'nine-second':'Exact endpoints · 9s steps',
};
const outcomes:Record<string,string>={
  'within-limits':'The example stays within the original limits.',
  'no-wallet-consent':'Stopped. The wallet declined.',
  'fee-ceiling':'Stopped. The fee exceeds the original limit.',
  'stale-quote':'Stopped before sending. The quote expired. Review a new quote.',
  'stale-observation':'Stopped before sending. Current pool and block height evidence is missing.',
  'unconfirmed-after-expiry':'Status unknown after sending. Quote expiry cannot cancel the transaction. Check the original signature before signing again. A second trade could fill too.',
  'expired-blockhash':'Stopped. The blockhash expired before submission.',
  'minimum-output':'Stopped. The new output falls below the original minimum.',
  'unconfirmed':'Status unknown. Check the original transaction before any retry.',
};
function Comparison({second}:{second:number}) {
  return <details className="fee-compare"><summary>Compare fee schedules</summary>
    <p>Example rates at second {second}, before lamport rounding. The default schedule uses one-second steps. Other curves are included for comparison only.</p>
    <Facts items={(Object.keys(options) as LaunchSchedule[]).map(schedule=>{
      const q=launchRate(second,schedule);
      return [options[schedule].split(' · ')[0],fixed(q.feePercent,7)+'%'];
    })}/>
    <p>With exact endpoints, ten 8.9 percentage-point drops leave the fee at 9.9% in second 89. One-second steps starting at 89.999992% can reach exactly 1%.</p>
  </details>;
}

function Trading({reserve,token}:{reserve:bigint|null;token:string}) {
  const quoteReserveLamports=reserve??120_000_000_000n;
  const [spend,setSpend]=useState('1');
  const [second,setSecond]=useState(90);
  const [ack,confirm]=useState(false);
  const [slippage,setSlippage]=useState(100);
  const [schedule,setSchedule]=useState<LaunchSchedule>(previewSchedule);
  const [scenario,setScenario]=useState('short');
  const [playing,play]=useState(false);
  useEffect(()=>{
    if(!playing||!ack)return;
    // Local illustration only. No quote polling. A suspended tab catches up
    // from monotonic elapsed time instead of replaying missed frames.
    const baseline=performance.now();
    let timer:number;
    const tick=()=>{
      const elapsedMs=performance.now()-baseline;
      const elapsedSeconds=Math.min(90,Math.floor(elapsedMs/1000));
      setSecond(elapsedSeconds);
      if(elapsedSeconds===90){play(false);return;}
      timer=window.setTimeout(tick,Math.max(1,Math.ceil(1000-elapsedMs%1000)));
    };
    tick();
    return ()=>window.clearTimeout(timer);
  },[playing,ack]);
  const amount=parseSol(spend)??0n;
  const rate=launchRate(second,schedule);
  const noNet=amount>0n&&(rate.feeDenominator-rate.feeNumerator)*amount<rate.feeDenominator;
  const quote=useMemo(()=>{
    if(!amount||noNet)return null;
    return previewBuy({spendLamports:amount,quoteReserveLamports,
      elapsedSeconds:second,slippageBps:slippage,schedule});
  },[second,amount,noNet,slippage,schedule,quoteReserveLamports]);
  const result=quote?rehearseBuy(quote,scenario,ack):null;
  const ceiling=second===90?1n:90n;
  const blocked=quote&&quote.feeLamports*100n>ceiling*quote.spendLamports;
  // Explain rounding of at least one basis point even below the enforced local limit.
  const rounded=quote&&10000n*(quote.feeLamports*quote.feeDenominator-quote.spendLamports*quote.feeNumerator)
    >=quote.spendLamports*quote.feeDenominator;
  const fee=quote?fixed(quote.effectiveFeePercent,6)+'%':noNet?'100%':'—';
  const unknown=result?.status==='unconfirmed'||result?.status==='unconfirmed-after-expiry';
  const stopped=blocked||noNet||!quote||(!unknown&&result?.status!=='within-limits');
  const state=stopped?'stopped':unknown?'unknown':second<90?'early':'normal';
  const notice=!amount?'Check the spend amount':noNet?'Blocked · No net spend':blocked?'Blocked · Fee above limit':
    unknown?'Unconfirmed · Check before retrying':stopped?'Stopped · Review the quote':
    second<90?'Launch protection active':'Within the example limits';
  function resetFees() {
    play(false);confirm(false);setSecond(90);setSchedule(previewSchedule);
  }
  return <section id="trading" className="split block" data-state={state}>
    <div><p className="kicker">Launch fee calculator</p><h2>The first 90 seconds.</h2>
      <p>The trading fee starts at {fixed(launchRate(0,previewSchedule).feePercent,7)}% (90% rounded) and drops every second to exactly 1%. The default shows normal trading after protection.</p>
      <label htmlFor="spend">Example spend in SOL</label>
      <input id="spend" aria-invalid={!quote} aria-describedby={!quote?'quote-error':undefined} inputMode="decimal" value={spend} onChange={e=>setSpend(e.target.value)} maxLength={64}/>
      <label htmlFor="slippage">Maximum slippage</label>
      <select id="slippage" value={slippage} onChange={e=>setSlippage(Number(e.target.value))}>
        <option value="50">0.5%</option><option value="100">1%</option><option value="200">2%</option>
      </select>
      <label htmlFor="schedule">Illustrative fee schedule</label>
      <select id="schedule" value={schedule} onChange={e=>setSchedule(e.target.value as LaunchSchedule)}>
        {Object.entries(options).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>
      <label className="ack"><input type="checkbox" checked={ack} onChange={e=>{
        confirm(e.target.checked);play(false);if(!e.target.checked)setSecond(90);
      }}/>I understand the rate can reach 90%, with fees rounded up to whole lamports. Show the high-fee period.</label>
      <label htmlFor="elapsed">Seconds after activation · {second}s</label>
      <input type="range" id="elapsed" min={0} max={90} step={1} disabled={!ack} value={second}
        aria-valuetext={second+' seconds. '+(amount?fee+' fee. ':'')+notice} onChange={e=>{play(false);setSecond(Number(e.target.value));}}/>
      <div className="slider-summary" aria-hidden="true">
        <strong>{fee} trading fee</strong>
        <span>{rate.nextStepSeconds===null?'Schedule complete':'Next drop in '+rate.nextStepSeconds+'s'}</span>
        <b>{notice}</b>
        {amount>0n&&<span>Fee · {sol(quote?.feeLamports??amount)}</span>}
        {quote&&!stopped&&!unknown&&<span>Minimum · {units(quote.minimumUnits,9)} {token}</span>}
      </div>
      <button className="text" type="button" disabled={!ack} onClick={()=>play(!playing)}>
        {playing?'Pause fee schedule':'Play fee schedule'}
      </button>
      {(ack||schedule!==previewSchedule)&&<button className="text reset-fees" type="button" onClick={resetFees}>Reset fee controls</button>}
      <Comparison second={second}/>
      <label htmlFor="latency">Transaction conditions</label>
      <select id="latency" value={scenario} onChange={e=>setScenario(e.target.value)}>
        <option value="short">No price change · 0.5s</option>
        <option value="wallet">Slow wallet · 3s</option>
        <option value="competition">Another buy · 6 SOL</option>
        <option value="decline">Wallet declines</option>
        <option value="expired">Expired blockhash</option>
        <option value="congestion">Delay before send · 16s</option>
        <option value="pending">No confirmation at 16s · sent at 0.5s</option>
        <option value="unknown">Lost response after send</option>
      </select>
      <a className="link quote-jump" href="#quote-details">Review quote details <Icon name="down"/></a>
    </div>
    <div id="quote-details" tabIndex={-1} className="box fee-box" aria-live={playing?'off':'polite'}><p className="kicker">{reserve?'Presale example':'Separate example'} · {sol(quoteReserveLamports)} + 400M tokens</p>
      {quote?<><h3>{fee} fee</h3>
        {blocked&&<p className="rounding" role="alert">{quote.feeNumerator*100n>ceiling*quote.feeDenominator?
          'Blocked. The scheduled rate is above the '+String(ceiling)+'% limit.':
          'Blocked. Whole-lamport rounding takes this fee above the '+String(ceiling)+'% limit.'}</p>}
        {rounded&&!blocked&&<p className="rounding">Whole-lamport rounding raises the effective fee from {fixed(quote.feePercent,7)}% to {fixed(quote.effectiveFeePercent,6)}% on this amount.</p>}
        {result&&!blocked&&<p className="simulation-outcome">{outcomes[result.status]??'Estimate unavailable. No transaction.'}</p>}
        <Facts items={[
          ['Scheduled rate',fixed(quote.feePercent,7)+'%'],['Fee ceiling',String(ceiling)+'%'],
          ['Next drop',quote.nextStepSeconds===null?'Finished':quote.nextStepSeconds+'s'],
          ['Protection left',quote.remainingSeconds+'s'],['Trading fee',units(quote.feeLamports,9)+' SOL'],
          ['Net spend',units(quote.netLamports,9)+' SOL'],['Market FDV',units(quote.marketFdvLamports,9)+' SOL'],
          ['Original entry FDV with fee',units(quote.entryFdvLamports,9)+' SOL'],
          ['Original expected '+token,units(quote.expectedUnits,9)],['Minimum '+token,units(quote.minimumUnits,9)],
          ['Price impact excluding fees',fixed(quote.impactPercent,6)+'%'],
          ['Scenario delay',(result!.delayMs/1000)+'s'],
          ['Example quote age',result?.expiryMs?(result.delayMs/1000)+'s':'Unavailable'],
          ['Example validity',result?.expiryMs?result.expiryMs/1000+'s':'No valid quote'],['Transaction','Disabled'],
        ]}/>
        {result?.expectedUnits!=null&&result.expectedUnits!==quote.expectedUnits&&<>
          <p className="kicker">After the other purchase</p>
          <Facts items={[['Rechecked '+token,units(result.expectedUnits,9)],
            ['Rechecked entry FDV with fee',units(entryFdv(amount,result.expectedUnits),9)+' SOL']]}/>
        </>}
        <p className="small">Each example starts at the beginning of the displayed second with fixed reserves. The headline includes lamport rounding and rounds up to six decimal places. Entry FDV uses total spend divided by tokens received, multiplied by the original supply. Price impact compares the net spend with the pool price before the trade. The fee ceiling and timer apply to this calculation only. Estimates exclude network costs. Trading is disabled.</p></>:<>
        <h3>{noNet?'100% fee':fixed(rate.feePercent,7)+'% scheduled'}</h3>
        <p id="quote-error" role="alert" className="rounding">{noNet?
          'Blocked. Rounding takes the entire spend as a fee. No tokens would be received.':
          'Enter a positive SOL amount with up to nine decimal places.'}</p>
        <Facts items={[['Scheduled rate',fixed(rate.feePercent,7)+'%'],
          ['Next drop',rate.nextStepSeconds===null?'Finished':rate.nextStepSeconds+'s'],
          ['Protection left',rate.remainingSeconds+'s'],
          ['Trading fee',noNet?units(amount,9)+' SOL':'Unavailable'],
          ['Net spend',noNet?'0 SOL':'Unavailable'],['Transaction','Disabled']]}/>
      </>}
      <a className="link quote-jump" href="#spend">Edit example spend <Icon name="up"/></a>
    </div>
  </section>;
}
