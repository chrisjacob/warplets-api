import { useEffect, useMemo, useState } from 'react';
import { illustrateSale, parseSol, scenarios, type Outcome } from '../../studio/launch/disclosure.mjs';
import { entryFdv, launchRate, previewBuy, type LaunchSchedule } from '../../studio/launch/quote.mjs';
import { rehearseBuy } from '../../studio/launch/rehearse.mjs';

const fixed = (n:number,d=2) => n.toLocaleString('en-US',{maximumFractionDigits:d});
const units = (n:bigint,d=4) => {
  const fraction=(n%1_000_000_000n).toString().padStart(9,'0').slice(0,d).replace(/0+$/,'');
  return (n/1_000_000_000n).toLocaleString('en-US')+(fraction?'.'+fraction:'');
};
export function Facts({items}:{items:[string,string][]}) {
  return <dl>{items.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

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
function SaleResults({cut,added}:{cut:ValidSale;added:boolean}) {
  const pending=cut.status==='awaiting-pool', launched=cut.status==='launched';
  const title=pending?'Awaiting pool proof':launched?'Pool activated':cut.passed?'Pool failed · funds recovered':'Raise failed';
  const b=cut.balance, allocated=cut.accepted>0n;
  return <>
    <p className="kicker">Simulation · {title}</p>
    <h3>{sol(cut.accepted)} accepted</h3>
    <div className="funding" aria-hidden="true">
      <i style={{flex:String(cut.accepted)}}/><i style={{flex:String(cut.refund)}}/>{cut.withdraw>0n&&<i style={{flex:String(cut.withdraw)}}/>}
    </div>
    <div className="legend"><span>Accepted</span><span>Refunds</span>{cut.withdraw>0n&&<span>Withdrawn</span>}</div>
    <Facts items={[
      ['At close / peak',units(cut.current,9)+' / '+sol(cut.peak)],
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
      ['Allocation',units(b.tokens,9)+' $10X'],
      ['Vested and unclaimed',units(b.claimable,9)+' $10X'],
    ]}/>
    {allocated&&<details>
      <summary>Price, liquidity and concentration</summary>
      <Facts items={[
        ['Price per 1M $10X',price(cut.accepted,400n)],
        ['Opening FDV',price(cut.fdvNumerator,cut.fdvDenominator)],
        [pending?'Planned pool':'Example pool',sol(cut.accepted)+' + '+units(cut.lpTokens,9)+' $10X'],
        ['Marked pool value',sol(cut.markedPool)],
        ['Largest allocation','≤ '+pct(cut.largestBps)],
        ['Ten largest combined','≤ '+pct(cut.topTenBps)],
      ]}/>
      <p>FDV values the full supply at the opening price. Pool value counts both sides. Wallet shares use the original billion tokens, rounded up to 0.01%. One person may control several wallets.</p>
      <p>The plan locks all accepted SOL and 400M tokens in permanent initial liquidity. No founder allocation. Target fees split 20% to the protocol, 40% to liquidity and 40% to LPs. Other LPs reduce 10X’s share. No lock or fee terms are live.</p>
    </details>}
  </>;
}
export function LaunchExamples() {
  const [scenario,select]=useState(0);
  const [added,add]=useState(false);
  const [commit,setCommit]=useState('2');
  const [withdraw,setWithdraw]=useState('0');
  const [outcome,setOutcome]=useState<Outcome>('pending');
  const [days,setDays]=useState(0);
  const cut=useMemo(()=>illustrateSale({scenario,extra:added?{commit,withdraw}:undefined,outcome,days}),
    [scenario,added,commit,withdraw,outcome,days]);
  const linked=cut.ok&&cut.status==='launched'?cut.accepted:null;
  return <>
    <section id="presale" className="split block">
      <div><p className="kicker">Presale simulator</p><h2>One clearing price.</h2>
        <p>Each wallet can receive up to 10 million tokens. That cap can leave part of a raise unfilled even when demand exceeds the maximum.</p>
        <label htmlFor="scenario">Example at US$100 per SOL</label>
        <select id="scenario" value={scenario} onChange={e=>select(Number(e.target.value))}>
          {scenarios.map((s,i)=><option key={s.label} value={i}>{s.label}</option>)}
        </select>
        <p className="small">{scenarios[scenario].description} All examples use fictional wallets. No live demand.</p>
        <button type="button" className="text" aria-expanded={added} aria-controls="example-wallet" onClick={()=>add(!added)}>
          {added?'Remove test wallet':'+ Add a test wallet'}
        </button>
        <div id="example-wallet" hidden={!added}>
          <label htmlFor="commit">Commitment in SOL</label>
          <input id="commit" inputMode="decimal" aria-invalid={!cut.ok&&cut.field==='commit'} value={commit} onChange={e=>setCommit(e.target.value)}/>
          <label htmlFor="withdraw">Withdraw before close in SOL</label>
          <input id="withdraw" inputMode="decimal" aria-invalid={!cut.ok&&cut.field==='withdraw'} value={withdraw} onChange={e=>setWithdraw(e.target.value)}/>
          {!cut.ok&&<p className="small" role="alert">{cut.message}</p>}
        </div>
        {cut.ok&&cut.passed&&<>
          <label htmlFor="pool-state">After the presale</label>
          <select id="pool-state" value={outcome} onChange={e=>setOutcome(e.target.value as Outcome)}>
            <option value="pending">Awaiting pool proof</option><option value="launched">Pool opens</option>
            <option value="recovered">No pool · full recovery</option>
          </select>
          {linked&&<><label htmlFor="vest-days">Days since trading opened · {days}</label>
            <input type="range" id="vest-days" min="0" max="30" value={days} onChange={e=>setDays(Number(e.target.value))}/>
            <p className="small">The allocation vests continuously over 30 days. No upfront unlock. This wallet has made no claims.</p>
            <a className="link" href="#trading">Try this pool at launch ↓</a></>}
        </>}
      </div>
      <div className="box" aria-live="polite">
        {cut.ok?<SaleResults cut={cut} added={added}/>:<p>Check the test wallet amounts to see the result.</p>}
      </div>
    </section>
    <Trading key={linked?.toString()??'standalone'} reserve={linked}/>
  </>;
}

const options:Record<LaunchSchedule,string>={
  target:'Target · linear, 1s steps',
  sdk:'SDK · ends at 1.000008%',
  'nine-second':'Exact endpoints · 9s steps',
  'exact-finish':'Exact 1% end · lower start',
};
const outcomes:Record<string,string>={
  'within-limits':'The example stays within the original limits.',
  'no-wallet-consent':'Stopped. The simulated wallet declined.',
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
    <p>Example rates at second {second}, before lamport rounding. No launch fee schedule has been chosen.</p>
    <Facts items={(Object.keys(options) as LaunchSchedule[]).map(schedule=>{
      const q=launchRate(second,schedule);
      return [options[schedule].split(' · ')[0],fixed(q.feePercent,7)+'%'];
    })}/>
    <p>With exact endpoints, ten 8.9 percentage-point drops leave the fee at 9.9% in second 89. One-second steps starting at 89.999992% can reach exactly 1%.</p>
  </details>;
}

function Trading({reserve}:{reserve:bigint|null}) {
  const quoteReserveLamports=reserve??120_000_000_000n;
  const [spend,setSpend]=useState('1');
  const [second,setSecond]=useState(90);
  const [ack,confirm]=useState(false);
  const [slippage,setSlippage]=useState(100);
  const [schedule,setSchedule]=useState<LaunchSchedule>('target');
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
  return <section id="trading" className="split block">
    <div><p className="kicker">Public launch simulator</p><h2>The first 90 seconds.</h2>
      <p>Explore the proposed fee drop from 90% to 1%. The default shows normal trading after launch protection. Earlier purchases can cost substantially more.</p>
      <label htmlFor="spend">Example spend in SOL</label>
      <input id="spend" aria-invalid={!quote} aria-describedby={!quote?'quote-error':undefined} inputMode="decimal" value={spend} onChange={e=>setSpend(e.target.value)} maxLength={16}/>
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
      }}/>I understand the rate can reach 90%, with fees rounded up to whole lamports. Show the high-fee simulation.</label>
      <label htmlFor="elapsed">Seconds after activation · {second}s</label>
      <input type="range" id="elapsed" min={0} max={90} step={1} disabled={!ack} value={second} onChange={e=>{play(false);setSecond(Number(e.target.value));}}/>
      <div className="slider-summary" aria-hidden="true">
        <strong>{quote?fixed(quote.effectiveFeePercent,6)+'%':noNet?'100%':'—'} trading fee</strong>
        <span>{rate.nextStepSeconds===null?'Schedule complete':'Next drop in '+rate.nextStepSeconds+'s'}</span>
      </div>
      <button className="text" type="button" disabled={!ack} onClick={()=>play(!playing)}>
        {playing?'Stop simulation':'Play 90-second simulation'}
      </button>
      <Comparison second={second}/>
      <label htmlFor="latency">Simulated transaction conditions</label>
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
    </div>
    <div className="box fee-box" aria-live={playing?'off':'polite'}><p className="kicker">{reserve?'Presale example':'Separate example'} · {sol(quoteReserveLamports)} + 400M tokens</p>
      {quote?<><h3>{fixed(quote.effectiveFeePercent,6)}% fee</h3>
        {blocked&&<p className="rounding" role="alert">{quote.feeNumerator*100n>ceiling*quote.feeDenominator?
          'Blocked. The scheduled rate is above the '+String(ceiling)+'% limit.':
          'Blocked. Whole-lamport rounding takes this fee above the '+String(ceiling)+'% limit.'}</p>}
        {rounded&&!blocked&&<p className="rounding">Whole-lamport rounding raises the effective fee from {fixed(quote.feePercent,7)}% to {fixed(quote.effectiveFeePercent,6)}% on this amount.</p>}
        {result&&!blocked&&<p className="simulation-outcome">{outcomes[result.status]??'Simulation unavailable. No transaction.'}</p>}
        <Facts items={[
          ['Scheduled rate',fixed(quote.feePercent,7)+'%'],['Local fee ceiling',String(ceiling)+'%'],
          ['Next drop',quote.nextStepSeconds===null?'Finished':quote.nextStepSeconds+'s'],
          ['Protection left',quote.remainingSeconds+'s'],['Trading fee',units(quote.feeLamports,9)+' SOL'],
          ['Net spend',units(quote.netLamports,9)+' SOL'],['Market FDV',units(quote.marketFdvLamports,9)+' SOL'],
          ['Original entry FDV with fee',units(quote.entryFdvLamports,9)+' SOL'],
          ['Original expected $10X',units(quote.expectedUnits,9)],['Minimum $10X',units(quote.minimumUnits,9)],
          ['Price impact excluding fees',fixed(quote.impactPercent,6)+'%'],
          ['Scenario delay',(result!.delayMs/1000)+'s'],
          ['Example quote age',result?.expiryMs?(result.delayMs/1000)+'s':'Unavailable'],
          ['Example validity',result?.expiryMs?result.expiryMs/1000+'s':'No valid quote'],['Transaction','Disabled'],
        ]}/>
        {result?.expectedUnits!=null&&result.expectedUnits!==quote.expectedUnits&&<>
          <p className="kicker">After the other purchase</p>
          <Facts items={[['Rechecked $10X',units(result.expectedUnits,9)],
            ['Rechecked entry FDV with fee',units(entryFdv(amount,result.expectedUnits),9)+' SOL']]}/>
        </>}
        <p className="small">Each example starts at the beginning of the displayed second with fixed reserves. The headline includes lamport rounding and rounds up to six decimal places. Entry FDV uses total spend divided by tokens received, multiplied by the original supply. Price impact compares the net spend with the pool price before the trade. The fee ceiling and timer only govern local review. Network costs are excluded. No live quote or trade.</p></>:<>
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
    </div>
  </section>;
}
