import {Icon} from './icon';
import {useState} from 'react';
import {launchRate, previewBuy} from '../../studio/launch/quote.mjs';
import {parseSol} from '../../studio/launch/disclosure.mjs';
import {doc, standard} from './ecosystem';
import {Facts, quantity} from './facts';
import {isCurrent, phaseDeadline, previewSchedule, remaining, type Release, useReleaseTime} from './release-data';

const stamp=(ms:number)=>new Date(ms).toISOString().slice(0,19).replace('T',' ')+' UTC';
const sol=(v:string|bigint)=>quantity(String(v))+' SOL';
const percent=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:7})+'%';

function demand(value:bigint,max:bigint){
  const basisPoints=value*10000n/max;
  const ratio=(n:bigint,scale:bigint,digits:number)=>{
    const fraction=String(n%scale).padStart(digits,'0').replace(/0+$/,'');
    return String(n/scale)+(fraction?'.'+fraction:'');
  };
  const excess=basisPoints>10000n?basisPoints-10000n:0n;
  return ratio(basisPoints,10000n,4)+'× · '+ratio(excess,100n,2)+'% over';
}

function Presale({r,now}:{r:Release;now:number}) {
  const {sale,opensAt,closesAt}=r;
  const closed=!!closesAt&&now>=closesAt;
  const open=opensAt && closesAt && opensAt<=now && !closed && isCurrent(r,now);
  return <section id="event" className="event-stage split presale-review">
    <div>
      <p className="kicker">Presale · ${r.ticker}</p>
      <h2>{closed?'Awaiting settlement':open?<><span role="timer">{remaining(closesAt,now)}</span><br/>until close</>:'Timing unconfirmed'}</h2>
    </div>
    {open&&sale?<Funding release={r} sale={sale}/>:
      <div className="box" role="status"><p className="kicker">Funding</p><h3>{closed?'Book closed':'Snapshot unavailable'}</h3>
        <p>{closed?'Final allocations and refunds need confirmation. No funds can move here.':'Current funding and allocation estimates require a fresh, compatible snapshot.'}</p></div>}
    <div>
      <Facts items={[
        ['Opening',opensAt?stamp(opensAt):'Unconfirmed'],
        ['Closing',closesAt?stamp(closesAt):'Unconfirmed'],
        ['Public launch','After verified pool activation'],
      ]}/>
      <p>Commit US${standard.commitmentUsd.map(n=>n.toLocaleString('en-US')).join('–')} in SOL at the opening rate. Withdraw until close. At least {standard.minWallets} eligible wallets must fund US${standard.raiseUsd[0].toLocaleString('en-US')} in accepted commitments.</p>
      <p>One final price. Proportional allocations are capped at {standard.capPercent}% of supply per wallet. Excess SOL is refundable. A failed presale calls for a full refund.</p>
      <p className="event-warning">Deposits and withdrawals are disabled. Settlement and independent recovery still need verification.</p>
      <div className="actions"><a className="link" href="/eligibility">Check eligibility <Icon name="arrow"/></a>
        <a className="link" href={doc('/memes/commitments/')}>Commitments and refunds <Icon name="external"/></a></div>
    </div>
  </section>;
}

function Funding({release,sale}:{release:Release;sale:NonNullable<Release['sale']>}) {
  const max=BigInt(sale.max),funded=BigInt(sale.funded),peak=BigInt(sale.peak);
  const feasible=BigInt(sale.feasible);
  const accepted=sale.wallets>=standard.minWallets && feasible>=BigInt(sale.min)?feasible:0n;
  // Preserve the exact half-lamport in the indicative opening FDV (5/2 × raise).
  const fdv=quantity(String(accepted*5n/2n));
  const openingFdv=accepted%2n?(fdv.includes('.')?fdv.padEnd(fdv.indexOf('.')+10,'0'):fdv+'.000000000')+'5':fdv;
  return <div className="box event-book">
    <p className="kicker">Funded commitments</p>
    <h3>{sol(funded)}</h3>
    <progress aria-label="Funded toward maximum raise" max="10000" value={Number((funded>max?max:funded)*10000n/max)}/>
    <p className="small">Against a maximum raise of {sol(max)}</p>
    <Facts items={[
      ['Minimum raise',sol(sale.min)],['Demand now',demand(funded,max)],['Peak funded',sol(peak)],['Peak demand',demand(peak,max)],
      ['Qualifying wallets',sale.wallets.toLocaleString('en-US')],['Feasible accepted raise',sol(accepted)],
      ['Estimated refunds',sol(funded-accepted)],
      ['Indicative opening FDV',accepted?openingFdv+' SOL':'Unavailable'],
      ['Marked pool value',accepted?sol(accepted*2n):'Unavailable'],
    ]}/>
    <p className="small">Snapshot · {stamp(release.asOf!)}. Only funded SOL counts. Wallet caps can reduce the accepted raise. Estimates can change before settlement.</p>
  </div>;
}

function estimate(pool:NonNullable<Release['pool']>,spend:string,second:number,slippageBps:number) {
  const amount=parseSol(spend);
  if(!amount)return null;
  try {
    return previewBuy({spendLamports:amount, tokenReserveUnits:BigInt(pool.tokens),
      quoteReserveLamports:BigInt(pool.quote), elapsedSeconds:second, schedule:pool.schedule, slippageBps});
  } catch {return null;} // Includes dust with no net output and amount overflows.
}

function FeeReview({r,second,pool}:{r:Release;second:number;pool:NonNullable<Release['pool']>}) {
  const [spend,setSpend]=useState('1');
  const [limit,setLimit]=useState(100);
  const [reviewed,setReviewed]=useState<number|null>(null);
  const consent=reviewed===second;
  const protectedWindow=second<standard.protectionSeconds;
  const quote=estimate(pool,spend,second,limit);
  const normal=estimate(pool,spend,standard.protectionSeconds,limit);
  const cap=protectedWindow?standard.openingFeePercent:standard.normalFeePercent;
  const aboveLimit=quote&&quote.feeLamports*100n>BigInt(cap)*quote.spendLamports;
  return <div className="event-quote split">
    <div>
      <p className="kicker">Review your estimate</p>
      <label htmlFor="review-spend">Maximum spend in SOL</label>
      <input id="review-spend" inputMode="decimal" value={spend} maxLength={16}
        aria-invalid={!quote} aria-describedby={!quote?'spend-help':undefined}
        onChange={e=>{setReviewed(null);setSpend(e.target.value);}}/>
      {!quote&&<p role="alert" id="spend-help">Enter a positive amount with up to six whole digits and nine decimal places. It must cover fees and buy at least one token unit.</p>}
      <label htmlFor="review-slippage">Maximum slippage</label>
      <select id="review-slippage" value={limit} onChange={e=>{setReviewed(null);setLimit(Number(e.target.value));}}>
        <option value={50}>0.5%</option><option value={100}>1%</option><option value={200}>2%</option>
      </select>
      {protectedWindow&&normal&&<p className="event-default"><strong>Default · Wait for {standard.normalFeePercent}%</strong>
        At the same reserves, the normal trading fee would cost {sol(normal.feeLamports)}. No order is scheduled.</p>}
    </div>
    <div className="event-details">
      <p className="kicker">Current estimate · ${r.ticker}</p>
      {quote?<Facts items={[
        ['Trading fee',sol(quote.feeLamports)+' · '+percent(quote.effectiveFeePercent)],
        ['Net spend',sol(quote.netLamports)],['Market FDV',sol(quote.marketFdvLamports)],
        ['Fee-inclusive entry FDV',sol(quote.entryFdvLamports)],['Price impact before fees',percent(quote.impactPercent)],
        ['Expected $'+r.ticker,quantity(String(quote.expectedUnits))],['Minimum $'+r.ticker,quantity(String(quote.minimumUnits))],
        ['Fee ceiling',cap+'%'],
      ]}/>:<p>No usable estimate.</p>}
      <p className="small">Pool snapshot · {stamp(r.asOf!)}. Estimates use fixed reserves. The fee rounds up to whole lamports. Network costs are extra. Prices can move while signing and a failed transaction can still cost fees.</p>
    </div>
    <div>
      {protectedWindow&&quote&&!aboveLimit&&<label className="ack">
        <input type="checkbox" checked={consent} onChange={e=>setReviewed(e.target.checked?second:null)}/>
        I understand up to {cap}% of my spend could go to fees. Show the high-fee review.
      </label>}
      {aboveLimit&&<p className="event-warning" role="alert">Whole-lamport rounding exceeds the {cap}% fee limit. Review blocked.</p>}
      <button className="action" disabled>{protectedWindow&&consent?'High-fee trade unavailable':'Trading unavailable'}</button>
      {protectedWindow&&consent&&quote&&!aboveLimit&&<p className="event-warning">High-fee review only. Maximum {sol(quote.spendLamports)} before network costs, at most {cap}% in trading fees. Minimum {quantity(String(quote.minimumUnits))} ${r.ticker}. No permission granted.</p>}
    </div>
  </div>;
}

function Protection({r,now}:{r:Release;now:number}) {
  const {activatedAt,pool}=r;
  const deadline=phaseDeadline(r);
  const second=activatedAt&&activatedAt<=now?Math.floor((now-activatedAt)/1000):null;
  const current=pool&&second!==null&&isCurrent(r,now)?launchRate(second,pool.schedule):null;
  const early=!!current?.remainingSeconds;
  return <section id="event" className={'event-stage protection-review'+(early?' high-fee':'')}>
    <div className="split">
      <div>
        <p className="kicker">Public launch · ${r.ticker}</p>
        <h2>{current?<><span>{percent(current.feePercent)}</span> trading fee</>:'Fee unavailable'}</h2>
        {current&&deadline?<p className="lead">{early?<><strong role="timer">{remaining(deadline,now)}</strong> until the normal {standard.normalFeePercent}% fee</>:'Protection ended · Normal fee period'}</p>:
          <p role="status">Current pool, timing or fee data is missing or stale. Estimates are unavailable.</p>}
      </div>
      <div>
        <p className="event-warning">Fees can take up to {standard.openingFeePercent}% of a purchase during the first {standard.protectionSeconds} seconds. Waiting avoids launch fees. The price can still fall to zero.</p>
        <p className="small">The fee starts at {percent(launchRate(0,previewSchedule).feePercent)} ({standard.openingFeePercent}% rounded) and drops every second to {standard.normalFeePercent}% at {standard.protectionSeconds} seconds. Any 10X fee share is unverified. No live pool is verified.</p>
        <a className="link" href={doc('/memes/protection/')}>How launch protection works <Icon name="external"/></a>
      </div>
    </div>
    {current&&pool&&second!==null&&<FeeReview key={r.id+':'+r.asOf} r={r} second={second} pool={pool}/>}
  </section>;
}

export function ReleaseEvent({release:r}:{release:Release}) {
  const now=useReleaseTime(r);
  if(r.deviations)return <section id="event" className="event-stage"><h2>Review required</h2>
    <p>These terms differ from the 10X Standard. Estimates and transactions are unavailable.</p></section>;
  return r.phase==='presale'?<Presale r={r} now={now}/>:<Protection r={r} now={now}/>;
}
