import {useEffect, useRef, useState, type FormEvent} from 'react';
import config from '../../studio/community-v2.json';
import participation from '../../studio/participation-v3.json';
import {destination, links} from './community-links';
import {page, query, useCommunity, type Community, type Creator, type Member} from './community';
import {doc} from './guide';
import {demo} from './preview-mode';
import './members.css';

const day = 86_400_000;
const utc = (at: number) => new Date(at).toISOString().slice(0,16).replace('T',' ') + ' UTC';
const dollars = (amount: number) => amount.toLocaleString('en-US', {style:'currency',currency:'USD'});
const short = (wallet: string) => '10X…' + wallet;
import {CreatorActions} from './creator-actions';
type Challenge = NonNullable<Community['challenge']>;

function Join() {
  const {data,send,busy} = useCommunity();
  const dashboard=demo&&page==='join'&&query.get('next')==='/';
  const [alias, name] = useState(()=>dashboard?'Orbit'+crypto.randomUUID().slice(0,6):'');
  const [ageConfirmed, confirmAge] = useState(false);
  const [recovery, recover] = useState(false);
  const [challenge, show] = useState<Challenge | null>(null);
  const code = useRef<HTMLButtonElement>(null);
  const next = dashboard?'/':destination(query.get('next') ?? (page === 'inbox' || page === 'profile' ? location.pathname+location.search+location.hash : null));
  useEffect(() => {
    if (challenge) code.current?.focus();
  }, [challenge]);
  async function begin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const button = (e.nativeEvent as SubmitEvent).submitter;
    const provider = button?.getAttribute('value') === 'google' ? 'google' : 'email';
    if (!ageConfirmed) return;
    const result = await send({kind:'challenge',provider,name:alias.trim(),recovery,ageConfirmed});
    if (result?.challenge) show(result.challenge);
  }
  async function confirm() {
    if (!challenge) return;
    let referred:string|null = null;
    try { referred = sessionStorage.getItem('10x-via'); } catch { /* Attribution is optional. */ }
    const result = await send({kind:'verify',challenge:challenge.id,pin:challenge.pin,referred});
    show(null);
    if (!result?.me) return;
    try { sessionStorage.removeItem('10x-via'); } catch { /* Storage can be unavailable. */ }
    location.replace(next);
  }
  return <section className="member-join">
    <p className="kicker">Local simulation · Free profile</p>
    <h1>{data.me ? 'Signed in' : dashboard?'Demo sign-in':'Join or sign in'}<span>.</span></h1>
    {data.me ? <a className="action" href={next}>Continue as {data.me.name} →</a> : challenge ?
      <div className="member-code">
        <p>{challenge.message}</p>
        <p>Demo code <strong>{challenge.pin}</strong>. Valid until {utc(challenge.until)}.</p>
        <p>The code stays in this preview. No message was sent.</p>
        <div className="member-tools">
          <button className="action" ref={code} disabled={busy} onClick={confirm}>Confirm demo code</button>
          <button className="link" disabled={busy} onClick={() => show(null)}>Start over</button>
        </div>
      </div> :
      <form onSubmit={begin}>
        <p>{dashboard?'Try My 10X, Social and Earn with a fictional profile. Switch between the first launch and 15 months of sample holdings at any time.':'Use Google or a 10X account with email. No wallet required.'}</p>
        <label htmlFor="member-alias">Fictional alias</label>
        <input id="member-alias" value={alias} onChange={e => name(e.target.value)}
          pattern="[a-zA-Z][a-zA-Z0-9_\-]{2,19}" maxLength={20} required autoComplete="off" autoCapitalize="none"
          spellCheck={false} aria-describedby="alias-hint" placeholder="e.g. OrbitWriter"/>
        <p className="small" id="alias-hint">{dashboard?'Keep this alias or choose your own. Use it again to return to this profile.':
          'Start with a letter. Use 3–20 letters, numbers, underscores or dashes. Return with the same alias and method on this server.'}</p>
        <p className="member-callout">{dashboard?'No email or wallet needed. Anyone with this alias can use the same demo profile.':'Both methods are simulated. Anyone with the alias and method can access this demo profile.'}</p>
        <label className="member-check"><input type="checkbox" required checked={ageConfirmed}
          onChange={e => confirmAge(e.target.checked)}/>I am at least {participation.access.minimumAge} years old.</label>
        {dashboard?<button className="action" type="submit" value="email" disabled={busy||!ageConfirmed}>Continue to demo</button>:<>
        <button className="action" type="submit" value="google" disabled={busy||!ageConfirmed}>Continue with Google</button>
        <button className="option" type="submit" value="email" disabled={busy||!ageConfirmed}>Continue with email</button>
        <label className="member-check"><input type="checkbox" checked={recovery} onChange={e => recover(e.target.checked)}/>
          Recover an existing profile and sign out other sessions</label>
        {recovery && <p>Recovery ends other sessions and cancels previously issued demo codes.
          Verify your wallet again before claiming. Recovery cannot restore keys or change a payment destination.</p>}
        </>}
        <p className="small">One earning profile per person. Worldwide participation is planned, subject to local review. Your alias and posts are public.
          {' '}<a href={doc('/safety/privacy/')}>Privacy guide ↗</a></p>
      </form>}
  </section>;
}

function Reset({now}: {now: number}) {
  const [remaining, setRemaining] = useState(day - now % day);
  useEffect(() => {
    const initial = day - now % day;
    const start = Date.now();
    const tick = () => setRemaining(Math.max(0, initial - Math.max(0, Date.now() - start)));
    tick();
    // Display clock only. No wallet reads or background requests.
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [now]);
  const minutes = Math.ceil(remaining / 60000);
  return <span>{minutes ? 'Reset in ' + Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm · UTC' : 'New UTC day · Reload to update'}</span>;
}

function FinancialProof({creator}: {creator: Creator | Member}) {
  const {data} = useCommunity();
  const {wallet,positions,discovery,highest} = creator;
  if (!wallet) return <p>No verified wallet. Eligible posts use the default 1X.</p>;
  return <div className="member-finance">
    <p>Sample wallet <a href={links.wallet(wallet)}>{short(wallet)}</a> · Highest active Card {highest ? highest + 'X' : 'none'}</p>
    <p>Staked value · {discovery.usd === null ? 'Unavailable' :
      dollars(discovery.usd) + (discovery.missing ? ' known subtotal' : ' estimated')}
      {discovery.asOf != null && ' at ' + utc(discovery.asOf)}</p>
    <details>
      <summary>Stake and discovery · {discovery.weight.toFixed(2)}×</summary>
      {positions.map(p => <p key={p.token}>
        {p.quantity.toLocaleString('en-US')} {'$' + p.token.toUpperCase()} · {p.verified ? 'Observed' : 'Unverified'} {utc(p.at)}
      </p>)}
      {discovery.missing > 0 && <p>Some quantities or prices are stale or unavailable. They contribute no discovery weight.</p>}
      {!data.boost && <p>Stake weighting is paused. Discovery uses 1.00× for everyone.</p>}
      <p>Current verified positions use a shared seven-day price. The weight affects future For You recommendations only.
        It cannot raise your score or staking rewards. You can withdraw your stake at any time.</p>
    </details>
  </div>;
}

function Profile({creator}: {creator: Creator | Member}) {
  const {data} = useCommunity();
  const own = data.me?.id === creator.id;
  return <div className="member-story">
    <div className="member-heading" data-creator={creator.id}>
      <span className="member-avatar" aria-hidden="true">{creator.name.slice(0,2).toUpperCase()}</span>
      <div>
        <p className="kicker">{own ? 'My profile' : 'Creator'} · Local preview</p>
        <h1><bdi>{creator.name}</bdi><span>.</span></h1>
      </div>
      {'following' in creator && <CreatorActions author={creator}/>}
    </div>
    <div className="member-stats">
      <span><strong>{creator.percent}%</strong>Trust · {creator.title}</span>
      <span><strong>{creator.streak}</strong>Day streak</span>
      {'limit' in creator && <span><strong>{Math.max(0,creator.limit - creator.used)}/{creator.limit}</strong>Posts left today</span>}
    </div>
    {!!creator.badges.length && <p>Streak achievements · {creator.badges.map(n => n + ' days').join(' · ')}</p>}
    <FinancialProof creator={creator}/>
  </div>;
}

function Trust({me}: {me: Member}) {
  const {data,send,busy} = useCommunity();
  const labels = ['Account age','Activity','Quality','Community standing','Streak history','Social verification','Card ownership','Sustained staking'];
  const next = config.trust.milestones.find(n => n > me.streak);
  const [consent, agree] = useState(false);
  return <details id="trust" className="member-section">
    <summary>Trust and streak · {me.title} · {me.percent}%</summary>
    <p>Publish or respond to maintain your streak. Your first qualifying post each UTC month adds a protected day.
      A missed day uses your oldest credit automatically.</p>
    <p><strong>{me.bank.length} protected {me.bank.length === 1 ? 'day' : 'days'}</strong>
      {me.bank.length > 0 && ' · Oldest ' + me.bank[0]}{next && ' · Next milestone at ' + next + ' days'}</p>
    <p>Today you’ve used {me.used} of {me.limit} posts. <Reset now={data.now}/></p>
    <dl>{me.breakdown.map((n,i) => <div key={labels[i]}>
      <dt>{labels[i]}</dt><dd>{n} / {config.trust.maxima[i]}</dd>
    </div>)}
      {me.penalty > 0 && <div><dt>Activity or conduct reduction</dt><dd>−{me.penalty}</dd></div>}
    </dl>
    <p>Post consistently, add original work and take part constructively. You can reach the full daily allowance without financial activity.</p>
    <p>A verified social identity can contribute up to five Trust points. This optional test uses a simulated account.
      No outside profile is contacted.</p>
    {!me.social && <label className="member-check">
      <input type="checkbox" checked={consent} onChange={e => agree(e.target.checked)}/>
      I agree to associate a sample social identity with this profile.</label>}
    <button className="option" disabled={busy || (!consent && !me.social)}
      onClick={async () => {
        const result = await send({kind:'socialProof',consent:true,active:!me.social});
        if (result) agree(false);
      }}>{me.social ? 'Remove social proof' : 'Simulate social verification'}</button>
    <a className="link" href={doc('/social/streaks/')}>Streak guide ↗</a>
  </details>;
}

function VerifyWallet({me}: {me: Member}) {
  const {data,send,busy} = useCommunity();
  const [wallet, choose] = useState(me.wallet ?? data.fixtureWallets[0]);
  const [consent, agree] = useState(false);
  const [proof, show] = useState<Challenge | null>(null);
  const [verified, setVerified] = useState('');
  const cooldown = (me.walletChanged ?? 0) + config.walletCooldownDays * day;
  const locked = me.wallet && wallet !== me.wallet && data.now < cooldown;
  async function prepare() {
    const result = await send({kind:'challengeWallet',wallet,disclosed:consent});
    if (result?.challenge) show(result.challenge);
  }
  async function verify() {
    if (!proof) return;
    const result = await send({kind:'verify',challenge:proof.id,pin:proof.pin,approved:true});
    show(null);
    agree(false);
    if (result?.me?.wallet === wallet) setVerified(wallet);
  }
  return <details className="member-section" id="wallet">
    <summary>{me.wallet ? 'Verified wallet · ' + me.wallet : 'Link a sample wallet'}</summary>
    <p>Publishing and competing are free with a profile alone. To claim, you’ll need fresh proof from an existing self-custody wallet
      or a dedicated wallet you control. Never share a recovery phrase or private key.</p>
    {me.wallet && <>
      <p>Last verification {utc(me.linked!)}. Replacement is restricted for seven days. Weekly use stays with the original creator.</p>
      <p>Highest usable Level · {me.usable ? me.usable.level + 'X' : 'No eligible Card. Default 1X'}
        {' · '}Weekly reset {utc(me.reset)}.</p>
      <ul>{me.cards.map(c => <li key={c.id}>{c.id} · {c.level}X · {c.status}</li>)}</ul>
      <p>Each Card and wallet can benefit one profile per week. Selling a Card preserves earlier posts.
        Later posts use eligible Cards you still own.</p>
    </>}
    <p className="member-callout">Linking makes your wallet, estimated stake and highest active Card public.
      The association can reveal your identity and attract targeting. This preview uses fictional wallets only.</p>
    {proof ? <div className="member-code">
      <p>{proof.message}</p>
      <p>Demo proof valid until {utc(proof.until)}. No real signature or payment.</p>
      <div className="member-tools">
        <button className="action" disabled={busy} onClick={verify}>Approve sample proof</button>
        <button className="link" disabled={busy} onClick={() => show(null)}>Cancel</button>
      </div>
    </div> : <>
      <label>Sample wallet
        <select value={wallet} onChange={e => {choose(e.target.value);agree(false);setVerified('');}}>
          {data.fixtureWallets.map(id => <option value={id} key={id}>{id}</option>)}
        </select>
      </label>
      {locked ? <p role="status">Replacement available {utc(cooldown)}. You can still verify your current wallet.</p> :
        <>
          <label className="member-check"><input type="checkbox" checked={consent} onChange={e => agree(e.target.checked)}/>
            I understand that my linked wallet and holdings will be public.</label>
          <button className="action" disabled={busy || !consent} onClick={prepare}>Review sample proof</button>
        </>}
      {verified && <p role="status">{verified} verified. <a className="text" href="/earn#claims">Review awards →</a></p>}
    </>}
  </details>;
}

function Preferences({me}: {me: Member}) {
  const {busy,send} = useCommunity();
  const [draft, edit] = useState(me.settings);
  const [status, update] = useState('');
  function set(change: Partial<Member['settings']>) {
    update('');
    edit({...draft,...change});
  }
  return <details id="preferences" className="member-section">
    <summary>Notification preferences</summary>
    <p>All updates stay in your inbox. Try simulated email and push delivery here.
      No real message, permission request or subscription.</p>
    <label className="member-check">
      <input type="checkbox" checked={draft.email} onChange={e => set({email:e.target.checked})}/>Email</label>
    <label>Simulated push permission
      <select value={draft.permission} onChange={e => {
        const permission = e.target.value;
        set({permission,push:permission === 'allowed'});
      }}>
        <option value="unknown">Not requested</option>
        <option value="allowed">Allowed</option>
        <option value="denied">Denied</option>
        <option value="unsupported">Unsupported</option>
      </select>
    </label>
    <label className="member-check"><input type="checkbox" checked={draft.push}
      disabled={draft.permission !== 'allowed'} onChange={e => set({push:e.target.checked})}/>Push notifications</label>
    {draft.permission !== 'allowed' && <p>Push is off. Your inbox remains available.</p>}
    <fieldset>
      <legend>Email and push topics</legend>
      {(['responses','milestones','results','rewards'] as const).map(k =>
        <label className="member-check" key={k}><input type="checkbox" checked={draft[k]}
          onChange={e => set({[k]:e.target.checked})}/>{k === 'results' ? 'Scores and rankings' : k[0].toUpperCase()+k.slice(1)}</label>)}
    </fieldset>
    <label className="member-check"><input type="checkbox" checked={draft.quiet}
      onChange={e => set({quiet:e.target.checked})}/>Quiet mode · Group routine updates</label>
    <p>Security and expiry reminders stay immediate on enabled channels.
      Lock-screen previews omit private details.</p>
    <button className="option" disabled={busy} onClick={async () => {
      const result = await send({kind:'preferences',settings:draft});
      if (result?.me) {edit(result.me.settings);update('Preferences saved.');}
    }}>Save preferences</button>
    <p role="status">{status}</p>
  </details>;
}

function Controls() {
  const {data,busy,send} = useCommunity();
  return <details id="controls" className="member-section">
    <summary>Muted and blocked creators · {data.controls.length}</summary>
    <p>Mute to hide a creator in your feed. Block to prevent interaction and remove follows in both directions.</p>
    {data.controls.map(c => <div className="member-tools" key={c.id + c.kind}>
      <bdi>{c.name}</bdi>
      <button className="option" disabled={busy} onClick={() => send({kind:c.kind,id:c.id,active:false})}>
        {c.kind === 'mute' ? 'Unmute' : 'Unblock'}</button>
    </div>)}
  </details>;
}

function Queue() {
  const {data,busy,send} = useCommunity();
  return <details id="queue" className="member-section">
    <summary>Submissions and reports · {data.queue.length}</summary>
    <p>Review covers factual errors, ownership and safety. Subjective scores cannot be appealed.</p>
    <ol className="member-list">{data.queue.map(item =>
      <li key={item.id}>
        <strong>{item.action} · {utc(item.at)}</strong>
        <p>{item.reason}</p>
        {item.action === 'queued' && <a href={links.retry(item.id)}>Review saved draft →</a>}
        {item.action === 'hold' && <p>This item is awaiting a factual review. No deadline is promised.</p>}
        {['block','correct'].includes(item.action) && <button className="link" disabled={busy}
          onClick={()=>send({kind:'recheck',id:item.id})}>Request a factual review</button>}
        <p className="small">Reference {item.id}</p>
      </li>)}</ol>
    <a className="link" href={doc('/social/moderation/')}>Moderation and reporting ↗</a>
  </details>;
}

function CloseProfile({me}: {me: Member}) {
  const {data,busy,send} = useCommunity();
  const [alias, setAlias] = useState('');
  return <details id="close-profile" className="member-section">
    <summary>Close local profile</summary>
    <p className="member-callout">Closing hides your posts, removes your profile and ends access to this simulation.
      It cannot revoke an earlier CC0 dedication. Local history, moderation reports, rights evidence and settlement records remain.
      This action cannot be undone.</p>
    <p><a className="link" href="/earn#claims">Check claims in Earn</a> before closing.
      For a pending claim, choose <strong>Reconcile batch</strong> first.
      A new profile using the same alias cannot access these awards.</p>
    <label>Enter {me.name} to confirm closure
      <input autoComplete="off" autoCapitalize="none" value={alias} onChange={e => setAlias(e.target.value)}/>
    </label>
    <button className="option" disabled={busy || me.name !== alias} onClick={async () => {
      const result = await send({kind:'deleteAccount',confirm:alias});
      if (result?.closed) location.replace(links.feed());
    }}>{data.more ? 'Continue closing profile' : 'Close profile permanently'}</button>
    {data.more && <p role="status">Some posts remain. Continue to finish closing this profile.</p>}
  </details>;
}

function Personal({me}: {me: Member}) {
  const {data,busy,send} = useCommunity();
  return <>
    <Profile creator={me}/>
    <div className="member-tools">
      <a className="action" href={links.compose()}>Write a post</a>
      <a className="link" href={links.inbox}>{data.unread ? 'Inbox · New' : 'Inbox'}</a>
      <a className="link" href="/earn#score">My score</a>
      <a className="link" href={links.creator(me.id)}>Public view</a>
    </div>
    <p className="small"><Reset now={data.now}/> · {me.bank.length} protected {me.bank.length === 1 ? 'day' : 'days'}</p>
    <div className="member-tools">
      <a className="link" href="#wallet">{me.wallet ? 'Verify wallet' : 'Link wallet'}</a>
      <a className="link" href="#preferences">Preferences</a>
      <button className="link" disabled={busy} onClick={async () => {
        const response = await send({kind:'logout'});
        if (response && !response.me) location.replace(links.feed());
      }}>Sign out</button>
    </div>
    <div className="member-sections">
      <Trust me={me}/>
      <VerifyWallet me={me}/>
      <Preferences me={me}/>
      <Queue/>
      <Controls/>
      <CloseProfile me={me}/>
    </div>
  </>;
}

function Inbox({me}: {me: Member}) {
  const {data,busy,send} = useCommunity();
  return <>
    <p className="kicker">Private · Local preview</p>
    <h1>Inbox<span>.</span></h1>
    <div className="member-tools">
      <a href={links.profile} className="link">My profile</a>
      {data.notices.some(n=>!n.seen) && <button className="option" disabled={busy}
        onClick={() => send({kind:'seen',ids:data.notices.map(n=>n.id)})}>Mark as read</button>}
    </div>
    <Preferences me={me}/>
    {!data.notices.length && <p>You’re up to date. Responses, milestones, results and rewards appear here.</p>}
    <ol className="member-list">{data.notices.map(n => <li key={n.id}>
      <a href={destination(n.target)}>
        <span className="member-event">{!n.seen && <strong>New · </strong>}{n.kind} · {utc(n.at)}</span>
        <bdi>{n.label}</bdi>
      </a>
      <p className="small">In app{Object.entries(n.deliveries).map(([key,v]) =>
        <span key={key}> · {key} {v.status}</span>)}</p>
    </li>)}</ol>
    <div className="member-tools">
      {location.search && <a className="link" href={links.inbox}>Latest notices</a>}
      {data.older && <a className="link" href={links.inbox+'?notice='+data.older}>Older notices →</a>}
    </div>
    <p className="small">Open Earn directly for current deadlines. Never sign or send funds from a notification.</p>
  </>;
}

export function Members() {
  const {data} = useCommunity();
  const {me,creator,owner} = data;
  useEffect(() => {
    const open = () => {
      const item = document.getElementById(location.hash.slice(1));
      if (item instanceof HTMLDetailsElement && item.classList.contains('member-section')) {
        item.open = true;
        item.querySelector('summary')?.focus({preventScroll:true});
        item.scrollIntoView();
      }
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [me?.id]);
  return <div className="member-page" key={me?.id ?? 'guest'}>
    {page === 'wallet' ? <>
      <p className="kicker">Sample wallet explorer · Local simulation</p>
      <h1>Wallet<span>.</span></h1>
      {owner?.wallet ? <>
        <p>Sample ID · 10X-preview-{owner.wallet}</p>
        <a className="link" href={links.creator(owner.id)}>View {owner.name} →</a>
        <FinancialProof creator={owner}/>
      </> : <p>No public association for this sample.</p>}
    </> : page === 'creator' ? creator ? <Profile creator={creator}/> : <>
      <h1>Profile unavailable<span>.</span></h1>
      <a className="link" href={links.feed()}>Back to Social →</a>
      {me && <a className="link" href={links.profile + '#controls'}>Manage blocks</a>}
    </> : !me || page === 'join' ? <Join/> :
      page === 'inbox' ? <Inbox me={me}/> : <Personal me={me}/>}
  </div>;
}
