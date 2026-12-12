import { useEffect, useRef, useState, type FormEvent } from 'react';
import { checkChallenge, discoverWallets, onWalletsChanged, signature58,
  type Adapter, type Connection } from '../src/wallet-adapters';
import { AnnouncementDemo } from './examples';
import type { Challenge } from '../../contracts/client.mjs';

export const short = (s:string) => s.slice(0,5)+'…'+s.slice(-5);
async function api<T>(path:string, data?:unknown):Promise<T> {
  const response = await fetch('/api/'+path, {
    method:data===undefined?'GET':'POST', cache:'no-store', redirect:'error',
    headers:data===undefined?{}:{'Content-Type':'application/json'},
    body:JSON.stringify(data), signal:AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
type Review = { connection:Connection; challenge:Challenge };
type Session = {wallet:string;revision:string;expiresAt:number};
const sessionChanged='studio:session-changed';

export function Wallet({wallet, setWallet}:{wallet:string|null;setWallet:(s:string|null)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [adapters,setAdapters]=useState<Adapter[]>([]);
  const [accounts,setAccounts]=useState<Connection[]>([]);
  const [review,setReview]=useState<Review|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const generation=useRef(0);
  const reads=useRef(0);
  const writes=useRef(0);
  const active=useRef<Session|null>(null);
  const channel=useRef<BroadcastChannel|null>(null);
  const expiry=useRef<number|undefined>(undefined);
  const off=useRef<(()=>void)|undefined>(undefined);
  function reset() {
    generation.current++;
    reads.current++;
    setAccounts([]);setReview(null);setBusy(false);setError('');
    off.current?.();off.current=undefined;
  }
  function showSession(next:Session|null) {
    reads.current++;
    window.clearTimeout(expiry.current);
    active.current=next;
    setWallet(next?.wallet??null);
    if(next) expiry.current=window.setTimeout(invalidate,Math.max(0,next.expiresAt-Date.now()));
  }
  async function refresh() {
    if(writes.current) return;
    const ticket=++reads.current;
    let next:Session|null=null;
    try {next=await api<Session>('v1/me');} catch { /* Hide stale private state on failure. */ }
    if(ticket!==reads.current || next?.revision===active.current?.revision)return;
    reset();dialog.current?.close();
    showSession(next);
  }
  function invalidate() {
    reset();dialog.current?.close();
    showSession(null);
    void refresh();
  }
  // Serialize cookie-changing requests across tabs. The server also checks
  // the current session when a browser lacks Web Locks or a tab is stale.
  async function write(action:()=>Promise<void>) {
    writes.current++;
    reads.current++;
    try {
      if(navigator.locks) await navigator.locks.request('10x-studio-session',action);
      else await action();
    } finally {
      writes.current--;
      void refresh();
    }
  }
  async function revoke(session:Session) {
    await api('v1/auth/logout',{revision:session.revision});
    channel.current?.postMessage('changed');
  }
  async function logout() {
    const session=active.current;
    reset();
    if(!session){dialog.current?.close();void refresh();return;}
    const ticket=generation.current;
    setBusy(true);
    try {
      await write(async()=>{
        if(ticket!==generation.current)return;
        await revoke(session);
        if(ticket===generation.current){showSession(null);dialog.current?.close();}
      });
    } catch(e) {
      if(ticket!==generation.current)return;
      if(e instanceof Error && e.message==='409'){invalidate();return;}
      setError('Sign-out could not be confirmed. Retry before using another wallet.');dialog.current?.showModal();
    } finally {if(ticket===generation.current)setBusy(false);}
  }
  useEffect(()=>{
    const visible=()=>{if(!document.hidden)void refresh();};
    try {
      channel.current=new BroadcastChannel('10x-studio-session');
      channel.current.onmessage=invalidate;
    } catch { /* Focus and pageshow still revalidate the cookie. */ }
    void refresh();
    window.addEventListener('focus',refresh);
    window.addEventListener('pageshow',refresh);
    window.addEventListener(sessionChanged,invalidate);
    document.addEventListener('visibilitychange',visible);
    let stop:undefined|(()=>void);
    try {stop=onWalletsChanged(()=>setAdapters(discoverWallets()));} catch {setAdapters([]);}
    return ()=>{
      reads.current++;generation.current++;
      stop?.();off.current?.();window.clearTimeout(expiry.current);channel.current?.close();
      window.removeEventListener('focus',refresh);window.removeEventListener('pageshow',refresh);
      window.removeEventListener(sessionChanged,invalidate);document.removeEventListener('visibilitychange',visible);
    };
  },[setWallet]);
  async function connect(adapter:Adapter) {
    reset();setBusy(true);
    const ticket=generation.current;
    try {
      const found=await adapter.connect();
      if(ticket===generation.current) setAccounts(found);
    } catch {if(ticket===generation.current)setError('Connection cancelled or unavailable. Try again.');}
    finally {if(ticket===generation.current)setBusy(false);}
  }
  async function choose(connection:Connection) {
    reset();setBusy(true);
    const ticket=generation.current;
    try {
      off.current=connection.watch(address=>{
        if(ticket!==generation.current||address===connection.address)return;
        void logout();
      });
      const challenge=await api<Challenge>('v1/auth/challenges',{wallet:connection.address});
      checkChallenge(challenge,connection.address,location.origin);
      if(ticket===generation.current) setReview({connection,challenge});
    } catch {
      if(ticket===generation.current){setError('Could not prepare a valid sign-in message. Reconnect to retry.');void refresh();}
    }
    finally {if(ticket===generation.current)setBusy(false);}
  }
  async function sign({connection,challenge}:Review) {
    const ticket=generation.current;
    setBusy(true);setError('');
    try {
      checkChallenge(challenge,connection.address,location.origin);
      const bytes=await connection.sign(new TextEncoder().encode(challenge.message));
      if(ticket!==generation.current)return;
      await write(async()=>{
        if(ticket!==generation.current)return;
        const result=await api<Session>('v1/auth/verify',{nonce:challenge.nonce,signature:signature58(bytes)});
        if(ticket!==generation.current||result.wallet!==connection.address){await revoke(result);return;}
        showSession(result);
        channel.current?.postMessage('changed');
        setReview(null);setBusy(false);dialog.current?.close();
      });
    } catch {if(ticket===generation.current){setError('Sign-in cancelled or expired. Reconnect to retry.');setBusy(false);setReview(null);}}
  }
  function open() {
    if (!wallet) {
      reset();
      try {setAdapters(discoverWallets());} catch {setAdapters([]);}
    }
    dialog.current?.showModal();
  }
  function close() {
    if (!wallet) reset();
    dialog.current?.close();
    void refresh();
  }
  return <>
    <button onClick={open} className="wallet"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M4 7V5l12-3v4M21 11h-6v5h6"/></svg>{wallet?short(wallet):'Connect wallet'}</button>
    <dialog ref={dialog} onCancel={close} aria-labelledby="wallet-heading">
      <button className="close" aria-label="Close wallet" onClick={close}>×</button>
      <h2 id="wallet-heading">{wallet?'Signed in':'Connect wallet'}</h2>
      {wallet?<><p className="address">{wallet}</p><button className="action" disabled={busy} onClick={logout}>Sign out</button></>:<>
        <p>Sign a message with a Solana wallet for this local session. This cannot move funds.</p>
        {review?<><pre>{review.challenge.message}</pre><button className="action" disabled={busy} onClick={()=>sign(review)}>Sign message</button></>:
          accounts.length?accounts.map((a,i)=><button key={i} className="option address" disabled={busy} onClick={()=>choose(a)}>{a.address}</button>):
          adapters.length?adapters.map((a,i)=><button key={i} className="option" disabled={busy} onClick={()=>connect(a)}>{a.name}</button>):
          <><p>No compatible wallet detected. Open in a browser with a Solana wallet, or check a public address.</p><a className="action" href="/eligibility">Check eligibility</a></>}
        {busy&&<p role="status">Waiting for wallet…</p>}
      </>}
      {error&&<p role="alert">{error} <button className="text" onClick={logout}>Clear session</button></p>}
    </dialog>
  </>;
}

type Eligibility={launchId:string;eligible:boolean|null;version:number};
type Board={eligibilityLaunchId:string;snapshotMs:number|null;hasMore:boolean;
  items:{rank:number;addressLabel:string;score:number}[];own:{rank:number;score:number}|null};
export function EligibilityPage({wallet}:{wallet:string|null}) {
  const [value,setValue]=useState('');
  const [result,setResult]=useState('');
  const [copy,setCopy]=useState('Copy checker link');
  const [busy,setBusy]=useState(false);
  const [board,setBoard]=useState<Board|null>(null);
  const [loadingBoard,setLoadingBoard]=useState(false);
  const [page,setPage]=useState(0);
  const version=useRef(0);
  const founding=board?.eligibilityLaunchId==='founding';
  useEffect(()=>{
    let current=true;
    // The page is keyed by wallet. Keep this wallet's disclosure open while
    // paging, and discard the entire component on a session change.
    setLoadingBoard(true);
    api<Board>('studio/holders',{afterRank:page*50,expectedWallet:wallet??undefined})
      .then(data=>{if(current)setBoard(data);})
      .catch(e=>{
        if(!current)return;
        setBoard(null);
        if(e.message==='409')window.dispatchEvent(new Event(sessionChanged));
      })
      .finally(()=>{if(current)setLoadingBoard(false);});
    return ()=>{current=false;};
  },[wallet,page]);
  async function lookup(e:FormEvent) {
    e.preventDefault();
    const ticket=++version.current;
    setResult('');setBusy(true);
    try {
      const {eligible,version:v,launchId}=await api<Eligibility>('studio/eligibility',{wallet:value.trim()});
      if(ticket!==version.current)return;
      const list=launchId==='founding'?'founding':'presale';
      setResult(eligible===null?'No '+list+' list has been loaded. Eligibility is unknown.':
        (eligible?'Eligible on':'No access on')+' the local '+list+' list. Version '+v+'.');
    } catch (e) {
      if(ticket===version.current)setResult(e instanceof Error && e.message==='400'?'Enter a valid Solana wallet address.':
        e instanceof Error&&e.message==='429'?'Too many checks. Retry in a minute.':'Check unavailable. Try again later.');
    } finally {if(ticket===version.current)setBusy(false);}
  }
  function edit(s:string) {version.current++;setBusy(false);setValue(s);setResult('');}
  async function share() {
    const link=location.origin+'/eligibility';
    try {await navigator.clipboard.writeText(link);setCopy('Link copied');} catch {setCopy(link);}
  }
  return <section className="split">
    <div><p className="kicker">{founding?'Founding presale · $10X':'Presale · Local preview'}</p><h1>Check<br/>eligibility<span>.</span></h1>
      <p className="lead">Check one public Solana address. You can do this without signing in.</p>
      <button className="text address" onClick={share}>{copy} ↗</button></div>
    <div className="box">
      <h2>{founding?'Founding list':'Presale list'}</h2>
      <form onSubmit={lookup}>
        <label htmlFor="address">Public wallet address</label>
        <input id="address" value={value} onChange={e=>edit(e.target.value)} placeholder="Paste a Solana address" required maxLength={64} autoComplete="off" spellCheck={false}/>
        {wallet&&<button type="button" className="text" onClick={()=>edit(wallet)}>Use {short(wallet)}</button>}
        <button className="action" disabled={busy||!value.trim()}>{busy?'Checking…':'Check address'}</button>
        <p role="status" className="result">{result}</p>
      </form>
      <p className="small">This preview reads a local test list. Eligibility gives no allocation or purchase commitment. A founding Card does not automatically grant access.</p>
      <AnnouncementDemo/>
      {board?.snapshotMs&&<details aria-busy={loadingBoard}><summary>Holder ranking</summary>
        <p className="small">Regular presale snapshot · {new Date(board.snapshotMs).toLocaleString('en-AU',{timeZone:'UTC'})} UTC.
          {founding?' Holder ranking does not grant founding access.':' Check list access separately above.'}</p>
        {wallet&&board.own&&<p>Your rank #{board.own.rank} · {board.own.score} points</p>}
        {board.items.map(row=><p key={row.rank}>#{row.rank} · {row.addressLabel} · {row.score} pts</p>)}
        {page>0&&<button className="text" disabled={loadingBoard} onClick={()=>setPage(page-1)}>Previous</button>}
        {board.hasMore&&<button className="text" disabled={loadingBoard} onClick={()=>setPage(page+1)}>Next</button>}
      </details>}
    </div>
  </section>;
}
