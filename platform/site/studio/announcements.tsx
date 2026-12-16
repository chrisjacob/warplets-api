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
  return <details className="announcements">
    <summary>Launch updates</summary>
    <p>Register your interest in launch news. Email delivery is off.</p>
    <form onSubmit={send}>
      <label className="ack"><input type="checkbox" checked={consent} onChange={e=>agree(e.target.checked)}/>Include the campaign label “{source()}” with my request.</label>
      <button className="action" disabled={!consent||busy}>Save preference</button>
      <p className="result" role="status">{message}</p>
    </form>
  </details>;
}
