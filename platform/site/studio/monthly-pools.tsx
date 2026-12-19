import {Icon} from './icon';
import {useEffect, useRef, useState} from 'react';
import {format, positive, useFeed, usePortfolio, doc} from './ecosystem';
import {links} from './community-links';
import type {Release} from './release-data';
import {poolStats} from './participate-data';
import {StakePanel, useCurrentPool} from './participate';
import {useLinkedMeme} from './reward-practice';
import {SeriesArt} from './series-art';
import './monthly-pools.css';

const month = (ms: number) => new Date(ms).toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'});
type PoolView = 'active' | 'historical' | 'mine';

// A compact comparison keeps the rate beside its actual remaining period.
// Only the selected row mounts the existing claim and position controls.
function PoolRow({release, mine, open, toggle}: {
  release: Release; mine: boolean; open: boolean; toggle: () => void;
}) {
  const {data} = usePortfolio();
  const {pools} = useFeed();
  const pool = useCurrentPool(release);
  const stats = pool && poolStats(pool);
  const position = data?.positions.find(p => p.ticker === release.ticker);
  const ended = release.phase === 'historical';
  const endDate = pools.find(p => p.ticker === release.ticker)?.endsAt;
  const id = 'pool-' + release.id;
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) {
      trigger.current?.focus({preventScroll: true});
      document.getElementById(id)?.scrollIntoView({block: 'start'});
    }
  }, [open, id]);
  return <div className="pool-record" id={id}>
    <button ref={trigger} aria-expanded={open}
      aria-controls={id + '-details'} onClick={toggle} className="pool-list-row">
      <span className="pool-name">
        <SeriesArt release={release} className="pool-art"/>
        <span><b>{'$' + release.ticker}</b><small>{release.activatedAt && month(release.activatedAt)}</small></span>
      </span>
      {mine && position ? <>
        <span><b>{format(position.staked)}</b><small>Staked</small></span>
        <span><b className="pool-highlight">{format(position.stake)}</b><small>Claimable</small></span>
      </> : ended ? <span className="pool-finish"><b>Rewards ended</b><small>{endDate && month(endDate)}</small></span> : <>
        <span className="pool-total"><b>{pool ? format(pool.totalStaked) : '—'}</b>
          <small>{stats ? stats.supplyShare + ' of supply' : 'Unavailable'}</small></span>
        <span><b className="pool-highlight">{stats?.apr ?? 'Unavailable'}</b><small>Est. APR</small></span>
      </>}
      {(!ended || mine) && <span><b>{ended ? 'Complete' : stats?.timeLeft ?? 'Unknown'}</b>
        <small>{ended ? 'Rewards' : 'Time left'}</small></span>}
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path d="m3 6 6 6 6-6" stroke="currentColor" strokeWidth="2"/>
      </svg>
    </button>
    <div id={id + '-details'} hidden={!open}>{open && <StakePanel ticker={release.ticker}/>}</div>
  </div>;
}

export default function MonthlyPools() {
  const {releases} = useFeed();
  const {data} = usePortfolio();
  const linked = useLinkedMeme();
  const [view, setView] = useState<PoolView>(() => location.hash === '#my-stakes' ? 'mine' :
    location.hash === '#past-pools' || linked?.phase === 'historical' ? 'historical' : 'active');
  const [selected, select] = useState(linked?.id);
  const staked = new Set(data?.positions.filter(p => positive(p.staked) || positive(p.stake)).map(p => p.ticker));
  const pools = {
    active: releases.filter(r => r.phase === 'active'),
    historical: releases.filter(r => r.phase === 'historical'),
    mine: releases.filter(r => staked.has(r.ticker)),
  };
  function switchView(next: PoolView, id?: string) {
    setView(next);
    select(id);
    const hash = next === 'mine' ? '#my-stakes' : next === 'historical' ? '#past-pools' : '';
    history.replaceState(history.state, '', '/stake' + (id ? '?meme=' + id : '') + hash);
  }
  useEffect(() => {
    function onHashChange() {
      if (location.hash === '#my-stakes') switchView('mine');
      if (location.hash === '#pools') switchView('active');
      if (location.hash === '#past-pools') switchView('historical');
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  return <section className={'stake-discovery monthly-pools pools-' + view} aria-label="Staking">
    <div className="participation-switch" role="group" aria-label="Stake view">
      <button id="pools" aria-pressed={view === 'active'} onClick={() => switchView('active')}>Active · {pools.active.length}</button>
      <button id="past-pools" aria-pressed={view === 'historical'} onClick={() => switchView('historical')}>Past · {pools.historical.length}</button>
      <button id="my-stakes" aria-pressed={view === 'mine'} onClick={() => switchView('mine')}>My stakes</button>
    </div>
    <p className="small" role="status">{view === 'active' ? 'Estimated APR assumes 365 days at the current rate. Rewards stop when each pool ends. No automatic compounding.' :
      view === 'historical' ? 'Reward periods are complete. Open a pool to check a past stake or claim.' :
      !data ? 'Open your wallet view to see stakes and rewards.' :
      !pools.mine.length ? 'No stakes or staking rewards in this snapshot.' :
      'Each amount uses its own Meme’s token. Open a position to review rewards or withdraw part or all of your stake.'}</p>
    {pools[view].map(r => <PoolRow key={r.id} release={r} mine={view === 'mine'} open={selected === r.id}
      toggle={() => switchView(view, selected === r.id ? undefined : r.id)}/>)}
    {view === 'active' && <a className="link" href={doc('/stake/rates/')}>APR and APY <Icon name="external"/></a>}
    <details>
      <summary>How does Stake affect Social?</summary>
      <p>Pool rewards depend on your share of that pool. Cards and referrals give no boost.
        Withdraw part or all at any time. Exiting doesn’t change rewards already earned.</p>
      <p>If no one is staked, the 10X Treasury receives only the rewards for that empty interval.
        Holding, burning or selling those units requires a separate decision.</p>
      <p>For You can use verified stake across active releases, valued with each token’s shared seven-day
        time-weighted USD price. Without verified prices, dollar value is unavailable
        and discovery stays at the ordinary 1.00× weight.</p>
      <p>Changes affect future recommendations. They don’t change points, guarantee views or block withdrawals.
        Trust considers sustained staking separately.</p>
      <a className="link" href={links.profile}>View profile and Trust <Icon name="arrow"/></a>
    </details>
  </section>;
}
