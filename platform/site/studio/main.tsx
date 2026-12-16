import {Appearance} from './appearance';
import {lazy, useEffect, useState, type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {EligibilityPage, Wallet, type Session} from './wallet';
import {Deferred} from './deferred';
import {doc, featured, FeedProvider, PortfolioProvider, useFeed} from './ecosystem';
import {LaunchBanner} from './release-data';
import {Home} from './home';
import {demo,mode,PreviewButton,DemoTimeline} from './preview-mode';
import {links as communityLinks} from './community-links';
import './studio.css';
import './ecosystem.css';

// Navigation is a full document load. Mount a ready page immediately instead
// of making its first read wait for a Suspense retry. Keep Deferred around
// each route for nested tools, missing chunks and the existing reload action.
function route<P extends object>(load:()=>Promise<(props:P)=>ReactNode>){
  return function Page(props:P){
    const [module,setModule]=useState<{View:(props:P)=>ReactNode}|null|'failed'>(null);
    useEffect(()=>{
      let active=true;
      load().then(View=>{if(active)setModule({View});},()=>{if(active)setModule('failed');});
      return ()=>{active=false;};
    },[]);
    if(module==='failed')throw Error('Route unavailable');
    if(!module)return <p className="small loading" role="status">Loading {page}…</p>;
    return <module.View {...props}/>;
  };
}
const Social=route(async()=>(await import('./social')).default);
const Selections=lazy(()=>import('./social').then(m=>({default:m.Selections})));
const Memes=route(async()=>(await import('./releases')).Memes);
const Cards=route(async()=>(await import('./cards')).Cards);
const Stake=route(async()=>(await import('./participate')).Stake);
const Earn=route(async()=>(await import('./earn-page')).Earn);
const Dashboard=lazy(()=>import('./dashboard').then(m=>({default:m.Dashboard})));
const Months=lazy(()=>import('./months'));
const MonthHome=lazy(()=>import('./month-home'));
const InvitedPreview=demo?lazy(()=>import('./invited-preview')):null;

const links=[
  ['/','Home','M3 10 12 3l9 7v11h-6v-7H9v7H3Z'],
  ['/social','Social','M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5'],
  ['/memes','Memes','M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 14q4 5 8 0M9 9v1m6-1v1'],
  ['/cards','Cards','M9 4h11v15H9zM6 6l-3 14 12 2M13 9l3 5m0-5-3 5'],
  ['/stake','Stake','M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
  ['/earn','Earn','M7 3h10v6c0 8-10 8-10 0ZM7 5H3q0 7 5 7M17 5h4q0 7-5 7M12 15v6m-5 0h10'],
];
const path=location.pathname;
const slug=path.startsWith('/memes/')?path.slice(7):undefined;
const section=slug?'/memes':path.startsWith('/social/')?'/social':path;
const page=links.find(([url])=>url===section)?.[1]??'Eligibility';
document.title=(slug?'$'+slug.toUpperCase()+' · ':'')+page+' · 10X.meme';

function Logo(){return <a className="logo" aria-label="10X.meme home" href="/">10X<span>.</span>meme</a>;}
function App({alias}:{alias?:string}){
  const [canRank,setCanRank]=useState(false);
  const [session,setSession]=useState<Session|null>(null);
  const wallet=session?.wallet??null;
  const {releases,months,collector}=useFeed();
  const marketing=section==='/'&&!wallet&&!collector&&!alias;
  // Discovery, the address checker and the standard upcoming release
  // have no portfolio surface. Keep the header session for sign-out.
  const detail=slug&&releases.find(r=>r.id===slug);
  const personal=section!=='/social'&&section!=='/eligibility'&&(section!=='/memes'||
    (detail&&(detail.phase!=='upcoming'||detail.deviations)));
  const content=<main id="main" tabIndex={-1} className={marketing?'':'wrap inner'}>
    <Deferred label={page}>
      {marketing?(months?<MonthHome/>:<Home/>):section==='/'?<Dashboard alias={alias}/>:
        section==='/social'?<Social/>:section==='/memes'?<Memes releases={releases} slug={slug}/>:
        section==='/cards'?<Cards/>:section==='/stake'?<Stake/>:section==='/earn'?<Earn/>:
        months||demo?<section><p className="kicker">Sample access</p><h1>Eligibility<span>.</span></h1>
          <p>No presale is open in this scenario. Address checks are off while viewing sample launches.</p>
          <a className="link" href="/memes">Explore releases →</a></section>:
        <><EligibilityPage wallet={wallet} setCanRank={setCanRank}/>
          <a href={doc('/memes/eligibility/')} className="link">How presale access works →</a></>}
    </Deferred>
    {section==='/'&&(months||!marketing)&&<Deferred label="Community"><Selections/></Deferred>}
  </main>;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    {demo?<DemoTimeline/>:months&&<aside className="months-bar" aria-label="Local preview"><div className="wrap">
      <span>15 months · {collector?'Sample wallet':'Simulated launches'}</span><PreviewButton position="bar"/></div></aside>}
    <header><div className="wrap mast"><Logo/>
      <nav aria-label="Main">{links.map(([url,label,icon])=><a key={url} href={url} aria-current={url===section?'page':undefined}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg>{label}</a>)}</nav>
      <a className="mobile-home" href="/" aria-current={section==='/'?'page':undefined}>Home</a>
      <a className="manual" aria-label="Documentation" href={doc('/')}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg><span>Docs</span></a>
      {demo?<a className="wallet" href={alias?communityLinks.profile:communityLinks.join('/')}>{alias?'My profile':'Demo sign-in'}</a>:
        months?<PreviewButton position="wallet"/>:<Wallet wallet={wallet} setWallet={setSession} canRank={canRank}/>}
    </div></header>
    <LaunchBanner release={featured(releases)}/>
    {months||demo?content:<PortfolioProvider key={session?.revision??'public'} session={personal?session:null}>{content}</PortfolioProvider>}
    <footer className="wrap"><Logo/><div className="local-tools"><p>Local preview · No live sales, trades or claims.</p>
      <PreviewButton position="footer"/></div>
      <div className="utility">
        <Appearance/>
        <a href="/eligibility">Eligibility</a><a href={doc('/')}>Docs</a>
        <a href={doc('/safety/support/')}>Support</a><a href={doc('/safety/risks/')}>Risks</a>
        <a href={doc('/safety/terms/')}>Terms</a><a href={doc('/safety/privacy/')}>Privacy</a>
      </div>
    </footer>
  </>;
}
createRoot(document.getElementById('studio')!).render(InvitedPreview?
  <Deferred label="Demo"><InvitedPreview>{alias=>mode?
    <Months collector><App alias={alias}/></Months>:<App alias={alias}/>}</InvitedPreview></Deferred>:mode?
  <Deferred label="15-month preview"><Months collector={mode==='collector'}><App/></Months></Deferred>:
  <FeedProvider><App/></FeedProvider>);
