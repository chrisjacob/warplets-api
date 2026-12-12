import { useEffect, useMemo, useState } from 'react';
import { settle } from '../../studio/presale.mjs';
import { entryFdv, launchRate, previewBuy, type LaunchSchedule } from '../../studio/launch/quote.mjs';
import { rehearseBuy } from '../../studio/launch/rehearse.mjs';

const fixed = (n:number,d=2) => n.toLocaleString('en-US',{maximumFractionDigits:d});
const units = (n:bigint,d=4) => {
  const fraction=(n%1_000_000_000n).toString().padStart(9,'0').slice(0,d).replace(/0+$/,'');
  return (n/1_000_000_000n).toLocaleString('en-US')+(fraction?'.'+fraction:'');
};
function inputSol(s:string) {
  if(!/^\d{1,6}(\.\d{0,9})?$/.test(s)) return 0n;
  const [a,b='']=s.split('.');
  return BigInt(a+b.padEnd(9,'0'));
}
export function Facts({items}:{items:[string,string][]}) {
  return <dl>{items.map(([title,value])=><div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

const scenarios=[
  {label:'Mixed commitments',description:'10 wallets commit 100 SOL each and 90 commit 1 SOL each.',large:10,small:90},
  {label:'Minimum raise',description:'40 wallets commit 1 SOL each.',large:0,small:40},
  {label:'Oversubscribed',description:'100 wallets commit 100 SOL each.',large:100,small:0},
  {label:'Too few wallets',description:'39 wallets commit 100 SOL each.',large:39,small:0},
];
export function Demand() {
  const [scenario,select]=useState(0);
  const row=scenarios[scenario];
  const result=useMemo(()=>settle(Array.from({length:row.large+row.small},(_,i)=>({
    wallet:'sample'+i,eligible:true,committed:i<row.large?100_000_000_000n:1_000_000_000n,
  })),{usdMicrosPerSol:100_000_000n,observedAt:0}),[row]);
  const share=result.allocations[0];
  const demand=Number(result.funded)/400e9;
  const sol=(n:bigint)=>units(n,9)+' SOL';
  return <section id="presale" className="split block">
    <div><p className="kicker">Presale simulator</p><h2>One clearing price.</h2>
      <p>Try a funding scenario. Each wallet can receive at most 10 million tokens. Large commitments can leave some of the raise unfilled even when demand exceeds the maximum.</p>
      <label htmlFor="scenario">Example at US$100 per SOL</label>
      <select id="scenario" value={scenario} onChange={e=>select(Number(e.target.value))}>
        {scenarios.map((s,i)=><option key={s.label} value={i}>{s.label}</option>)}
      </select>
      <p className="small">{row.description} No withdrawals in this example. These figures do not represent live demand.</p></div>
    <div className="box" aria-live="polite">
      <p className="kicker">Simulation · {result.success?'Conditions met':'Refund all commitments'}</p>
      <h3>{sol(result.accepted)} accepted</h3>
      <Facts items={[
        ['Current / peak',units(result.funded)+' / '+sol(result.funded)],
        ['Qualifying wallets',String(result.qualifying)],
        ['Demand vs 400 SOL',fixed(demand,4)+'× · '+fixed(Math.max(0,demand-1)*100)+'% excess'],
        ['Total refundable',sol(result.refund)],
        ['Opening FDV',result.success?sol(result.fdvNumerator/result.fdvDenominator):'No launch'],
        ['Marked pool value',result.success?sol(result.markedPool):'No pool'],
        ['First wallet commits',sol(share.committed)],
        ['First wallet receives',units(share.tokens,9)+' $10X'],
        ['First wallet refund',sol(share.refund)],
      ]}/>
      <p className="small">FDV is the opening token price times the full supply. Marked value includes both sides of the pool. Only accepted SOL is the quote reserve.</p>
    </div>
  </section>;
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
  'stale-quote':'Stopped. The quote expired. Review a new quote.',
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

export function Trading() {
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
  const amount=inputSol(spend);
  const rate=launchRate(second,schedule);
  const noNet=amount>0n&&(rate.feeDenominator-rate.feeNumerator)*amount<rate.feeDenominator;
  const quote=useMemo(()=>{
    if(!amount||noNet)return null;
    return previewBuy({spendLamports:amount,quoteReserveLamports:120_000_000_000n,
      elapsedSeconds:second,slippageBps:slippage,schedule});
  },[second,amount,noNet,slippage,schedule]);
  const result=quote?rehearseBuy(quote,scenario,ack):null;
  const ceiling=second===90?1n:90n;
  const blocked=quote&&quote.feeLamports*100n>ceiling*quote.spendLamports;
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
        <option value="congestion">Network delay · 16s</option>
        <option value="unknown">Lost response after send</option>
      </select>
    </div>
    <div className="box fee-box" aria-live={playing?'off':'polite'}><p className="kicker">Illustration · 120 SOL + 400M tokens</p>
      {quote?<><h3>{fixed(quote.effectiveFeePercent,6)}% fee</h3>
        {blocked&&<p className="rounding" role="alert">{quote.feeNumerator*100n>ceiling*quote.feeDenominator?
          'Blocked. The scheduled rate is above the '+String(ceiling)+'% limit.':
          'Blocked. Whole-lamport rounding takes this fee above the '+String(ceiling)+'% limit.'}</p>}
        {result&&!blocked&&<p className="simulation-outcome">{outcomes[result.status]??'Simulation unavailable. No transaction.'}</p>}
        <Facts items={[
          ['Scheduled rate',fixed(quote.feePercent,7)+'%'],
          ['Next drop',quote.nextStepSeconds===null?'Finished':quote.nextStepSeconds+'s'],
          ['Protection left',quote.remainingSeconds+'s'],['Trading fee',units(quote.feeLamports,9)+' SOL'],
          ['Net spend',units(quote.netLamports,9)+' SOL'],['Market FDV',units(quote.marketFdvLamports,9)+' SOL'],
          ['Original entry FDV with fee',units(quote.entryFdvLamports,9)+' SOL'],
          ['Original expected $10X',units(quote.expectedUnits,9)],['Minimum $10X',units(quote.minimumUnits,9)],
          ['Original price impact',fixed(quote.impactPercent,6)+'%'],
          ['Scenario delay',(result!.delayMs/1000)+'s'],
          ['Example quote age',result?.expiryMs?(result.delayMs/1000)+'s':'Unavailable'],
          ['Example validity',result?.expiryMs?result.expiryMs/1000+'s':'No valid quote'],['Transaction','Disabled'],
        ]}/>
        {result?.expectedUnits!=null&&result.expectedUnits!==quote.expectedUnits&&<>
          <p className="kicker">After the other purchase</p>
          <Facts items={[['Rechecked $10X',units(result.expectedUnits,9)],
            ['Rechecked entry FDV with fee',units(entryFdv(amount,result.expectedUnits),9)+' SOL']]}/>
        </>}
        <p className="small">Each example starts at the beginning of the displayed second with fixed reserves. The headline includes lamport rounding and rounds up to six decimal places. Entry FDV uses total spend divided by tokens received, multiplied by the original supply. Network costs are excluded. No live quote or trade.</p></>:<>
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
