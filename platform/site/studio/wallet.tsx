import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { checkChallenge, discoverWallets, onWalletsChanged, signature58,
  type Adapter, type Connection } from '../src/wallet-adapters';
import { AnnouncementDemo } from './announcements';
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
const pendingExit='studio:pending-sign-out';

export function Wallet({wallet, setWallet}:{wallet:string|null;setWallet:(s:string|null)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [adapters,setAdapters]=useState<Adapter[]>([]);
  const [accounts,setAccounts]=useState<Connection[]>([]);
  const [review,setReview]=useState<Review|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [writing,setWriting]=useState(false);
  const [retryExit,setRetryExit]=useState(false);
  // Keep only the non-authenticating revision while revocation is uncertain.
  const retiring=useRef<string|null>(null);
  const generation=useRef(0);
  const reads=useRef(0);
  const writes=useRef(0);
  const active=useRef<Session|null>(null);
  const channel=useRef<BroadcastChannel|null>(null);
  const expiry=useRef<number|undefined>(undefined);
  const off=useRef<(()=>void)|undefined>(undefined);
  function rememberExit(revision:string|null) {
    const previous=retiring.current;
    retiring.current=revision;
    try {
      if(revision)sessionStorage.setItem(pendingExit,revision);
      else if(sessionStorage.getItem(pendingExit)===previous)sessionStorage.removeItem(pendingExit);
    } catch { /* If storage is unavailable the current document still hides this session. */ }
  }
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
    try {next=await api<Session>('v1/me');} catch (e) {
      // A temporary error cannot confirm that the old cookie is gone.
      if(retiring.current && !(e instanceof Error && e.message==='401'))return;
    }
    if(ticket!==reads.current)return;
    if(retiring.current) {
      if(next?.revision===retiring.current)return;
      rememberExit(null);setRetryExit(false);dialog.current?.close();
    }
    if(next && next.expiresAt<=Date.now())next=null;
    if(next?.revision===active.current?.revision)return;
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
    setWriting(true);
    reads.current++;
    try {
      if(navigator.locks) await navigator.locks.request('10x-studio-session',action);
      else await action();
    } catch(e) {
      if(!retiring.current)throw e;
      setRetryExit(true);
      dialog.current?.showModal();
    } finally {
      writes.current--;
      if(!writes.current)setWriting(false);
      void refresh();
    }
  }
  function hideSession(revision:string) {
    rememberExit(revision);
    setRetryExit(false);
    reset();dialog.current?.close();showSession(null);
  }
  async function revoke(revision:string) {
    try {await api('v1/auth/logout',{revision});} catch(e) {
      // A newer session must survive a delayed retry. Re-read it after the lock.
      if(!(e instanceof Error && e.message==='409'))throw e;
      rememberExit(null);
      return;
    }
    rememberExit(null);
    channel.current?.postMessage('changed');
  }
  async function logout() {
    const revision=retiring.current??active.current?.revision;
    if(!revision){invalidate();return;}
    hideSession(revision);
    await write(()=>revoke(revision));
  }
  useEffect(()=>{
    const visible=()=>{if(!document.hidden)void refresh();};
    // Restore only the retry prompt. Never revoke from storage automatically.
    try {
      const revision=sessionStorage.getItem(pendingExit);
      if(revision && /^[a-f0-9]{64}$/.test(revision)) {
        retiring.current=revision;
        setRetryExit(true);
      }
    } catch { /* Storage is optional. */ }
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
      if(ticket===generation.current){reset();setError('Could not prepare a valid sign-in message. Reconnect to retry.');void refresh();}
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
        if(ticket!==generation.current||result.wallet!==connection.address){
          hideSession(result.revision);
          await revoke(result.revision);
          return;
        }
        showSession(result);
        channel.current?.postMessage('changed');
        setReview(null);setBusy(false);dialog.current?.close();
      });
    } catch {if(ticket===generation.current){reset();setError('Sign-in cancelled or expired. Reconnect to retry.');}}
  }
  function open() {
    if (!wallet && !retryExit) {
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
    <button onClick={open} disabled={writing} className="wallet"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="6" width="18" height="15" rx="3"/><path d="M4 7V5l12-3v4M21 11h-6v5h6"/></svg>{writing?'Please wait…':retryExit?'Retry sign-out':wallet?short(wallet):'Connect wallet'}</button>
    <dialog ref={dialog} onCancel={close} aria-labelledby="wallet-heading">
      <button className="close" aria-label="Close wallet" onClick={close}>×</button>
      <h2 id="wallet-heading">{retryExit?'Sign out':wallet?'Signed in':'Connect wallet'}</h2>
      {retryExit?<><p role="alert">Sign-out could not be confirmed. Retry closes only the earlier session. A newer sign-in in another tab stays active.</p>
        <button className="action" disabled={writing} onClick={logout}>Retry sign-out</button></>:
        wallet?<><p className="address">{wallet}</p><button className="action" disabled={busy} onClick={logout}>Sign out</button></>:<>
        <p>Sign a message with a Solana wallet for this local session. This cannot move funds.</p>
        {review?<><pre>{review.challenge.message}</pre><button className="action" disabled={busy} onClick={()=>sign(review)}>Sign message</button></>:
          accounts.length?accounts.map((a,i)=><button key={i} className="option address" disabled={busy} onClick={()=>choose(a)}>{a.address}</button>):
          adapters.length?adapters.map((a,i)=><button key={i} className="option" disabled={busy} onClick={()=>connect(a)}>{a.name}</button>):
          <><p>No compatible wallet detected. Open in a browser with a Solana wallet, or check a public address.</p><a className="action" href="/eligibility">Check eligibility</a></>}
        {busy&&<p role="status">Waiting for wallet…</p>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </dialog>
  </>;
}

type Eligibility={launchId:string;eligible:boolean|null;version:number};
type Board={eligibilityLaunchId:string;eligibilityVersion:number;snapshotMs:number|null;snapshotKey:string|null;hasMore:boolean;
  items:{rank:number;addressLabel:string;score:number}[];own:{rank:number;score:number}|null};

function AccessRules() {
  return <>
    <details><summary>How eligibility works</summary>
      <p><strong>Founding sale.</strong> The team reviews and selects wallets from Solana communities. The list can grow beyond 10,000 wallets. Everyone has the same price and caps.</p>
      <p><strong>Regular sales.</strong> Active Cards from earlier launches take priority. A fixed holder ranking fills remaining places toward a target of 10,000 wallets. Multiple Cards or routes give no extra allowance.</p>
      <p>Until first funding, Card access moves with the Card. Once used, it cannot qualify a second wallet for that sale. If it’s your only route, keep the same Card active and in your wallet for further deposits and at close. You can still withdraw before close if you lose access.</p>
    </details>
    <details><summary>How holder scores work</summary>
      <p>Hold at least 10,000 tokens of one meme for 10 straight days. A dip below 10,000 resets that clock. Claimed tokens in your wallet and staked tokens count together. Unvested tokens don’t count.</p>
      <p>A registered wallet can count verified history from before registration. Only its best meme score counts. Multiply full days held, capped at 1,000, by the tier reached by the lowest balance in the last 10 days.</p>
      <dl>
        <div><dt>10,000 or more</dt><dd>1×</dd></div>
        <div><dt>100,000 or more</dt><dd>1.25×</dd></div>
        <div><dt>1 million or more</dt><dd>1.5×</dd></div>
        <div><dt>10 million or more</dt><dd>1.75×</dd></div>
      </dl>
      <p>Ties favour the wallet that qualified first. The preview breaks any remaining ties with a fixed hash of the wallet address.</p>
    </details>
  </>;
}

function HolderRanking({wallet,launchId,onLaunch}:{wallet:string|null;launchId:string;onLaunch:(id:string,v?:number)=>void}) {
  const [board,setBoard]=useState<(Board&{page:number})|null>(null);
  const [request,setRequest]=useState<{page:number;expectedSnapshot?:string}>({page:0});
  const [stale,setStale]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let current=true;
    const {page,expectedSnapshot}=request;
    const invalidatePage=()=>{
      setBoard(null);setError('');setStale(true);onLaunch('');
    };
    setLoading(true);
    api<Board>('studio/holders',{afterRank:page*50,expectedSnapshot,expectedWallet:wallet??undefined})
      .then(data=>{
        if(!current)return;
        if(expectedSnapshot&&data.snapshotKey!==expectedSnapshot)return invalidatePage();
        onLaunch(data.eligibilityLaunchId,data.eligibilityVersion);
        setBoard({...data,page});setError('');
      })
      .catch(e=>{
        if(!current)return;
        if(e.message==='409') {
          setBoard(null);setError('');
          window.dispatchEvent(new Event(sessionChanged));
          return;
        }
        if(e.message==='412')return invalidatePage();
        // A retry can keep the public rows and cursor, never a stale own rank.
        setBoard(previous=>previous&&{...previous,own:null});
        setError(e.message==='429'?'Too many requests. Retry in a minute.':'Holder ranking unavailable. Try again later.');
        if(!expectedSnapshot) void api<Pick<Eligibility,'launchId'>>('studio/status')
          .then(data=>{if(current)onLaunch(data.launchId);}).catch(()=>{ /* The address check also identifies its list. */ });
      })
      .finally(()=>{if(current)setLoading(false);});
    return ()=>{current=false;};
  },[wallet,request,onLaunch]);
  if(stale||(board?.snapshotMs&&launchId&&board.eligibilityLaunchId!==launchId))return <>
    <p className="small" role="status">This ranking page is out of date. Start again from the first page.</p>
    <button className="text" disabled={loading} onClick={()=>{
      setBoard(null);setStale(false);setError('');setRequest({page:0});
    }}>Restart ranking</button>
  </>;
  const retry=error&&<>
    <p className="small" role="alert">{error}</p>
    <button className="text" disabled={loading} onClick={()=>setRequest({...request})}>Retry ranking</button>
  </>;
  if(!board?.snapshotMs)return retry;
  return <details aria-busy={loading}><summary>Holder ranking</summary>
    <p className="small">Regular presale snapshot · {new Date(board.snapshotMs).toLocaleString('en-AU',{timeZone:'UTC'})} UTC.
      {board.eligibilityLaunchId==='founding'?' Holder ranking does not grant founding access.':' Check list access separately above.'}</p>
    {wallet&&!loading&&!error&&(board.own?<p>Your rank #{board.own.rank} · {board.own.score} points</p>:
      <p>Your connected wallet has no rank in this snapshot. Check its list access separately above.</p>)}
    {board.items.map(row=><p key={row.rank}>#{row.rank} · {row.addressLabel} · {row.score} pts</p>)}
    {retry}
    <div className="actions">
      {board.page>0&&<button className="text" disabled={loading} onClick={()=>setRequest({page:board.page-1,expectedSnapshot:board.snapshotKey??undefined})}>Previous</button>}
      {board.hasMore&&<button className="text" disabled={loading} onClick={()=>setRequest({page:board.page+1,expectedSnapshot:board.snapshotKey??undefined})}>Next</button>}
    </div>
  </details>;
}

export function EligibilityPage({wallet}:{wallet:string|null}) {
  const [value,setValue]=useState('');
  const [result,setResult]=useState('');
  const [copy,setCopy]=useState('Copy checker link');
  const [busy,setBusy]=useState(false);
  const [launchId,setLaunchId]=useState('');
  const version=useRef(0);
  const list=useRef<{id:string;version:number}|null>(null);
  const founding=launchId==='founding';
  // A page can reveal a new eligibility list even when the ranking is fixed.
  // Invalidate the old answer without automatically resubmitting the address.
  const onLaunch=useCallback((id:string,v?:number)=>{
    const prior=list.current;
    if(id&&prior&&(v===undefined||(id===prior.id&&v<=prior.version)))return;
    if(!id||prior) {
      version.current++;
      setBusy(false);
      setResult(text=>text?'Check this address again for the current list.':'');
    }
    list.current=id?{id,version:v??0}:null;
    setLaunchId(id);
  },[]);
  async function lookup(e:FormEvent) {
    e.preventDefault();
    const ticket=++version.current;
    const start=list.current;
    setResult('');setBusy(true);
    try {
      const {eligible,version:v,launchId}=await api<Eligibility>('studio/eligibility',{wallet:value.trim()});
      if(ticket!==version.current)return;
      if(list.current!==start&&list.current&&(list.current.id!==launchId||list.current.version>v)){
        setResult('Check this address again for the current list.');
        return;
      }
      list.current={id:launchId,version:v};
      setLaunchId(launchId);
      const name=launchId==='founding'?'founding':'presale';
      setResult(eligible===null?'No '+name+' list has been loaded. Eligibility is unknown.':
        (eligible?'Eligible on':'No access on')+' the local '+name+' list. Version '+v+'.');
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
      <AccessRules/>
      <HolderRanking wallet={wallet} launchId={launchId} onLaunch={onLaunch}/>
      <AnnouncementDemo/>
    </div>
  </section>;
}
