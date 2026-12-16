import {Icon} from './icon';
import {useFeed} from './ecosystem';
import {Framework} from './home';
import {pathFor} from './release-data';
import {SeriesArt} from './series-art';
import {links} from './community-links';

const month=new Intl.DateTimeFormat('en',{month:'short',year:'numeric',timeZone:'UTC'});
export default function MonthHome(){
  const {releases,posts}=useFeed();
  const [latest]=releases;
  const active=releases.filter(r=>r.phase==='active').length;
  const winner=posts.find(p=>p.settled&&p.rank===1);
  return <div className="wrap mature">
    <section className="newest">
      <div className="newest-title">
        <p className="kicker"><span className="dot"/>Latest release · {month.format(latest.activatedAt)}</p>
        <h1>{latest.name}<span>.</span></h1>
      </div>
      <SeriesArt className="newest-art" release={latest}/>
      <div className="newest-copy">
        <p className="lead">{latest.story}</p>
        <div className="actions">
          <a className="action" href={pathFor(latest)}>Explore ${latest.ticker} <Icon name="external"/></a>
          <a className="link" href={links.feed(latest.id)}>See community posts <Icon name="arrow"/></a>
          <a className="link" href={'/cards?collection='+latest.id}>View Cards <Icon name="arrow"/></a>
        </div>
      </div>
    </section>
    <section aria-label="Release summary" className="month-counts">
      <a href="/memes"><b>{releases.length}</b>Releases</a>
      <a href="/memes?phase=active"><b>{active}</b>Rewards active</a>
      <a href="/memes?phase=historical"><b>{releases.length-active}</b>Rewards ended</a>
    </section>
    <section className="block">
      <div className="latest-head"><h2>Recent releases<span>.</span></h2><a className="link" href="/memes">View all {releases.length} <Icon name="arrow"/></a></div>
      <div className="latest-grid">
        {releases.slice(0,4).map(r=><a key={r.id} href={pathFor(r)}>
          <SeriesArt release={r}/><strong>${r.ticker}</strong><span>{month.format(r.activatedAt)}</span>
        </a>)}
      </div>
    </section>
    <section className="block split community">
      <div><p className="kicker">Collect. Hold. Create.</p>
        <h2>Make memecoins <span>long-term</span> again.</h2>
        <p>We aim for one original Meme and a thousand Cards each month. The topic stays open after its rewards end. A new post about any past release can still compete this week.</p>
        <div className="actions">
          <a className="link" href={links.compose(latest.id)}>Post about ${latest.ticker} <Icon name="arrow"/></a>
          <a className="link" href="/cards?status=legacy">See Legacy Collections <Icon name="arrow"/></a>
        </div>
      </div>
      <div className="ledger">
        <p className="kicker">From the archive · Weekly winner</p>
        {winner&&<><p className="lead">“{winner.excerpt}”</p><p>{winner.author} · ${winner.ticker} · Week of {winner.week}</p></>}
        <a className="link" href="/earn#weekly">Weekly results <Icon name="arrow"/></a>
        <a className="link" href="/stake">Compare stakes <Icon name="arrow"/></a>
      </div>
    </section>
    <Framework/>
  </div>;
}
