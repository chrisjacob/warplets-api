import {Icon} from './icon';
import {Avatar} from './avatar';
import {useState} from 'react';
import {Claims,doc,format,positive,standard,useFeed,usePortfolio} from './ecosystem';
import type {Post} from './participate-data';
import {parseLink} from './post-data';
import {useLinkedMeme} from './reward-practice';
import './past-results.css';
function MyEntries() {
  const {data} = usePortfolio();
  const {months} = useFeed();
  const [ticker, setTicker] = useState('');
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
    {months && awards.length > 1 && <>
      <label htmlFor="earned-token">Claimable rewards · {awards.length} tokens</label>
      <select id="earned-token" value={ticker || awards[0].ticker} onChange={e => setTicker(e.target.value)}>
        {awards.map(p => <option key={p.ticker} value={p.ticker}>{'$' + p.ticker} · {format(p.earn)}</option>)}
      </select>
    </>}
    {awards.length ? awards.filter(p => !months || p.ticker === (ticker || awards[0].ticker))
      .map(p => <Claims key={p.ticker} position={p} only="earn"/>) :
      <p className="small">No claimable Earn rewards in this snapshot.</p>}
  </section>;
}

function CreatorRow({post}: {post: Post}) {
  const {months, releases} = useFeed();
  const link = months ? null : parseLink(post.url);
  const release = months && releases.find(r => r.ticker === post.ticker);
  return <li className="creator-row">
    <strong>#{post.rank}</strong>
    <div>
      {months && !post.url ? <div className="archive-author">
        <Avatar person={{name:post.author}}/><bdi>{post.author}</bdi>
      </div> : <bdi>{post.author}</bdi>}
      <p dir="auto">{post.excerpt}</p>
      <span>{release ? <a className="text" href={'/memes/' + release.id}>{'$' + post.ticker}</a> : '$' + post.ticker}
        {' · '}{post.score}/100 raw · {post.settled ? 'Settled' : 'Provisional'}</span>
    </div>
    {link && <a className="link" href={link.href} target="_blank" rel="noopener noreferrer nofollow ugc">View on {link.platform} <Icon name="external"/></a>}
  </li>;
}

function WeeklyBoard() {
  const {posts, months, releases} = useFeed();
  const linked = useLinkedMeme();
  const [ticker, setTicker] = useState(linked?.ticker ?? '');
  const [limit, setLimit] = useState(5);
  const visible = ticker ? posts.filter(p => p.ticker === ticker) : posts;
  const weeks = [...new Set(visible.map(p => p.week))].sort().reverse();
  const [week, setWeek] = useState('');
  const current = weeks.includes(week) ? week : weeks[0];
  const entries = visible.filter(p => p.week === current).sort((a, b) => a.rank - b.rank);
  return <section id="history" className="weekly-board">
    <div>
      <p className="kicker">Rankings archive</p>
      <h2>Past weeks<span>.</span></h2>
      {months && <p>Ranks are global across all memes. Select a meme to browse its competition weeks.</p>}
      <div className={months ? 'monthly-results' : undefined}>
        {months && <div>
          <label htmlFor="results-meme">Meme</label>
          <select id="results-meme" value={ticker} onChange={e => {setTicker(e.target.value); setWeek(''); setLimit(5);}}>
            <option value="">All memes</option>
            {(['active', 'historical'] as const).map(phase => <optgroup key={phase} label={phase === 'active' ? 'Active' : 'Reward period complete'}>
              {releases.filter(r => r.phase === phase).map(r => <option key={r.id} value={r.ticker}>{'$' + r.ticker}</option>)}
            </optgroup>)}
          </select>
        </div>}
        {!!entries.length && <div>
          <label htmlFor="week">Week starting · UTC</label>
          <select id="week" value={current} onChange={e => {setWeek(e.target.value); setLimit(5);}}>
            {weeks.map(w => <option key={w} value={w}>{w}</option>)}
          </select>
        </div>}
      </div>
      {!entries.length ? <>
        <p>{months ? 'No results for this meme.' : 'No ranked posts yet. Discover creators here after the first weekly review.'}</p>
        <a className="link" href={doc('/earn/rewards/')}>How weekly rewards work <Icon name="external"/></a>
      </> : <>
        <ol>{(months ? entries.slice(0, limit) : entries).map(post => <CreatorRow post={post} key={post.rank}/>)}</ol>
        {months && limit < entries.length && <button className="option" onClick={() => setLimit(limit + 5)}>
          Show more posts · {entries.length - limit} left
        </button>}
      </>}
    </div>
    <div className="rubric">
      <p className="kicker">Archived scoring · v1</p>
      <dl>
        <div><dt>Originality</dt><dd>35</dd></div>
        <div><dt>Relevance</dt><dd>25</dd></div>
        <div><dt>Community value</dt><dd>25</dd></div>
        <div><dt>Organic impact</dt><dd>15</dd></div>
      </dl>
      <p className="small">The archived minimum was {standard.earn.quality}/100 before applying your highest active Card at entry. The archived plan used {standard.earn.rankingInfluence * 100}% Card influence on ranking. These values do not apply to current posts.</p>
      <a className="link" href={doc('/earn/scoring/')}>How scoring works <Icon name="external"/></a>
    </div>
  </section>;
}


export default function PastResults(){
  const {months,posts}=useFeed();
  const {data}=usePortfolio();
  return <>
    <p className="small">Wallet balances and past rankings are separate from your current profile results.</p>
    {data&&<MyEntries/>}
    {(months||posts.length>0)&&<WeeklyBoard/>}
  </>;
}
