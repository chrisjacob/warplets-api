import { useState } from 'react';
import { quantity } from './examples';
import { Facts } from './launch';
import './pair-history.css';

type Phase='before'|'paired'|'accrued'|'transferred'|'paid';
type Position={assetId:string;level:number;weight:number;ownerLabel:string;original:string;latest:string;
  attributes:{model:string;backdrop:string;symbol:string}};
type Step={at:number;phase:Phase;cards:Position[];originalPaid:string;latestPaid:string};
export type Pair={id:string;age:number;current:string;assetId:string;paidUsd:string;rerollArtwork:boolean;stages:Step[]};
const names:Record<Phase,string>={before:'Before pairing',paired:'Immediately after pairing',
  accrued:'One day later',transferred:'New owner',paid:'Buyer claims both balances'};

export function PairHistory({pairs}:{pairs:Pair[]}) {
  const [selected,select]=useState(0);
  const [step,move]=useState(1);
  const pair=pairs[selected];
  const {id,age,current,stages}=pair;
  const frame=stages[step];
  const info:Record<Phase,string>={
    before:'Both 1X Cards stopped earning. Their existing balances are still available and the collection is young enough to pair.',
    paired:age===1?
      'The 2X primary earns again. The second Card drew 1X and stays inactive. Pairing added no past rewards.':
      'Two launches have passed, so 2X is already inactive. The second Card drew 4X and earns again. Only its artwork changed.',
    accrued:'Only the active Card earned more. It shared in both token pools for the next 24 hours.',
    transferred:pair.assetId+' moved to Collector H with both balances intact. The other Card stayed with Collector A.',
    paid:'Collector H claimed both balances on '+pair.assetId+'. The other Card’s rewards are untouched.',
  };
  return <section id="pair-history" aria-labelledby="pair-title" className="split block archive">
    <div>
      <p className="kicker">Completed upgrades · Simulation</p>
      <h2 id="pair-title">Two Cards.<br/>One clock<span>.</span></h2>
      <p>Follow two sample upgrades from the archive. The primary gains one Level. The second draws a new Level. Both keep their original launch date.</p>
      <label htmlFor="pair-sample">Recorded example</label>
      <select id="pair-sample" value={selected} onChange={e=>{select(Number(e.target.value));move(1);}}>
        {pairs.map((p,i)=><option key={p.id} value={i}>{p.id} · {p.age===1?'One later launch':'Two later launches'}</option>)}
      </select>
      <p className="small">Example fee · US${pair.paidUsd} {pair.rerollArtwork?'including a new design for the second Card':'for Levels only'}. These fixed examples illustrate past outcomes. They cannot predict a draw.</p>
      <a className="link" href={'/cards?sample='+id+'#collection'}>View the original collection →</a>
    </div>
    <div className="box">
      <label htmlFor="pair-step">Follow the rewards</label>
      <select id="pair-step" value={step} onChange={e=>move(Number(e.target.value))}>
        {stages.map(({phase},i)=><option key={phase} value={i}>{i+1}. {names[phase]}</option>)}
      </select>
      <div className="actions sequence">
        <button className="text" disabled={!step} onClick={()=>move(step-1)}>← Back</button>
        <button className="text" disabled={step===stages.length-1} onClick={()=>move(step+1)}>Next step →</button>
      </div>
      <div aria-live="polite">
        <p className="pair-caption">{info[frame.phase]}</p>
        <div className="pair-cards">{frame.cards.map((card,i)=><div key={card.assetId}>
          <p className="kicker">{i===0?'Primary':'Second'} · {card.assetId}</p>
          <strong>{card.level}X</strong><span>{card.weight?'Active':'Inactive'} · Weight {card.weight}</span>
          <p>{card.ownerLabel}</p>
          <p>{card.attributes.model} / {card.attributes.backdrop} / {card.attributes.symbol}</p>
          <dl>
            <div><dt>Unclaimed ${id}</dt><dd>{quantity(card.original)}</dd></div>
            <div><dt>Unclaimed ${current}</dt><dd>{quantity(card.latest)}</dd></div>
          </dl>
        </div>)}</div>
        {frame.phase==='paid'&&<Facts items={[
          ['Buyer received $'+id,quantity(frame.originalPaid)],['Buyer received $'+current,quantity(frame.latestPaid)],
        ]}/>}
      </div>
    </div>
  </section>;
}
