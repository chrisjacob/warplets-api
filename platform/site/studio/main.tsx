import {Appearance} from './appearance';
import {lazy, useLayoutEffect, useState, type ReactNode} from 'react';
import {committed,install,navigate,summary} from './navigation';
import {createRoot} from 'react-dom/client';
import {EligibilityPage, Wallet, type Session} from './wallet';
import {Deferred} from './deferred';
import {doc, featured, FeedProvider, useFeed} from './ecosystem';
import {Home} from './home';
import {count,demo,mode,DemoTimeline} from './preview-mode';
import {links as communityLinks} from './community-links';
import {Icon} from './icon';
import './studio.css';
import './ecosystem.css';

const LaunchBanner=lazy(()=>import('./launch-banner'));
const Social=lazy(()=>import('./social'));
const Selections=lazy(()=>import('./social').then(m=>({default:m.Selections})));
const Memes=lazy(()=>import('./releases').then(m=>({default:m.Memes})));
const Cards=lazy(()=>import('./cards').then(m=>({default:m.Cards})));
const Stake=lazy(()=>import('./participate').then(m=>({default:m.Stake})));
const Earn=lazy(()=>import('./earn-page').then(m=>({default:m.Earn})));
const PortfolioProvider=lazy(()=>import('./portfolio'));
const Dashboard=lazy(()=>import('./dashboard').then(m=>({default:m.Dashboard})));
const Months=lazy(()=>import('./months'));
const MonthHome=lazy(()=>import('./month-home'));
const InvitedPreview=demo?lazy(()=>import('./invited-preview')):null;

const links=[
  ['/social','Social','M4 4h16v12H9l-5 4V4ZM8 8h8M8 12h5'],
  ['/memes','Memes','M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 14q4 5 8 0M9 9v1m6-1v1'],
  ['/cards','Cards','M9 4h11v15H9zM6 6l-3 14 12 2M13 9l3 5m0-5-3 5'],
  ['/stake','Stake','M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5'],
  ['/earn','Earn','M7 3h10v6c0 8-10 8-10 0ZM7 5H3q0 7 5 7M17 5h4q0 7-5 7M12 15v6m-5 0h10'],
];
function Logo({home}:{home:boolean}){return <a className="logo" aria-label="10X.meme home" href="/" aria-current={home?'page':undefined}>10X<span>.</span>meme</a>;}
function App({alias,portrait,url,revision,y}:{alias?:string;portrait?:ReactNode;url:URL;revision:number;y?:number}){
  const path=url.pathname;
  const slug=path.startsWith('/memes/')?path.slice(7):undefined;
  const section=slug?'/memes':path.startsWith('/social/')?'/social':path;
  const page=section==='/'?'Home':links.find(([url])=>url===section)?.[1]??'Eligibility';
  const [canRank,setCanRank]=useState(false);
  const [session,setSession]=useState<Session|null>(null);
  const wallet=session?.wallet??null;
  useLayoutEffect(()=>{
    document.title=(slug?'$'+slug.toUpperCase()+' · ':'')+page+' · 10X.meme';
    if(section!=='/eligibility')setCanRank(false);
    committed(url,revision,y);
  },[url,revision]);
  const {releases,months,collector,simulation}=useFeed();
  const highlight=featured(releases);
  const marketing=section==='/'&&!wallet&&!collector&&!alias;
  // Discovery, the address checker and the standard upcoming release
  // have no portfolio surface. Keep the header session for sign-out.
  const detail=slug&&releases.find(r=>r.id===slug);
  const personal=section!=='/social'&&section!=='/eligibility'&&(section!=='/memes'||
    (detail&&(detail.phase!=='upcoming'||detail.deviations)));
  // Reset address fields and drafts synchronously on every identity change,
  // including public routes that do not need the private portfolio reader.
  const content=<main key={revision+':'+(session?.revision??'')} id="main" tabIndex={-1} data-simulation={simulation||undefined} data-months={months} className={marketing?'':'wrap inner'}>
    <Deferred label={page} blocking>
      {marketing?(months?<MonthHome/>:<Home/>):section==='/'?<Dashboard alias={alias} portrait={portrait}/>:
        section==='/social'?<Social/>:section==='/memes'?<Memes releases={releases} slug={slug}/>:
        section==='/cards'?<Cards/>:section==='/stake'?<Stake/>:section==='/earn'?<Earn/>:
        months||demo?<section><p className="kicker">Presale access</p><h1>Eligibility<span>.</span></h1>
          <p>No presale is open. Address checks are currently unavailable.</p>
          <a className="link" href="/memes">Explore releases <Icon name="arrow"/></a></section>:
        <><EligibilityPage wallet={wallet} setCanRank={setCanRank}/>
          <a href={doc('/memes/eligibility/')} className="link">How presale access works <Icon name="external"/></a></>}
    </Deferred>
    {section==='/'&&(months||!marketing)&&<Deferred label="Community"><Selections/></Deferred>}
  </main>;
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header><div className="wrap mast"><Logo home={section==='/'}/>
      <nav aria-label="Main">{links.map(([url,label,icon])=><a key={url} href={url} aria-current={url===section?'page':undefined}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon}/></svg>{label}</a>)}</nav>
      <a className="manual" aria-label="Documentation" href={doc('/')}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/></svg><span>Docs</span></a>
      {demo?alias?<a className="wallet profile-link" href={communityLinks.profile} aria-label="My profile">{portrait}<span>My profile</span></a>:
        <a className="wallet" href={communityLinks.join('/')}>Sign in</a>:
        !months&&<Wallet wallet={wallet} setWallet={setSession} canRank={section==='/eligibility'&&canRank}/>}
    </div></header>
    {(highlight.phase==='launch'||highlight.phase==='presale')&&
      <Deferred label="Launch event"><LaunchBanner release={highlight}/></Deferred>}
    {!months&&!demo&&personal&&session?<Deferred label="Portfolio" blocking key={session.revision}>
      <PortfolioProvider session={session}>{content}</PortfolioProvider>
    </Deferred>:content}
    <footer className="wrap"><Logo home={section==='/'}/>
      <div className="utility">
        <Appearance/>
        <a href="/eligibility">Eligibility</a><a href={doc('/')}>Docs</a>
        <a href={doc('/safety/support/')}>Support</a><a href={doc('/safety/risks/')}>Risks</a>
        <a href={doc('/safety/terms/')}>Terms</a><a href={doc('/safety/privacy/')}>Privacy</a>
      </div>
      <DemoTimeline key={count} switchView={navigate}/>
    </footer>
  </>;
}
const root=createRoot(document.getElementById('studio')!);
install((url,revision,y)=>{
  const screen=(alias?:string,portrait?:ReactNode)=>{
    const page=<App alias={alias} portrait={portrait} url={url} revision={revision} y={y}/>;
    return mode?<Months count={count===60?60:15} collector={mode==='collector'}>{page}</Months>:page;
  };
  // A single Suspense boundary survives transitions. The old page stays
  // interactive until the target and its above-the-fold panels are ready.
  root.render(<Deferred label="page">
    {InvitedPreview?<InvitedPreview key={summary(url.pathname)?'summary-'+count:revision}>{screen}</InvitedPreview>:
      mode?screen():<FeedProvider>{screen()}</FeedProvider>}
  </Deferred>);
});
