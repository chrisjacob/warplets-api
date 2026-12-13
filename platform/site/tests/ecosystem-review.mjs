// Browser-only walkthrough. No dev server flag, public URL or cookie can
// select sample data. The route interceptor never leaves a fresh Chrome context.
import {chromium} from 'playwright-core';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {createStudio} from '../../studio/server.mjs';

const modes=['active','upcoming','presale','launch','historical','empty','error','stale','loading'];
export function snapshot(mode='active',now=Date.now()){
  const session={chain:'solana',wallet:'11111111111111111111111111111111',revision:'a'.repeat(64),expiresAt:now+3600_000};
  const position={ticker:'10X',liquid:'24500.005',staked:'20000',unvested:'3800',vested:'1200',
    cards:'49.5',stake:'82',earn:'55.000000001',refund:'0.25'};
  const balances={
    positions:[position],
    cards:['Example 14','Example 81'].map((id,i)=>({id,level:5,collection:'10X Everything',
      active:true,remaining:'4 sample cycles',pairable:true,rewards:[{ticker:'10X',amount:i?'34.5':'15'}]})),
    highestLevel:5,
    submission:{available:true,eligibleTickers:['10X'],status:'Previous entry settled',rank:3,score:83},
  };
  const phase=['empty','stale','loading','error'].includes(mode)?'active':mode;
  const release={id:'10x',name:'10X Everything',ticker:'10X',phase,spec:'standard-v1',
    asOf:now,validUntil:now+300_000};
  if(phase==='presale')Object.assign(release,{opensAt:now-60000,closesAt:now+3600_000,
    sale:{funded:'480000000000',peak:'500000000000',min:'40000000000',max:'400000000000',feasible:'400000000000',wallets:80}});
  if(phase==='launch')Object.assign(release,{activatedAt:now,pool:{quote:'120000000000',tokens:'400000000000000000',schedule:'exact-finish'}});
  if(['active','historical'].includes(phase))Object.assign(release,{activatedAt:now-(phase==='active'?12:400)*86400_000,
    market:{fdv:'330000000000',openFdv:'300000000000',highFdv:'370000000000'}});
  const hasPosition=['active','historical'].includes(phase)&&mode!=='empty';
  if(phase==='historical'){
    position.unvested='0';
    balances.highestLevel=0;
    balances.cards.forEach(c=>Object.assign(c,{active:false,pairable:false,remaining:'Reward Period Complete'}));
    balances.submission.eligibleTickers=[];
  }
  const feed={simulation:true,releases:[release],
    pools:phase==='active'?[{ticker:'10X',totalStaked:'140000000',remainingRewards:'41900000',asOf:now,endsAt:now+250*86400_000}]:[],
    posts:hasPosition?[{ticker:'10X',author:'Example creator',excerpt:'A rocket built from all my first drafts. What would you 10X?',
      url:'https://x.com/example/status/1',week:'2026-12-07',settled:true,rank:1,score:92}]:[]};
  const portfolio={...session,eligible:true,rank:hasPosition?42:null,asOf:now-(mode==='stale'?600000:0),
    simulation:true,balances:hasPosition?balances:{positions:[],cards:[],highestLevel:0,
      submission:{available:false,eligibleTickers:[],status:'Unavailable',score:null,rank:null}}};
  return {session,feed,portfolio};
}

export async function review(mode='active',headless=true){
  if(!modes.includes(mode))throw Error('Use one of '+modes.join(', '));
  const browser=await chromium.launch({headless,...(process.env.BROWSER_EXE?{executablePath:process.env.BROWSER_EXE}:{channel:'chrome'})});
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const context=await browser.newContext({serviceWorkers:'block',viewport:headless?{width:1440,height:960}:null});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const sample=snapshot(mode);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const state={...sample,mode,origin,page,errors};
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    const path=url.pathname;
    if(url.origin!==origin||/wallet-adapters/.test(path))return route.abort();
    if(path==='/api/v1/me')return state.session?route.fulfill({json:state.session}):route.fulfill({status:401,json:{}});
    if(path==='/api/studio/ecosystem')return route.fulfill({json:state.feed});
    if(path==='/api/studio/portfolio'){
      if(req.postDataJSON().revision!==state.session?.revision)return route.fulfill({status:409,json:{}});
      if(state.mode==='loading')await new Promise(resolve=>setTimeout(resolve,2000));
      if(state.mode==='error')return route.fulfill({status:503,json:{}});
      return route.fulfill({json:state.portfolio});
    }
    if(path==='/api/v1/auth/logout'){
      state.session=null;
      return route.fulfill({json:{}});
    }
    if(path.startsWith('/api/v1/auth/'))return route.abort();
    return route.continue();
  });
  state.close=async()=>{await browser.close();server.close();};
  return state;
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const mode=process.argv[2]??'active';
  const {origin,page,close}=await review(mode,false);
  console.log('Simulated '+mode+' review. No wallet or external services. Close the window to finish.');
  try {
    await page.goto(origin+(['presale','launch'].includes(mode)?'/memes/10x#event':'/'));
    await page.waitForEvent('close',{timeout:0});
  } finally {await close();}
}
