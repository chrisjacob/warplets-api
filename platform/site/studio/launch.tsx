import { useMemo, useState } from 'react';
import { settle } from '../../studio/presale.mjs';
import { previewBuy } from '../../studio/launch/quote.mjs';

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

export function Trading() {
  const [spend,setSpend]=useState('1');
  const [second,setSecond]=useState(90);
  const [ack,confirm]=useState(false);
  const [slippage,setSlippage]=useState(100);
  const quote=useMemo(()=>{
    try {return previewBuy({spendLamports:inputSol(spend),quoteReserveLamports:120_000_000_000n,
      elapsedSeconds:second,slippageBps:slippage});} catch {return null;}
  },[second,spend,slippage]);
  const ceiling=second===90?1n:90n;
  const blocked=quote&&quote.feeLamports*100n>ceiling*quote.spendLamports;
  return <section id="trading" className="split block">
    <div><p className="kicker">Public launch simulator</p><h2>The first 90 seconds.</h2>
      <p>Explore the proposed fee drop from 90% to 1%. The default shows normal trading after launch protection. Earlier purchases can cost substantially more.</p>
      <label htmlFor="spend">Example spend in SOL</label>
      <input id="spend" inputMode="decimal" value={spend} onChange={e=>setSpend(e.target.value)} maxLength={16}/>
      <label htmlFor="slippage">Maximum slippage</label>
      <select id="slippage" value={slippage} onChange={e=>setSlippage(Number(e.target.value))}>
        <option value="50">0.5%</option><option value="100">1%</option><option value="200">2%</option>
      </select>
      <label className="ack"><input type="checkbox" checked={ack} onChange={e=>{confirm(e.target.checked);if(!e.target.checked)setSecond(90);}}/>I understand the rate can reach 90%, with fees rounded up to whole lamports. Show the high-fee simulation.</label>
      <label htmlFor="elapsed">Seconds after activation · {second}s</label>
      <input type="range" id="elapsed" min={0} max={90} step={1} disabled={!ack} value={second} onChange={e=>setSecond(Number(e.target.value))}/>
      <p className="small">Target schedule only. The tested one-second SDK schedule ends at 1.000008%. The fee settings are still under review.</p>
    </div>
    <div className="box" aria-live="polite"><p className="kicker">Illustration · 120 SOL + 400M tokens</p>
      {quote?<><h3>{fixed(quote.effectiveFeePercent,6)}% fee</h3>
        {blocked&&<p className="rounding" role="alert">Blocked. Whole-lamport rounding takes this fee above the {String(ceiling)}% limit.</p>}
        <Facts items={[
          ['Scheduled rate',fixed(quote.feePercent,6)+'%'],
          ['Protection left',quote.remainingSeconds+'s'],['Trading fee',units(quote.feeLamports,9)+' SOL'],
          ['Net spend',units(quote.netLamports,9)+' SOL'],['Market FDV',units(quote.marketFdvLamports)+' SOL'],
          ['Entry FDV with fee',units(quote.entryFdvLamports)+' SOL'],
          ['Expected $10X',units(quote.expectedUnits,9)],['Minimum $10X',units(quote.minimumUnits,9)],
          ['Price impact',fixed(quote.impactPercent,6)+'%'],['Quote freshness','Static example'],['Transaction','Disabled'],
        ]}/>
        <p className="small">The headline includes lamport rounding and rounds up to six decimal places. Entry FDV uses total spend divided by tokens received, multiplied by the original supply. Network costs are excluded. No live quote or trade.</p></>:<p>Enter a positive SOL amount that leaves enough after fees.</p>}
    </div>
  </section>;
}
