import {lazy, useEffect, useId, useState} from 'react';
import {Deferred} from './deferred';
import {Claims, PersonalStatus, doc, format, freshnessMs, positive, standard, useFeed, usePortfolio} from './ecosystem';
import {useSnapshotTime, type Release} from './release-data';
import {amountError, parseLink, poolStats, type Pool, type Post} from './participate-data';
import './participate.css';

const StakePractice = lazy(() => import('./stake-practice').then(m => ({default: m.StakePractice})));
const ExamplePanel = lazy(() => import('./examples').then(m => ({default: m.ExamplePanel})));

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

// Keep training tools separate from the visitor's session. Preserve older deep links.
function Practice({section}: {section: 'stake' | 'earn'}) {
  const matches = () => location.hash === '#example' ||
    (section === 'stake' && ['#stake-practice', '#vault'].includes(location.hash));
  const [loaded, setLoaded] = useState(matches);
  const [open, setOpen] = useState(matches);
  useEffect(() => {
    function reveal() {
      if (!matches()) return;
      setOpen(true);
      setLoaded(true);
      requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
    }
    window.addEventListener('hashchange', reveal);
    return () => window.removeEventListener('hashchange', reveal);
  }, [section]);
  return <details className="participation-example" id={section + '-example'} open={open}
    onToggle={e => {
      setOpen(e.currentTarget.open);
      if (e.currentTarget.open) setLoaded(true);
    }}>
    <summary>{section === 'stake' ? 'Practice staking and claims' : 'Explore a weekly scorecard'} · Simulation</summary>
    {loaded && <>
      {section === 'stake' && <Deferred label="staking simulator" anchors="stake-practice"><StakePractice/></Deferred>}
      <Deferred label="reward example" anchors="example"><ExamplePanel section={section}/></Deferred>
    </>}
  </details>;
}

// A fresh portfolio cannot extend an old pool estimate. Unstake reviews
// remain available against a verified position after deposits disappear.
function useCurrentPool(release?: Release) {
  const {pools} = useFeed();
  const pool = pools.find(p => p.ticker === release?.ticker);
  const expiry = pool ? Math.min(pool.asOf + freshnessMs, pool.endsAt, release?.validUntil ?? Infinity) : undefined;
  const now = useSnapshotTime(expiry);
  if (!pool || !expiry || !release || release.phase !== 'active' || release.deviations ||
    pool.asOf > now || (release.asOf ?? 0) > now || expiry <= now) return;
  return pool;
}

function PoolSummary({release}: {release: Release}) {
  const pool = useCurrentPool(release);
  return pool ? <PoolStats pool={pool}/> : <p>Pool data and rates unavailable. Reload to check for a current snapshot.</p>;
}

function PoolStats({pool}: {pool: Pool}) {
  const stats = poolStats(pool);
  return <div className="pool-metrics">
    <dl>
      <div><dt>Estimated APR</dt><dd>{stats.apr}</dd></div>
      <div><dt>Time left</dt><dd>{stats.timeLeft}</dd></div>
      <div><dt>Total staked</dt><dd>{format(pool.totalStaked)}</dd></div>
      <div><dt>Supply staked</dt><dd>{stats.supplyShare}</dd></div>
      <div><dt>Est. rewards left</dt><dd>{format(pool.remainingRewards)}</dd></div>
      <div><dt>Est. rate to end</dt><dd>{stats.throughEnd}</dd></div>
    </dl>
    <p className="small">Snapshot {utc(pool.asOf)} · Token amounts in {'$' + pool.ticker}.</p>
    <p className="small">Rates assume an unchanged pool. APR uses 365 days. Rewards stop {utc(pool.endsAt)}.</p>
    <p className="small">Founder stake · {pool.founderStake === undefined ? 'Unconfirmed' : format(pool.founderStake) + ' included in total'}</p>
  </div>;
}

function ManageStake({liquid, staked, ticker, active, embedded}: {
  liquid: string; staked: string; ticker: string; active: boolean; embedded: boolean;
}) {
  const id = useId();
  const [adding, choose] = useState(active && positive(liquid));
  const [value, setValue] = useState('');
  const deposit = active && adding;
  const available = deposit ? liquid : staked;
  const error = amountError(value, available);
  const name = deposit ? 'Stake' : 'Unstake';
  return <div className="manage-stake">
    {!embedded && <dl>
      <div><dt>Liquid</dt><dd>{format(liquid)}</dd></div>
      <div><dt>Staked</dt><dd>{format(staked)}</dd></div>
    </dl>}
    <div className="participation-switch" role="group" aria-label={'Manage $' + ticker}>
      <button aria-pressed={deposit} disabled={!active} onClick={() => {choose(true); setValue('');}}>Stake</button>
      <button aria-pressed={!deposit} onClick={() => {choose(false); setValue('');}}>Unstake</button>
    </div>
    <label htmlFor={id}>{name} amount in {'$' + ticker}</label>
    <div className="stake-amount">
      <input id={id} inputMode="decimal" value={value} maxLength={20} autoComplete="off"
        aria-invalid={!!value && !!error} aria-describedby={id + '-hint'} onChange={e => setValue(e.target.value)}/>
      <button type="button" disabled={!positive(available)}
        onClick={() => setValue(available)}>{deposit ? 'Max' : 'Unstake all'}</button>
    </div>
    <p className="small" role="status" id={id + '-hint'}>{value && error ? error : deposit ?
      'Only claimed tokens in your wallet can be staked. No minimum or lockup.' :
      'Withdraw part or all. Accrued rewards stay claimable. A smaller stake may affect Earn eligibility.'}</p>
    <button className="action" disabled>{name} unavailable</button>
    <p className="small">Preview only. Transactions and network fees are unverified. No tokens will move.</p>
  </div>;
}

// Shared by Stake and individual memes. Only display explicit balances.
export function StakePanel({ticker, embedded = false}: {ticker: string; embedded?: boolean}) {
  const {data, wallet} = usePortfolio();
  const {releases} = useFeed();
  const release = releases.find(r => r.ticker === ticker);
  const pool = useCurrentPool(release);
  const position = data?.positions.find(p => p.ticker === ticker);
  const active = !!pool;
  return <article className={'box stake-panel' + (embedded ? ' embedded' : '')}>
    <p className="kicker">{active ? 'Stake pool' : release?.phase === 'historical' ? 'Reward Period Complete' : 'Stake · Rates unavailable'}</p>
    <h3>{'$' + ticker}</h3>
    <div className="stake-body">
      {position ? <div>
        {!embedded && <Claims position={position} only="stake"/>}
        <ManageStake key={wallet + ':' + ticker + active} ticker={ticker} liquid={position.liquid}
          staked={position.staked} active={active} embedded={embedded}/>
      </div> : !embedded && (data ? <p>No stake or balance recorded for this meme.</p> : <PersonalStatus/>)}
      {pool && <PoolStats pool={pool}/>}
    </div>
    {embedded && <a className="link" href="/stake">Explore Stake →</a>}
    <a className="link" href={doc('/stake/rates/')}>How rates work ↗</a>
  </article>;
}

function StakeIntro() {
  const {data} = usePortfolio();
  return <section className={'stake-intro' + (data ? ' compact-stake' : '')}>
    <div>
      <p className="kicker">Token rewards · No lockup</p>
      <h1>Stake<span>.</span></h1>
      <p className="lead">{data ? 'Only stake tokens you’ve claimed. Withdraw any amount.' : 'Stake claimed tokens to share a meme’s rewards. Your share depends on the amount staked. Cards give no boost here.'}</p>
      <a className="link" href={doc('/stake/staking/')}>How staking works ↗</a>
    </div>
    <svg viewBox="0 0 336 222" aria-hidden="true" focusable="false">
      <g fill="none" stroke="#335344" transform="rotate(-14 168 111)">
        {[0, 1, 2].map(i => <ellipse key={i} cx="168" cy="143" rx={158-i*11} ry={42-i*6}/>)}
      </g>
      <g transform="rotate(12 168 111)" strokeWidth="2">
        {[3, 2, 1, 0].map(i => <g key={i} transform={'translate(168 ' + (52 + 35*i) + ')'} stroke="#00ff66">
          <path d="M-95 0v15a95 33 0 0 0 190 0V0" fill="#032a17"/>
          <ellipse rx="95" ry="33" fill={i === 0 ? '#00ff66' : '#04120a'}/>
        </g>)}
        <ellipse cx="168" cy="52" rx="83" ry="26" stroke="#031409" fill="none"/>
        <text transform="translate(167 67) scale(1.35 .7)" textAnchor="middle" fill="#05180d">10X</text>
      </g>
      <path d="M302 21v28m-14-14h28M32 90v16m-8-8h16" stroke="#ff626e" strokeWidth="3"/>
    </svg>
  </section>;
}

function StakeDiscovery() {
  const {wallet, data} = usePortfolio();
  const {releases} = useFeed();
  const [mine, setMine] = useState(() => location.hash === '#my-stakes');
  useEffect(() => {
    const update = () => {
      if (location.hash === '#my-stakes' || location.hash === '#pools') setMine(location.hash === '#my-stakes');
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const active = releases.filter(r => r.phase === 'active');
  const positions = data?.positions.filter(p => positive(p.staked) || positive(p.stake) ||
    (positive(p.liquid) && active.some(r => r.ticker === p.ticker)));
  const planned = standard.supply * standard.allocation.stake / 100;
  return <section className="stake-discovery" aria-label="Staking">
    <div className="participation-switch" role="group" aria-label="Stake view">
      <button id="pools" aria-pressed={!mine} onClick={() => setMine(false)}>Pools</button>
      <button id="my-stakes" aria-pressed={mine} onClick={() => setMine(true)}>My stakes</button>
    </div>
    {mine ? (!data ? <PersonalStatus/> : positions?.length ?
      <div className="pool-grid">{positions.map(p => <StakePanel key={wallet + ':' + p.ticker} ticker={p.ticker}/>)}</div> :
      <p>No staked balances or staking rewards to show. Check Pools to explore eligible memes.</p>) :
      !active.length ? <div className="stake-wait">
        <div>
          <p className="kicker">Planned per regular release</p>
          <h2>{planned / 1_000_000}M <span>tokens</span></h2>
          <p>{standard.allocation.stake}% of supply released over {standard.rewardMonths} calendar months.</p>
        </div>
        <div>
          <strong>No active pools</strong>
          <p>Compare rates after launch, once stake and reward balances are verified.</p>
          <a className="link" href="/memes">Explore the release →</a>
        </div>
      </div> :
      <>
        <div className="pool-grid">
          {active.map(r => <article className="box stake-panel" key={r.id}>
            <h3>{'$' + r.ticker}</h3>
            <PoolSummary release={r}/>
            <a className="link" href={'/memes/' + r.id}>View meme →</a>
          </article>)}
        </div>
        <p className="small">Returns can change as tokens enter and leave a pool. No automatic compounding or assumed APY. <a className="text" href={doc('/stake/rates/')}>APR and APY ↗</a></p>
      </>}
  </section>;
}

export function Stake() {
  return <>
    <StakeIntro/>
    <StakeDiscovery/>
    <Practice section="stake"/>
  </>;
}

function SubmitPost() {
  const {data, wallet} = usePortfolio();
  const {releases} = useFeed();
  const [value, setValue] = useState('');
  const [chosen, setChosen] = useState('');
  const active = releases.filter(r => r.phase === 'active');
  const submission = data?.submission;
  const selected = active.find(r => r.ticker === chosen) ??
    active.find(r => submission?.eligibleTickers.includes(r.ticker)) ?? active[0];
  const eligible = selected && submission?.eligibleTickers.includes(selected.ticker);
  const post = parseLink(value.trim());
  const target = selected ? '$' + selected.ticker : 'the meme you feature';
  return <section className="box post-check" id="submit">
    <p className="kicker">{selected ? 'Submission preview' : 'Submissions closed'}</p>
    <h2>{selected ? 'Submit your post' : 'Check a post link'}<span>.</span></h2>
    {active.length > 1 && <>
      <label htmlFor="choose-meme">Featured meme</label>
      <select id="choose-meme" value={selected.ticker} onChange={e => setChosen(e.target.value)}>
        {active.map(r => <option key={r.id} value={r.ticker}>{'$' + r.ticker}</option>)}
      </select>
    </>}
    {wallet && !data && <PersonalStatus/>}
    {data && submission && <div className="post-eligibility" aria-live="polite">
      <strong className={eligible ? 'met' : ''}>{eligible ? 'Eligible stake' : selected ? 'Eligibility unconfirmed' : 'No active competition'}</strong>
      <strong>{data.highestLevel || 1}X multiplier</strong>
      <span>{!selected ? 'Daily entries closed' : !submission.available ? 'No submission available today' :
        eligible ? 'One submission available today' : 'Stake requirement unverified'}</span>
    </div>}
    <p>Keep at least {'US$' + standard.earn.stakeUsd} staked in {target} at submission and settlement.</p>
    <label htmlFor="post-url">X or Farcaster post URL</label>
    <input id="post-url" inputMode="url" autoCapitalize="off" autoComplete="off" spellCheck={false}
      placeholder="Paste a public post link" value={value} maxLength={2048}
      aria-describedby="post-hint" aria-invalid={!!value && !post}
      onChange={e => setValue(e.target.value)}/>
    <p className="small" role="status" id="post-hint">
      {!value ? 'Link format only. Nothing is sent or saved.' : !post ?
        'Use a shared X or Farcaster post link. Profiles and feeds aren’t supported.' :
        post.platform + ' link recognized. Ownership and content are unverified. Nothing was submitted.'}
    </p>
    {selected && <button className="action" disabled>Submit unavailable</button>}
    <p className="small">Platform permissions are pending. No live contest or paid posts.</p>
    <a className="link" href={doc('/earn/eligibility/')}>Check the requirements ↗</a>
  </section>;
}

function MyEntries() {
  const {data} = usePortfolio();
  if (!data) return null;
  const {submission} = data;
  const awards = data.positions.filter(p => positive(p.earn));
  return <section className="entry-summary" aria-label="My Earn activity">
    <p className="kicker">My Earn activity</p>
    <dl>
      <div><dt>Latest entry</dt><dd>{submission.status}</dd></div>
      <div><dt>Raw score</dt><dd>{submission.score === null ? 'Unavailable' : submission.score + ' / 100'}</dd></div>
      <div><dt>Rank</dt><dd>{submission.rank === null ? 'Unranked' : '#' + submission.rank}</dd></div>
    </dl>
    {awards.length ? awards.map(p => <Claims key={p.ticker} position={p} only="earn"/>) :
      <p className="small">No claimable Earn rewards in this snapshot.</p>}
  </section>;
}

function CreatorRow({post}: {post: Post}) {
  const link = parseLink(post.url);
  return <li className="creator-row">
    <strong>#{post.rank}</strong>
    <div>
      <bdi>{post.author}</bdi>
      <p dir="auto">{post.excerpt}</p>
      <span>{'$' + post.ticker} · {post.score}/100 raw · {post.settled ? 'Settled' : 'Provisional'}</span>
    </div>
    {link && <a className="link" href={link.href} target="_blank" rel="noopener noreferrer nofollow ugc">View on {link.platform} ↗</a>}
  </li>;
}

function WeeklyBoard() {
  const {posts} = useFeed();
  const weeks = [...new Set(posts.map(p => p.week))].sort().reverse();
  const [week, setWeek] = useState('');
  const current = weeks.includes(week) ? week : weeks[0];
  const entries = posts.filter(p => p.week === current).sort((a, b) => a.rank - b.rank);
  return <section id="weekly" className="weekly-board">
    <div>
      <p className="kicker">Community competition</p>
      <h2>Weekly results<span>.</span></h2>
      {!entries.length ? <>
        <p>No ranked posts yet. Discover creators here after the first weekly review.</p>
        <a className="link" href={doc('/earn/rewards/')}>How weekly rewards work ↗</a>
      </> : <>
        <label htmlFor="week">Week starting · UTC</label>
        <select id="week" value={current} onChange={e => setWeek(e.target.value)}>
          {weeks.map(w => <option key={w} value={w}>{w}</option>)}
        </select>
        <ol>{entries.map(post => <CreatorRow post={post} key={post.rank}/>)}</ol>
      </>}
    </div>
    <div className="rubric">
      <p className="kicker">Planned scoring · 100 points</p>
      <dl>
        <div><dt>Originality</dt><dd>35</dd></div>
        <div><dt>Relevance</dt><dd>25</dd></div>
        <div><dt>Community value</dt><dd>25</dd></div>
        <div><dt>Organic impact</dt><dd>15</dd></div>
      </dl>
      <p className="small">The initial minimum is {standard.earn.quality}/100 before applying your highest active Card at entry. The plan starts with {standard.earn.rankingInfluence * 100}% Card influence on ranking. Check each week’s published rules.</p>
      <a className="link" href={doc('/earn/scoring/')}>How scoring works ↗</a>
    </div>
  </section>;
}

export function Earn() {
  const {wallet, data} = usePortfolio();
  return <>
    <section className={'split earn-intro' + (data ? ' with-entries' : '')}>
      <div>
        <p className="kicker">Weekly creator rewards</p>
        <h1>Earn <span>or burn.</span></h1>
        {!data && <p className="lead">Up to {standard.earn.winners} original posts about 10X memes could share weekly rewards. Any unused tokens would be burned.</p>}
        <p>One entry per wallet per UTC day across all memes. Posts mature for 48 hours.</p>
        {!data && <a className="link" href="/stake">Explore Stake →</a>}
      </div>
      <SubmitPost key={wallet}/>
      <MyEntries/>
    </section>
    <WeeklyBoard/>
    <Practice section="earn"/>
  </>;
}
