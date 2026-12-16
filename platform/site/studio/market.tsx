import {Icon} from './icon';
import { useState } from 'react';
import { marketExample, type MarketStatus } from '../../studio/market/example.mjs';
import { Facts } from './facts';

export function MarketExample() {
  const [status,setStatus]=useState<MarketStatus>('unavailable');
  const sample=marketExample(status);
  const stamp=sample.observedAt?new Date(sample.observedAt*1000).toISOString().slice(0,16).replace('T',' ')+' UTC':null;
  const quote=(sol:string|null)=>sol!==null?sol+' SOL':'Unavailable';
  return <details id="market">
    <summary>Secondary listings and royalties</summary>
    <p>There is no verified venue or listing for the founding collection. The 5% royalty is a target. Payment depends on marketplace support and the transfer route.</p>
    <p>Compare asking prices across eight Cards. Prices exclude fees and royalties. Orders are unavailable.</p>
    <label htmlFor="feed">Listing snapshot</label>
    <select id="feed" value={status} onChange={e=>setStatus(e.target.value as MarketStatus)}>
      <option value="unavailable">No verified data</option>
      <option value="fresh">One minute after the update</option>
      <option value="stale">Eleven minutes after the update</option>
    </select>
    <div aria-live="polite">
      {sample.asset&&stamp?<><p className="small">Illustrative prices · {stamp}</p>
        {sample.status==='stale'&&<p>The snapshot is stale. Prices and links are hidden. Check ownership again before relying on this record.</p>}
        <Facts items={[
          ['Last minted count',String(sample.minted)],['Listed Cards',sample.listed===null?'Unavailable':String(sample.listed)],
          ['Lowest ask',quote(sample.floorSol)],['Card Level',sample.asset.level+'X'],
          ['Last observed owner',sample.asset.ownerLabel],['Card ask',quote(sample.asset.askSol)],
        ]}/>
        {sample.links.map(l=><a className="link" key={l.label} href={l.href} target="_blank" rel="noreferrer noopener">{l.label} <Icon name="external"/></a>)}
      </>:<p>Listing count, prices and owner are unavailable.</p>}
    </div>
  </details>;
}
