import {Icon} from './icon';
import {Practice} from './reward-practice';
import {lazy, useEffect, useId, useState} from 'react';
import {Deferred} from './deferred';
import {Claims, PersonalStatus, doc, format, freshnessMs, positive, standard, useFeed, usePortfolio} from './ecosystem';
import {useSnapshotTime, type Release} from './release-data';
import {amountError, poolStats, type Pool} from './participate-data';
import './participate.css';

const MonthlyPools = lazy(() => import('./monthly-pools'));
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export function useLinkedMeme() {
  const {months, releases} = useFeed();
  const id = months && new URLSearchParams(location.search).get('meme');
  return id ? releases.find(r => r.id === id) : undefined;
}

// A fresh portfolio cannot extend an old pool estimate. Unstake reviews
// remain available against a verified position after deposits disappear.
export function useCurrentPool(release?: Release) {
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
      'Withdraw part or all. Accrued rewards stay claimable. A change may affect future discovery. It does not change Earn scores.'}</p>
    <button className="action" disabled>{name} unavailable</button>
    <p className="small">Transactions are unavailable. No tokens will move.</p>
  </div>;
}

// Shared by Stake and individual memes. Only display explicit balances.
export function StakePanel({ticker, embedded = false}: {ticker: string; embedded?: boolean}) {
  const {data, wallet} = usePortfolio();
  const {releases, months} = useFeed();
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
        {months && release?.phase === 'historical' && !positive(position.staked) ?
          <p>No remaining stake in this pool.</p> :
          <ManageStake key={wallet + ':' + ticker + active} ticker={ticker} liquid={position.liquid}
            staked={position.staked} active={active} embedded={embedded}/>}
      </div> : !embedded && (data ? <p>No stake or balance recorded for this meme.</p> :
        months ? <p>Open your wallet view to see stakes and claims.</p> : <PersonalStatus/>)}
      {pool && <PoolStats pool={pool}/>}
    </div>
    {months && release?.phase === 'historical' && <p>New rewards have ended. Existing stakes and earned rewards remain in your balance until withdrawn or claimed.</p>}
    {embedded && <a className="link" href={months && release ? '/stake?meme=' + release.id : '/stake'}>Explore Stake <Icon name="arrow"/></a>}
    {months && release && !embedded && <a className="link" href={'/memes/' + release.id}>View meme <Icon name="arrow"/></a>}
    <a className="link" href={doc('/stake/rates/')}>How rates work <Icon name="external"/></a>
  </article>;
}

function StakeIntro() {
  const {data} = usePortfolio();
  const {months} = useFeed();
  return <section className={'stake-intro' + (data || months ? ' compact-stake' : '') + (months ? ' monthly-stake' : '')}>
    <div>
      <p className="kicker">Token rewards · No lockup</p>
      <h1>Stake<span>.</span></h1>
      <p>Verified stake can affect future discovery, up to 1.25×. It never multiplies Earn scores or staking rewards. <a className="link" href={doc('/social/discovery/')}>How discovery works <Icon name="external"/></a></p>
      <p className="lead">{data ? 'Only stake tokens you’ve claimed. Withdraw any amount.' : months ?
        'Compare pools. Your share depends on the amount staked.' :
        'Stake claimed tokens to share a meme’s rewards. Your share depends on the amount staked. Cards give no boost here.'}</p>
      <a className="link" href={doc('/stake/staking/')}>How staking works <Icon name="external"/></a>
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
          <a className="link" href="/memes">Explore the release <Icon name="arrow"/></a>
        </div>
      </div> :
      <>
        <div className="pool-grid">
          {active.map(r => <article className="box stake-panel" key={r.id}>
            <h3>{'$' + r.ticker}</h3>
            <PoolSummary release={r}/>
            <a className="link" href={'/memes/' + r.id}>View meme <Icon name="arrow"/></a>
          </article>)}
        </div>
        <p className="small">Returns can change as tokens enter and leave a pool. No automatic compounding or assumed APY. <a className="text" href={doc('/stake/rates/')}>APR and APY <Icon name="external"/></a></p>
      </>}
  </section>;
}

export function Stake() {
  const {months} = useFeed();
  return <>
    <StakeIntro/>
    {months ? <Deferred label="monthly pools" blocking><MonthlyPools/></Deferred> : <><StakeDiscovery/><Practice section="stake"/></>}
  </>;
}
