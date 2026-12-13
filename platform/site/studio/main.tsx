import {lazy, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {EligibilityPage, Wallet, type Session} from './wallet';
import {Deferred} from './deferred';
import {doc, featured, FeedProvider, PortfolioProvider, useFeed} from './ecosystem';
import {LaunchBanner} from './release-data';
import {Home} from './home';
import './studio.css';
import './ecosystem.css';

const Memes=lazy(()=>import('./releases').then(m=>({default:m.Memes})));
const Cards=lazy(()=>import('./cards').then(m=>({default:m.Cards})));
const Stake=lazy(()=>import('./participate').then(m=>({default:m.Stake})));
const Earn=lazy(()=>import('./participate').then(m=>({default:m.Earn})));
const Dashboard=lazy(()=>import('./dashboard').then(m=>({default:m.Dashboard})));

const links=[
  ['/','Home','M3 10 12 3l9 7v11h-6v-7H9v7H3Z'],
  ['/memes','Memes','M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 14q4 5 8 0M9 9v1m6-1v1'],
  ['/cards','Cards','M9 4h11v15H9zM6 6l-3 14 12 2M13 9l3 5m0-5-3 5'],
  ['/stake','Stake','M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
  ['/earn','Earn','M7 3h10v6c0 8-10 8-10 0ZM7 5H3q0 7 5 7M17 5h4q0 7-5 7M12 15v6m-5 0h10'],
];
const path=location.pathname;
const slug=path.startsWith('/memes/')?path.slice(7):undefined;
const section=slug?'/memes':path;
const page=links.find(([url])=>url===section)?.[1]??'Eligibility';
document.title=(slug?'$'+slug.toUpperCase()+' · ':'')+page+' · 10X.meme';

function Logo(){return <a className="logo" aria-label="10X.meme home" href="/">10X<span>.</span>meme</a>;}
function App(){
  const [canRank,setCanRank]=useState(false);
  const [session,setSession]=useState<Session|null>(null);
  const wallet=session?.wallet??null;
  const {releases}=useFeed();
  const marketing=section==='/'&&!wallet;
  // Discovery, the address checker and the standard upcoming release
  // have no portfolio surface. Keep the header session for sign-out.
  const detail=slug&&releases.find(r=>r.id===slug);
  const personal=section!=='/eligibility'&&(section!=='/memes'||
    (detail&&(detail.phase!=='upcoming'||detail.deviations)));
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><div className="wrap mast"><Logo/>
      <nav aria-label="Main">{links.map(([url,label,icon])=><a key={url} href={url} aria-current={url===section?'page':undefined}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg>{label}</a>)}</nav>
      <a className="manual" aria-label="Documentation" href={doc('/')}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg><span>Docs</span></a>
      <Wallet wallet={wallet} setWallet={setSession} canRank={canRank}/>
    </div></header>
    <LaunchBanner release={featured(releases)}/>
    <PortfolioProvider key={session?.revision??'public'} session={personal?session:null}>
      <main id="main" tabIndex={-1} className={marketing?'':'wrap inner'}>
        <Deferred label={page}>
          {marketing?<Home/>:section==='/'?<Dashboard/>:
            section==='/memes'?<Memes releases={releases} slug={slug}/>:
            section==='/cards'?<Cards/>:section==='/stake'?<Stake/>:section==='/earn'?<Earn/>:
            <><EligibilityPage wallet={wallet} setCanRank={setCanRank}/>
              <a href={doc('/memes/eligibility/')} className="link">How presale access works →</a></>}
        </Deferred>
      </main>
    </PortfolioProvider>
    <footer className="wrap"><Logo/><p>Local preview · No live sales, trades or claims.</p>
      <div className="utility">
        <a href="/eligibility">Eligibility</a><a href={doc('/')}>Docs</a>
        <a href={doc('/safety/support/')}>Support</a><a href={doc('/safety/risks/')}>Risks</a>
        <a href={doc('/safety/terms/')}>Terms</a><a href={doc('/safety/privacy/')}>Privacy</a>
      </div>
    </footer>
  </>;
}
createRoot(document.getElementById('studio')!).render(<FeedProvider><App/></FeedProvider>);
