import {lazy,useState,useEffect} from 'react';
import {Deferred} from './deferred';
import {useFeed} from './ecosystem';
import './participate.css';
const StakePractice = lazy(() => import('./stake-practice').then(m => ({default: m.StakePractice})));
const ExamplePanel = lazy(() => import('./examples').then(m => ({default: m.ExamplePanel})));

export function useLinkedMeme() {
  const {months, releases} = useFeed();
  const id = months && new URLSearchParams(location.search).get('meme');
  return id ? releases.find(r => r.id === id) : undefined;
}

// Keep training tools separate from the visitor's session. Preserve older deep links.
export function Practice({section}: {section: 'stake' | 'earn'}) {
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
