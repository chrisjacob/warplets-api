import {Icon} from './icon';
import {Avatar} from './avatar';
import {useEffect, useRef, useState} from 'react';
import type {Placing, Score} from '../../studio/community/earn.mjs';
import type {Award, Outage, Quote} from '../../studio/community/claims.mjs';
import config from '../../studio/community-v2.json';
import {links} from './community-links';
import {doc} from './guide';
import './results.css';

export type Act = (input: Record<string, unknown>) => Promise<void>;
export type BoardRow = Placing & {name: string; text: string; avatar?: number | null};
export type ResultsData = {
  now: number;
  me: {id: string; name: string; avatar?: number | null; wallet: string | null; linked?: number | null; recovered?: number | null} | null;
  board: BoardRow[];
  daily: BoardRow[];
  mine: {id: string; text: string; submittedAt: number; score: Score; card?: string | null}[];
  awards: (Award & {reported?: boolean})[];
  outages: Outage[];
  quote: (Quote & {id: string}) | null;
};
type Props = {data: ResultsData; act: Act};
const {earn} = config;
const compose = () => links.compose(new URLSearchParams(location.search).get('meme')?.toLowerCase());
const day = 86_400_000;
const date = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const number = (units: string) => BigInt(units).toLocaleString('en-US');
const token = (id: string) => '$' + id.toUpperCase();
const excerpt = (text: string) => Array.from(text).slice(0, 105).join('') + (text.length > 105 ? '…' : '');
const labels = [
  ['Relevance', 'relevance'], ['Originality', 'originality'], ['Community value', 'value'],
  ['Likes', 'likes'], ['Like rate', 'rate'], ['Responses', 'responses']
] as const;

function Trophy() {
  return <svg className="earn-trophy" viewBox="0 0 300 224" aria-hidden="true" focusable="false">
    <g fill="none" stroke="#225b3c" transform="rotate(-20 150 120)">
      {[1,2,3].map(i => <ellipse key={i} cx="150" cy="120" rx={90+i*18} ry={27+i*10}/>)}
    </g>
    <g transform="rotate(8 150 110)" stroke="#00ff66" strokeWidth="3.5" strokeLinejoin="round">
      <path d="M95 54H58q0 64 62 65m85-65h37q0 64-62 65" strokeWidth="9" fill="none"/>
      <path d="M140 122h20q0 42 22 46v9h-64v-9q22-4 22-46" fill="#085628"/>
      <path d="M90 40h120q0 100-60 100T90 40" fill="#052f18"/>
      <path d="M90 40q0 100 60 100q-38-12-38-100" fill="#0a7538" stroke="none"/>
      <path d="M85 34h130v12H85zM108 170h84l8 19H100z" fill="#00ff66"/>
      <path d="M99 189h102v8H99z" fill="#085628"/>
      <text x="148" y="109" textAnchor="middle" fill="#00ff66" stroke="none">{earn.winners}</text>
    </g>
    <path d="M52 4v26M39 17h26m171 143v32m-16-16h32M38 136v20m-10-10h20" stroke="#ff6269" strokeWidth="4"/>
    <path d="M243 15v18m-9-9h18M70 166v17m-8-9h16" stroke="#00ff66" strokeWidth="3"/>
  </svg>;
}

function Breakdown({score}: {score?: Score}) {
  return <dl className="earn-bars">
    {labels.map(([label, field], i) => <div key={field}>
      <dt>{label}</dt>
      <dd>{score && score[field] + ' / '}{earn.weights[i]}</dd>
      <span aria-hidden="true" style={{width: (score ? score[field] / earn.weights[i] : earn.weights[i] / 30) * 100 + '%'}}/>
    </div>)}
  </dl>;
}

function Rules() {
  return <section className="earn-rules" id="rules" tabIndex={-1}>
    <h2>How it works<span>.</span></h2>
    <p>Each post gets {earn.hours} hours. It needs at least {earn.quality} of 70 content points to qualify.
      Content points reflect relevance, originality and community value.</p>
    <Breakdown/>
    <details>
      <summary>Which interactions count?</summary>
      <p>Additional legitimate Likes have diminishing returns. The rate uses up to {earn.viewers} distinct
        signed-in viewers, with less weight for smaller audiences. Each creator who makes a meaningful response
        adds one point, up to five. Self-activity, manipulation and external metrics add nothing.</p>
      <a className="link" href={doc('/earn/scoring/')}>Scoring guide <Icon name="external"/></a>
    </details>
    <details>
      <summary>Rank, points and Cards</summary>
      <p>Your best eligible raw score sets your rank. Ties favour higher content quality, then
        originality, then the earlier post. Post IDs resolve exact ties.</p>
      <p>Each post earns its raw score times the highest eligible active Card Level frozen at submission.
        The default is 1X. Only your best points result counts.</p>
      <p>For example, 80 at 10X and 95 at 1X give a rank score of 95 and 800 points.
        Removing either post before settlement changes the result.</p>
      <a className="link" href={doc('/earn/multipliers/')}>Card rules <Icon name="external"/></a>
    </details>
    <details>
      <summary>How winners share each budget</summary>
      <p>The weekly Top {earn.winners} share each emitting token’s budget. Divide your winning points by
        all winning points or {earn.pointsFloor.toLocaleString('en-US')}, whichever is larger. Your share
        uses that fraction of each budget. Amounts round down to the smallest token unit.</p>
      <p>Unused units burn at settlement. Unclaimed awards go to Treasury at expiry. No new post restarts an old budget.</p>
      <a className="link" href={doc('/earn/rewards/')}>Weekly rewards <Icon name="external"/></a>
    </details>
  </section>;
}

function Rankings({data}: {data: ResultsData}) {
  const [daily, showDaily] = useState(false);
  const [limit, setLimit] = useState(10);
  const rows = (daily ? data.daily : data.board).slice(0, earn.winners);
  const from = data.now - ((new Date(data.now).getUTCDay() + 6) % 7) * day;
  return <section id="weekly" className="earn-board" tabIndex={-1}>
    <div className="earn-row">
      <h2>{daily ? 'Daily picks' : 'Rankings'}<span>.</span></h2>
      <div className="earn-switch" role="group" aria-label="Ranking period">
        <button aria-pressed={!daily} onClick={() => {showDaily(false); setLimit(10);}}>Weekly</button>
        <button aria-pressed={daily} onClick={() => {showDaily(true); setLimit(10);}}>Daily</button>
      </div>
    </div>
    <p role="status">{daily ? date(data.now) + ' UTC · Recognition only' :
      date(from) + ' – ' + date(from + 6 * day) + ' UTC'} · Provisional</p>
    {rows.length ? <>
      <ol>
        {rows.slice(0, limit).map(r => <li key={r.creatorId} data-self={data.me?.id === r.creatorId}>
          <span className="earn-rank">#{r.rank}</span>
          <div>
            <a className="earn-name" href={links.creator(r.creatorId)}>
              <Avatar person={{id:r.creatorId, name:r.name, avatar:r.avatar}}/>
              <span><bdi>{r.name}</bdi>{r.creatorId === data.me?.id ? ' · You' : ''}</span>
            </a>
            <a className="earn-post" href={links.post(r.rankPostId)} dir="auto">{excerpt(r.text)}</a>
          </div>
          <div className="earn-result">
            <strong>{r.rankScore}<small> / 100</small></strong>
            {!daily && <a href={links.post(r.pointsPostId)} aria-label={r.name + ' · ' + r.points + ' points post'}>
              {r.points} pts</a>}
          </div>
        </li>)}
      </ol>
      {rows.length > limit && <button className="option" onClick={() => setLimit(limit + 10)}>
        More creators · {rows.length - limit} left</button>}
    </> : <p>No qualifying posts yet. <a className="text" href={compose()}>Write a post</a></p>}
    <p className="small">One place per creator. Weekly results settle after the last {earn.hours}-hour window
      and integrity checks. A post on any past Meme can qualify.</p>
  </section>;
}

function Personal({data}: {data: ResultsData}) {
  const me = data.me;
  const row = data.board.find(r => r.creatorId === me?.id);
  const target=location.hash.startsWith('#score-')?location.hash.slice(7):'';
  return <section id="score" className="earn-personal" tabIndex={-1}>
    <div className="earn-row">
      <div>
        <p className="kicker">Private breakdown</p>
        <h2>My score<span>.</span></h2>
      </div>
      {me && <a className="earn-name" href={links.profile}><Avatar person={me}/><bdi>{me.name}</bdi></a>}
    </div>
    {!me ? <p><a className="text" href={links.join('/earn'+(location.hash.startsWith('#score-')?location.hash:'#score'))}>Sign in or create a profile</a> to see your scores.
      You can compete without linking a wallet.</p> : <>
      {row && <div className="earn-row earn-summary">
        <strong>#{row.rank} this week</strong>
        <a href={links.post(row.rankPostId)}>Best score · {row.raw}/100</a>
        <a href={links.post(row.pointsPostId)}>Best points · {row.pointsRaw} × {row.level} = {row.points}</a>
      </div>}
      {target&&!data.mine.some(item=>item.id===target)&&<p role="status">This score is unavailable to this profile. <a className="text" href={links.profile}>Check your profile</a></p>}
      {!data.mine.length && <p>Your scores will appear here after you publish on <a className="text" href={links.feed()}>Social</a>.</p>}
      {data.mine.map(({id, submittedAt, score, text, card}) =>
        <div className="personal-result" key={id}>
        <details id={'score-' + id}>
          <summary>
            <span>{score.eligible ? score.raw + '/100 · ' + score.points + ' pts' : score.reason}</span>
            <bdi>{excerpt(text)}</bdi>
          </summary>
          <div className="earn-score">
            <div>
              <p>{utc(submittedAt)} · {score.reason==='Awaiting assessment'?'Under review. Your score is pending.':
                score.mature?'Window closed. Final weekly results follow integrity checks.':'Provisional until ' + utc(score.closesAt)}</p>
              <p>Content {score.ai}/70 · Engagement {score.raw - score.ai}/30</p>
              <p>{score.eligible ?
                (score.raw + ' × ' + score.level + ' = ' + score.points + ' points. ') : score.reason + '. '}
                {card ? 'Card at submission · ' + card : score.level === 1 && card === null ?
                  'Default 1X. No eligible Card used.' : 'Level frozen at submission.'}</p>
              <p className="small">{score.eligibleLikes} eligible Likes · {score.sampleLikes} from {score.viewers} viewers counted</p>
            </div>
            <Breakdown score={score}/>
          </div>
        </details>
        <a className="link" href={links.post(id)} aria-describedby={'score-'+id}>Read post <Icon name="arrow"/></a>
        </div>)}
    </>}
  </section>;
}

type ReviewQuote = NonNullable<ResultsData['quote']>;
type Run = (input: Record<string, unknown>) => void;
const allocation = (values: Record<string,string>) => Object.entries(values)
  .map(([id, units]) => number(units) + ' ' + token(id)).join(' · ');

function Review({quote, busy, canClaim, run, cancel, now}: {
  quote: ReviewQuote; busy: boolean; canClaim: boolean; run: Run; cancel: () => void; now: number
}) {
  const [expired, setExpired] = useState(quote.validUntil <= now);
  const [index, choose] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const batch = quote.batches[index];
  const claim = (outcome: 'confirmed' | 'failed' | 'pending') =>
    run({kind: 'claim', quoteId: quote.id, index, outcome});
  useEffect(() => {
    heading.current?.focus();
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, quote.validUntil - now));
    return () => window.clearTimeout(timer);
  }, [quote.validUntil, now]);
  return <div className="earn-quote">
    <h3 ref={heading} tabIndex={-1}>Review claim</h3>
    <p>No signature or transfer. Destination <strong>{quote.wallet}</strong>.
      Approval binds these awards to this wallet even if a batch fails.</p>
    <p><strong>{allocation(quote.totals)}</strong> in token base units.</p>
    <p>{quote.batches.length === 1 ? 'All selected awards fit in one batch.' :
      'The selection needs ' + quote.batches.length + ' smaller transactions. Approve each batch separately in deadline order.'}
      {' '}Each batch succeeds or fails as a whole.</p>
    <dl>
      <div><dt>Total network fees</dt><dd>{number(quote.networkFee)} lamports</dd></div>
      <div><dt>Total account funding</dt><dd>{number(quote.accountFunding)} lamports</dd></div>
    </dl>
    <p>You cover both costs. They can exceed the award value. A failed transaction may still cost a network fee.</p>
    {quote.batches.length > 1 && <label>Review a batch
      <select value={index} onChange={e => choose(Number(e.target.value))}>
        {quote.batches.map((item, i) => <option key={i} value={i}>Batch {i+1} · {item.lines.length} awards</option>)}
      </select>
    </label>}
    <div className="earn-batch">
      <strong>Batch {index + 1} · {allocation(batch.totals)}</strong>
      <p>Network fee {number(batch.networkFee)} lamports · Account funding {number(batch.accountFunding)} lamports</p>
      <p>New token accounts · {batch.newAccounts.map(token).join(', ') || 'None'}</p>
      <ul>{batch.lines.map(a => <li key={a.id}>{number(a.units)} {token(a.token)} · Week of {date(a.week)}
        <br/>Claim before {utc(a.deadline)}</li>)}</ul>
    </div>
    {!canClaim && <p><a href={links.profile + '#wallet'} className="text">Verify the wallet</a> before approving.</p>}
    <p role="status">{expired ? 'Quote expired. Review a fresh quote to continue.' :
      'Quote valid until ' + utc(quote.validUntil) + '. Costs and batch sizes are examples.'}</p>
    {index > 0 && <p>Start with the earliest expiry. To claim a different group first, change your selection.</p>}
    <div className="earn-tools">
      <button className="action" disabled={busy || !canClaim || expired || index !== 0}
        onClick={() => claim('confirmed')}>Confirm example claim</button>
      <button className="link" disabled={busy} onClick={cancel}>Cancel review</button>
    </div>
    <details>
      <summary>Interrupted claims</summary>
      <p>Keep the result pending until you reconcile, or let the batch fail and get a new quote.</p>
      <div className="earn-tools">
        <button className="option" disabled={busy || !canClaim || expired || index !== 0} onClick={() => claim('pending')}>Leave pending</button>
        <button className="option" disabled={busy || !canClaim || expired || index !== 0} onClick={() => claim('failed')}>Mark as failed</button>
      </div>
    </details>
  </div>;
}

function deadlineText(a: Award, now: number) {
  if (a.status === 'expired') return 'Expired · Sent to Treasury';
  if (a.status === 'claimed') return 'Confirmed · ' + a.wallet;
  if (a.status === 'pending') return 'Pending · ' + a.wallet;
  if (a.deadline <= now) return 'Deadline reached · Review pending';
  return (a.attempt ? 'Failed · Still unclaimed' : 'Unclaimed') +
    (a.deadline - now <= 7 * day ? ' · Expires within 7 days' : '');
}

function Awards({data, act}: Props) {
  const {me, now, outages, quote} = data;
  const [ids, select] = useState<string[]>([]);
  const [filter, change] = useState('');
  const [limit, setLimit] = useState(10);
  const [busy, wait] = useState(false);
  const [cancelled, dismiss] = useState('');
  const [history, showHistory] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const wallet = me?.wallet;
  const [expiredProof, expire] = useState<number | null>(null);
  const linked = me?.linked ?? null;
  const proof = linked !== null && linked !== expiredProof && linked > (me?.recovered ?? 0)
    && now >= linked && now - linked < 300_000;
  useEffect(() => {
    if (linked == null || !proof) return;
    const timer = window.setTimeout(() => expire(linked), linked + 300_000 - now);
    return () => window.clearTimeout(timer);
  }, [linked,proof,now]);
  const awards = data.awards.filter(a => a.creatorId === me?.id).sort((a,b) => a.deadline - b.deadline);
  const available = (a: Award) => a.status === 'unclaimed' && a.deadline > now &&
    (!a.wallet || a.wallet === wallet) && !outages.some(o => (!o.token || o.token === a.token) && o.from <= now && now < o.to);
  const pending = [...new Set(awards.flatMap(a => a.status === 'pending' && a.attempt ? [a.attempt] : []))];
  const filtered = awards.filter(a => (!filter || a.token === filter) && (history ?
    (a.status === 'claimed' || a.status === 'expired') : (a.status === 'pending' || a.status === 'unclaimed')));
  if (history) filtered.sort((a,b) => Number(a.status === 'expired') - Number(b.status === 'expired') || b.deadline - a.deadline);
  const eligible = filtered.filter(available).map(a => a.id);
  const chosen = eligible.filter(id => ids.includes(id));
  const reviewed = quote?.batches.flatMap(b => b.ids) ?? [];
  const active = !!quote && quote.creatorId === me?.id && quote.wallet === wallet && quote.network === 'simulation'
    && cancelled !== quote.id && chosen.length > 0 && reviewed.length === chosen.length && chosen.every(id => reviewed.includes(id));
  // No selection, confirmation state or quote can be carried to another profile.
  function reset(next: string[] = []) {
    dismiss(quote?.id ?? '');
    select(next);
  }
  async function run(input: Record<string, unknown>) {
    if (busy) return;
    wait(true);
    try {
      await act(input);
      if (input.kind === 'claim') {
        reset(chosen.filter(id => !quote?.batches[0].ids.includes(id)));
        requestAnimationFrame(() => document.getElementById('claims')?.focus());
      }
    } finally { wait(false); }
  }
  return <section className="earn-awards" id="claims" tabIndex={-1}>
    <p className="kicker">Claims</p>
    <h2>Reward history<span>.</span></h2>
    <p>Each award expires {earn.expiryDays} days after its own settlement. Combining awards keeps every deadline.
      Unclaimed awards then go to Treasury.</p>
    {!me ? <a className="link" href={links.join('/earn#claims')}>Sign in to see awards <Icon name="arrow"/></a> :
      !awards.length ? <>
        <p>No settled awards yet. Explore an example to see how fees and deadlines work.</p>
        <button className="option" disabled={busy} onClick={() => run({kind: 'rehearse'})}>Explore award history</button>
      </> : <>
        <p className="small">Example awards in token base units. Fees are in lamports. All dates use UTC.</p>
        {pending.map(id => <div className="earn-pending" key={id}>
          <p>Batch {id} is pending. Check the outcome before trying again.</p>
          <button className="option" disabled={busy} onClick={() => run({kind: 'resolve', batch: id})}>Reconcile batch</button>
        </div>)}
        <div className="earn-row">
          <div role="group" aria-label="Award status" className="earn-switch">
            <button aria-pressed={!history} onClick={() => {showHistory(false); reset(); setLimit(10);}}>Open</button>
            <button aria-pressed={history} onClick={() => {showHistory(true); reset(); setLimit(10);}}>Past</button>
          </div>
          <select aria-label="Filter by token" value={filter} onChange={e => {change(e.target.value); reset(); setLimit(10);}}>
            <option value="">All tokens</option>
            {[...new Set(awards.map(a => a.token))].map(id => <option value={id} key={id}>{token(id)}</option>)}
          </select>
          {!history && eligible.length > 0 && <button className="link" disabled={busy}
            onClick={() => reset(chosen.length === eligible.length ? [] : eligible)}>
            {chosen.length === eligible.length ? 'Clear selection' : 'Select all · ' + eligible.length}
          </button>}
        </div>
        {filtered.length === 0 && <p>No {history ? 'past' : 'open'} awards in this view.</p>}
        <ul className="earn-lines">
          {filtered.slice(0,limit).map(a => <li key={a.id}>
            <label>
              {!history && <input type="checkbox" checked={chosen.includes(a.id)}
                disabled={!available(a) || busy} onChange={e => reset(e.target.checked ? [...chosen,a.id] : chosen.filter(id => id !== a.id))}/>}
              <span><strong>{number(a.units)} {token(a.token)}</strong><br/>Week of {date(a.week)}</span>
              <span>{deadlineText(a, now)}<br/>Deadline {utc(a.deadline)}</span>
            </label>
            <p>Settled {utc(a.settledAt)}
              {a.wallet && a.status === 'unclaimed' && ' · Bound to ' + a.wallet}
              {a.status === 'unclaimed' && a.deadline > now && !available(a) && ' · Currently unavailable'}</p>
            <details>
              <summary>{a.incidents.length ? 'Deadline extended by ' +
                (a.deadline - a.originalDeadline) / 3600000 + ' hours' : 'Review deadline'}</summary>
              <p>Original deadline {utc(a.originalDeadline)}. Overlapping platform outages count once.</p>
              {outages.filter(o => a.incidents.includes(o.id)).map(o =>
                <p key={o.id}>{o.id} · {utc(o.from)} to {utc(o.to)}</p>)}
              {a.reported ? <p role="status">Deadline review requested. <a className="text" href={links.profile + '#queue'}>View report</a></p> :
                <button className="link" disabled={busy} onClick={() => run({kind:'claimIssue',id:a.id})}>
                  Request deadline review</button>}
              <p>Requesting a review leaves the deadline unchanged. <a className="text" href={doc('/safety/support/')}>Support guide <Icon name="external"/></a></p>
            </details>
          </li>)}
        </ul>
        {filtered.length > limit && <button className="option" onClick={() => setLimit(limit + 10)}>
          More awards · {filtered.length - limit} left</button>}
        {!history && <>
          {(!wallet || !proof) && <p>
            <a className="text" href={links.profile + '#wallet'}>{wallet ? 'Verify your wallet again' : 'Link a wallet'}</a>
            {' '}before approval. Proof must be less than five minutes old and newer than any profile recovery.
          </p>}
          <div className="earn-tools">
            <button ref={reviewButton} className="action" disabled={!chosen.length || !wallet || busy || !!pending.length}
              onClick={() => run({kind: 'quote', ids: chosen})}>Review costs · {chosen.length}</button>
            <a className="link" href={doc('/earn/claims/')}>Claim guide <Icon name="external"/></a>
          </div>
          {active && <Review key={quote.id} quote={quote} busy={busy} canClaim={proof} now={now}
            run={run} cancel={() => {dismiss(quote.id); reviewButton.current?.focus();}}/>}
        </>}
      </>}
  </section>;
}

export function Results({data, act}: Props) {
  const {me} = data;
  const row = data.board.find(r => r.creatorId === me?.id);
  const expiring=me?data.awards.filter(a=>a.creatorId===me.id&&a.status==='unclaimed'&&a.deadline>data.now&&
    a.deadline-data.now<=7*day).sort((a,b)=>a.deadline-b.deadline):[];
  useEffect(() => {
    function reveal() {
      const hash = location.hash.slice(1);
      if (!['submit','weekly','rules','score','claims','example'].includes(hash) && !hash.startsWith('score-')) return;
      const node = document.getElementById(hash)??(hash.startsWith('score-')?document.getElementById('score'):null);
      if (!node) return;
      if (node instanceof HTMLDetailsElement) node.open = true;
      const target = node instanceof HTMLDetailsElement ? node.querySelector('summary') : node;
      target?.focus({preventScroll:true});
      node.scrollIntoView();
    }
    reveal();
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [me?.id]);
  return <div className="earn-results">
    <section className="earn-opening" id="submit" tabIndex={-1}>
      <div>
        <p className="kicker"><span className="dot"/>Creator rewards</p>
        <h1>Earn<span>.</span></h1>
        <p className="lead">Create great content. Reach the Top {earn.winners}. Multiply your winning points with Cards.</p>
        <p>Eligible posts and responses enter automatically. No wallet, stake or external sharing required.</p>
        {!!expiring.length&&<p><a className="text" href="#claims">{expiring.length===1?'1 award expires':expiring.length+' awards expire'} within 7 days.
          First deadline {utc(expiring[0].deadline)} <Icon name="down"/></a></p>}
        <div className="earn-tools">
          <a className="action" href={compose()}>Write a post <span aria-hidden="true"><Icon name="arrow"/></span></a>
          <a className="link" href="#score">My score <Icon name="down"/></a>
          <a className="link" href="#claims">Claims <Icon name="down"/></a>
        </div>
      </div>
      <div className="earn-showcase">
        <Trophy/>
        <div>
          <p className="kicker">{row ? 'My weekly rank' : 'Weekly rewards'}</p>
          <strong>{row ? '#' + row.rank : 'Top ' + earn.winners}</strong>
          <p>{row ? row.raw + '/100 · ' + row.points + ' points' : 'Monday to Sunday · UTC'}</p>
          <a className="link" href="#weekly">View results <Icon name="down"/></a>
        </div>
      </div>
    </section>
    <div className="earn-columns">
      <Rankings data={data}/>
      <Rules/>
    </div>
    <Personal key={me?.id ?? 'visitor'} data={data}/>
    <Awards key={JSON.stringify([me?.id,me?.wallet])} data={data} act={act}/>
  </div>;
}
