// Intercept only the read-only loopback release snapshot. Fixture data and
// clocks never enter the preview server, public bundles, or saved wallet state.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

const at=Date.UTC(2027,0,1,15);
const founding={id:'10x',ticker:'10X',name:'10X Everything',phase:'upcoming',spec:'standard-v1'};
const fresh={asOf:at,validUntil:at+120_000};
const sale={...founding,...fresh,phase:'presale',opensAt:at-60_000,closesAt:at+30_000,
  sale:{funded:'1090000000000',peak:'1200000000000',min:'40000000000',max:'400000000000',feasible:'120000000000',wallets:100}};
const launch={...founding,...fresh,phase:'launch',activatedAt:at,pool:{quote:'120000000000',tokens:'400000000000000000',schedule:'exact-finish'}};
const active={...founding,...fresh,phase:'active',activatedAt:at-100_000,
  market:{fdv:'335000000000',openFdv:'300000000000',highFdv:'450000000000'}};
const archive={...active,id:'test',name:'Example history',ticker:'TEST',phase:'historical',activatedAt:at-400*86400000};
const out=process.env.STUDIO_SCREENSHOTS;

async function fixture(t,width){
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width,height:width<600?844:980},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const issues=[];
  const requests=[];
  let snapshot=null;
  page.on('pageerror',e=>issues.push(e.message));
  page.on('console',msg=>{if(/Content Security Policy/i.test(msg.text()))issues.push(msg.text());});
  await page.route('**/*',route=>{
    const req=route.request();
    const url=new URL(req.url());
    if(url.origin!==origin||/wallet-adapters|\/api\/v1\/auth\//.test(url.pathname)) {
      issues.push('unexpected request '+url.pathname);
      return route.abort();
    }
    if(url.pathname==='/api/studio/ecosystem'){
      requests.push(req.method());
      if(snapshot)return route.fulfill({json:snapshot});
    }
    return route.continue();
  });
  // Keep React's scheduling clock live while advancing the wall clock. A
  // visibility event exercises the same catch-up path as a suspended tab.
  let now=at;
  await page.clock.setFixedTime(new Date(now));
  async function advance(ms){
    now+=ms;
    await page.clock.setFixedTime(new Date(now));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  }
  const banner=page.getByRole('complementary',{name:'Launch event'});
  const event=page.locator('#event');
  async function navigate(path,releases,simulation=true,expectFeed=true){
    snapshot=releases?{releases,simulation,pools:[],posts:[]}:null;
    const response=await page.goto(origin+path);
    assert.equal(response.status(),200);
    if(releases&&simulation&&expectFeed)await page.locator('main[data-simulation="true"]').waitFor();
    await page.locator('h1').first().waitFor();
  }
  async function fits(label){
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,label+' overflow');
    assert.deepEqual(issues,[]);
    if(out) {
      mkdirSync(out,{recursive:true});
      await page.screenshot({path:join(out,'release-'+label+'-'+width+'.png'),fullPage:true});
      if(['presale','protection','upcoming'].includes(label)){
        await page.evaluate(()=>scrollTo(0,0));
        await page.screenshot({path:join(out,'release-'+label+'-view-'+width+'.png')});
      }
    }
  }
  return {page,navigate,banner,event,fits,requests,issues,advance};
}

for(const width of [320,390,1440])test('release discovery, active and historical records at '+width,{timeout:60000},async t=>{
  const {navigate,page,banner,fits}=await fixture(t,width);
  await navigate('/memes');
  assert.equal(await banner.count(),0);
  assert.equal(await page.locator('#presale').count(),0,'lab is opt-in');
  await page.getByRole('link',{name:/Explore \$10X/}).click();
  await page.locator('.release-info').waitFor();
  assert.equal(new URL(page.url()).pathname,'/memes/10x');
  await page.getByText('How the planned presale works').click();
  await page.getByText(/Withdraw before close/).waitFor();
  const plan=page.locator('.release-plan');
  await plan.getByText(/72 hours.*24 hours.*one-year deadline/).waitFor();
  await plan.getByText(/announced instant requires fresh notice/).waitFor();
  await plan.getByText(/starts at close.*60 minutes.*must start before the window ends.*cannot extend/).waitFor();
  await plan.getByText(/60 minutes.*wait for reconciliation/).waitFor();
  await plan.getByText(/48 hours.*same active Card.*regain eligibility.*second buyer/).waitFor();
  await plan.getByText(/refundable in full.*no rollover/).waitFor();
  assert.equal(await page.locator('a[href$="/archive/standard-v1/"]').count(),1);
  await fits('upcoming');
  await navigate('/memes',[active,archive]);
  await page.locator('.release-row[href="/memes/test"]').waitFor();
  assert.equal(await page.locator('.release-row').count(),2);
  await fits('library');
  await page.locator('.release-row[href="/memes/10x"]').click();
  await page.getByText('335 SOL',{exact:true}).waitFor();
  await page.getByText('450 SOL',{exact:true}).waitFor();
  assert.equal(await banner.count(),0);
  await fits('active');
  await navigate('/memes/test',[active,archive]);
  await page.getByText(/can still count toward Long-Term Holder/).waitFor();
  await fits('historical');
  await navigate('/memes/unknown');
  await page.getByText('Meme unavailable').waitFor();
});

test('every route prioritizes the event without opening a wallet or navigating offsite',{timeout:60000},async t=>{
  const {page,navigate,banner,issues}=await fixture(t,390);
  for(const item of [sale,launch])for(const route of ['/','/social','/memes','/cards','/stake','/earn','/eligibility']){
    await navigate(route,[archive,item]);
    await banner.waitFor();
    assert.match(await banner.innerText(),item===sale?/presale/i:/public launch/i);
    assert.equal(await banner.locator('a').getAttribute('href'),'/memes/10x#event');
    assert.equal(await page.locator('nav a').count(),5);
  }
  await banner.locator('a').click();
  await page.locator('#event .event-quote').waitFor();
  assert.deepEqual(issues,[]);
});

for(const width of [320,390,1440])test('funded demand, feasible raise, closing and fee boundaries at '+width,{timeout:60000},async t=>{
  const {page,navigate,banner,event,fits,requests,advance}=await fixture(t,width);
  await navigate('/memes/10x',[sale]);
  await event.getByText('2.725× · 172.5% over',{exact:true}).waitFor();
  for(const value of ['3× · 200% over','120 SOL','970 SOL','300 SOL','240 SOL'])
    await event.getByText(value,{exact:true}).waitFor();
  assert.equal(await event.getByRole('progressbar').getAttribute('value'),'10000');
  await fits('presale');
  await advance(30000);
  await event.getByText('Book closed').waitFor();
  assert.equal(await event.getByRole('progressbar').count(),0);
  await navigate('/memes/10x',[{...launch,activatedAt:at+30000,asOf:at+30000,validUntil:at+130000}]);
  await event.locator('h2').getByText('89.999992%',{exact:true}).waitFor();
  assert.equal(await banner.getByRole('timer').textContent(),'00:01:30');
  const ack=event.getByRole('checkbox');
  assert.equal(await ack.isChecked(),false);
  await event.getByText(/Default · Wait for 1%/).waitFor();
  await event.getByText('0.89999992 SOL · 89.999992%').waitFor();
  await event.getByText('0.10000008 SOL',{exact:true}).waitFor();
  await event.getByText(/89\.999992% \(90% rounded\) and drops every second to 1% at 90 seconds/).waitFor();
  for(const value of ['Market FDV','Fee-inclusive entry FDV','Price impact before fees','Expected $10X','Minimum $10X','Fee ceiling'])
    await event.getByText(value,{exact:true}).waitFor();
  await fits('protection');
  await ack.check();
  await event.getByText(/High-fee review only/).waitFor();
  assert.equal(await event.getByRole('button').isDisabled(),true);
  await event.getByLabel('Maximum spend in SOL').fill('0.000000001');
  await event.getByRole('alert').waitFor();
  assert.equal(await event.locator('dd').count(),0);
  await event.getByLabel('Maximum spend in SOL').fill('2');
  assert.equal(await ack.isChecked(),false);
  await ack.check();
  await event.getByLabel('Maximum slippage').selectOption('50');
  assert.equal(await ack.isChecked(),false);
  await ack.check();
  await advance(45000);
  await event.locator('h2 span').filter({hasText:/^45\.499996%$/}).waitFor();
  assert.equal(await ack.isChecked(),false,'A changed fee requires a fresh review');
  await advance(44999);
  await event.locator('h2 span').filter({hasText:/^1\.9888888%$/}).waitFor();
  // The event queues a React update. Wait for its commit while wall time
  // stays frozen at the last millisecond of protection.
  await banner.getByRole('timer').filter({hasText:/^00:00:01$/}).waitFor();
  await advance(1);
  await event.getByText(/Protection ended · Normal fee period/).waitFor();
  await banner.getByText('Protection ended',{exact:true}).waitFor();
  assert.equal(await banner.getByRole('timer').count(),0);
  assert.equal(await ack.count(),0);
  assert.equal(await event.locator('h2 span').innerText(),'1%');
  assert.equal(await event.getByLabel('Maximum spend in SOL').inputValue(),'2');
  assert.equal(await event.getByLabel('Maximum slippage').inputValue(),'50');
  await advance(10001);
  await event.getByText(/current pool, timing or fee data is missing or stale/i).waitFor();
  assert.equal(await event.locator('dd').count(),0);
  assert.deepEqual(requests,['GET','GET'],'clock changes cannot initiate requests');
  await fits('stale');
});

test('unsupported, contradictory, unmarked or stale snapshots cannot advertise demand or a transaction',async t=>{
  const {page,navigate,banner,event,issues}=await fixture(t,390);
  for(const bad of [{...sale,spec:'unapproved'},{...sale,sale:{...sale.sale,peak:'0'}},
    {...launch,pool:{...launch.pool,schedule:'target'}},{...launch,pool:{...launch.pool,schedule:'unchecked'}},{...sale,id:'../unsafe'},sale]){
    await navigate('/memes/10x',[bad],bad!==sale,false);
    await page.getByText(/Release updates unavailable/).waitFor();
    assert.equal(await banner.count(),0);
  }
  await navigate('/memes/10x',[{...sale,asOf:at-60000,validUntil:at}]);
  await event.getByText('Snapshot unavailable').waitFor();
  assert.equal(await event.locator('progress').count(),0);
  await navigate('/memes/10x',[{...launch,deviations:'Example deviation disclosed for testing.'}]);
  await event.getByText(/terms differ from the 10X Standard/).waitFor();
  assert.equal(await event.locator('input').count(),0);
  assert.deepEqual(issues,[]);
});
