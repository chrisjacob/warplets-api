import { useState, type FormEvent } from 'react';
import { discard, requestSignal } from './response';

function source() {
  const label=new URLSearchParams(location.search).get('source');
  return label&&['meteora','nft-collectors','long-term-holders','fomo','warplets'].includes(label)?label:'studio';
}
export function AnnouncementDemo() {
  const [consent,agree]=useState(false);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  async function send(e:FormEvent) {
    e.preventDefault();
    if (!consent||busy)return;
    setBusy(true);
    try {
      const response=await fetch('/api/studio/announcements/signup',{
        method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',credentials:'omit',signal:requestSignal(),
        body:JSON.stringify({email:'demo@example.com',source:source(),terms:'studio-launch-v1',consent}),
      });
      discard(response);
      if(response.status!==202)throw Error();
      setMessage('Preference recorded. No email was sent or subscription created.');
      agree(false);
    } catch {setMessage('Couldn’t save your preference. Please try again.');}
    finally {setBusy(false);}
  }
  return <>
    <p>Register your interest in launch news. Email delivery is off.</p>
    <form onSubmit={send}>
      <label className="ack"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>Include the campaign label “{source()}” with my request.</label>
      <button className="action" disabled={!consent||busy}>Save preference</button>
      <p className="result" role="status">{message}</p>
    </form>
  </>;
}

export function EligibilityRules(){
  return <>
      <p><strong>Founding sale.</strong> The team reviews and selects wallets from Solana communities. The list can grow beyond 10,000 wallets. Everyone has the same price and caps.</p>
      <p><strong>Regular sales.</strong> The plan gives active Cards from previous collections priority. Holder rankings fill the remaining places toward a target of 10,000 wallets. Multiple Cards or routes give no extra allowance.</p>
      <p>Until first funding, Card access moves with the Card. Once used, it cannot qualify a second wallet for that sale. If it’s your only route, keep the same Card active and in your wallet for further deposits and at close. You can still withdraw before close if you lose access.</p>
    </>;
}

export function HolderRules(){
  return <>
      <p>Hold at least 10,000 tokens of one meme for 10 straight days. A dip below 10,000 resets that clock. Claimed tokens in your wallet and staked tokens count together. Unvested tokens don’t count.</p>
      <p>A registered wallet can count verified history from before registration. Only its best meme score counts. Multiply full days held, capped at 1,000, by the tier reached by the lowest balance in the last 10 days.</p>
      <dl>
        <div><dt>10,000 or more</dt><dd>1×</dd></div>
        <div><dt>100,000 or more</dt><dd>1.25×</dd></div>
        <div><dt>1 million or more</dt><dd>1.5×</dd></div>
        <div><dt>10 million or more</dt><dd>1.75×</dd></div>
      </dl>
      <p>Ties favour the wallet that qualified first. A fixed hash of the wallet address breaks any remaining ties.</p>
    </>;
}
