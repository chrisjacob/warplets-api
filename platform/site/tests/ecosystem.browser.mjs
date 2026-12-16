import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {review,snapshot} from './ecosystem-review.mjs';

const out=process.env.STUDIO_SCREENSHOTS;
async function setup(t) {
  const s=await review();
  t.after(async()=>{await s.close();assert.deepEqual(s.errors,[]);});
  return s;
}
async function capture(page,slug,width) {
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,slug);
  if(out){
    mkdirSync(out,{recursive:true});
    await page.screenshot({path:join(out,slug+'-'+width+'.png')});
  }
}
test('personal dashboard separates every balance, pairs only owned matches, and never requests a transaction',async t=>{
  const {page,origin}=await setup(t);
  const unexpected=[];
  page.on('request',r=>{
    if(r.method()!=='GET'&&!r.url().endsWith('/api/studio/portfolio'))unexpected.push(r.url());
  });
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:width<600?844:960});
    await page.goto(origin);
    await page.getByRole('heading',{name:'Review SOL refund'}).waitFor();
    await capture(page,'dashboard',width);
    const tokens=page.locator('.holding');
    assert.deepEqual(await tokens.locator('dd').allTextContents(),['24,500.005','20,000','3,800']);
    const claims=tokens.locator('.claims summary');
    assert.deepEqual(await claims.locator('strong').allTextContents(),['0.25 SOL','1,200 $10X','49.5 $10X','82 $10X','55.000000001 $10X']);
    await page.getByRole('link',{name:'View amounts →'}).click();
    await claims.nth(3).click();
    await tokens.locator('details[open]').getByText(/failed stake leaves/).waitFor();
    assert.ok(await tokens.getByRole('button',{name:'Claim & Restake'}).isDisabled());
    await capture(page,'claims',width);
    await page.getByRole('link',{name:'My Cards →'}).click();
    await page.locator('.inventory').waitFor();
    await capture(page,'owned',width);
    const cardClaim=page.locator('.claims details').first();
    await cardClaim.locator('summary').click();
    await cardClaim.getByText(/Only the current Card owner/).waitFor();
    await cardClaim.getByText(/In this example you pay the network fee.*SOL needed upfront.*claim records.*separate deposits/).waitFor();
    assert.ok(await cardClaim.getByRole('button',{name:'Claim',exact:true}).isDisabled());
    assert.match(await cardClaim.getByRole('link').getAttribute('href'),/\/cards\/rewards\/$/);
    await capture(page,'card-claim',width);
    const second=page.locator('#material');
    assert.deepEqual(await second.locator('option').allTextContents(),['Choose a matching Card','Example 81 · 5X']);
    await second.selectOption('Example 81');
    await page.getByText('Upgrade fee · US$5').waitFor();
    await page.locator('.upgrade input').check();
    await page.getByText('Upgrade fee · US$10').waitFor();
    await page.locator('.inventory button').last().click();
    assert.equal(await second.inputValue(),'');
    assert.equal(await page.locator('.upgrade').count(),0);
  }
  assert.deepEqual(unexpected,[]);
});

test('empty, expired, unverified, duplicated and inconsistent private projections fail closed',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  for(const mode of ['empty','stale','error','mismatch','duplicate','inconsistent','unmarked','zero']){
    const {portfolio}=snapshot(['empty','stale','error'].includes(mode)?mode:'active');
    s.mode=mode;s.portfolio=portfolio;
    if(mode==='mismatch')portfolio.wallet='wrong';
    if(mode==='duplicate')portfolio.balances.positions.push(portfolio.balances.positions[0]);
    if(mode==='inconsistent')portfolio.balances.positions[0].cards='99';
    if(mode==='unmarked')portfolio.simulation=false;
    if(mode==='zero')portfolio.balances.positions[0].refund='0.000';
    await page.goto(origin);
    if(mode==='zero'){
      await page.getByRole('heading',{name:'Review claims'}).waitFor();
      assert.equal(await page.getByText('Refundable SOL').count(),0);
    }else{
      await page.getByText(mode==='empty'?/No token positions/:mode==='stale'?/Snapshot expired/:/records could not be verified/).waitFor();
      assert.equal(await page.locator('.holding').count(),0);
    }
    if(mode==='error'){
      s.mode='active';
      await page.getByRole('button',{name:'Check again'}).click();
      await page.locator('.holding').waitFor();
    }
  }
});

test('a suspended document stays masked through delayed session revalidation',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  await page.goto(origin);
  await page.locator('.holding').waitFor();
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  await page.route('**/api/v1/me',async route=>{
    started.resolve();
    await gate.promise;
    return route.fulfill({status:401,json:{}});
  });
  await page.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  });
  await started.promise;
  assert.equal(await page.locator('.holding').isVisible(),false);
  gate.resolve();
  await page.locator('.hero').waitFor();
  assert.equal(await page.locator('.holding').count(),0);
});

test('persistent session conflicts require a manual retry and never loop',async t=>{
  const {page,origin}=await setup(t);
  let checks=0,reads=0,fail=true;
  page.on('request',r=>{if(r.url().endsWith('/api/v1/me'))checks++;});
  await page.route('**/api/studio/portfolio',route=>{
    reads++;
    if(!fail)return route.fallback();
    return route.fulfill({status:reads>3?503:409,json:{}});
  });
  await page.goto(origin,{waitUntil:'networkidle'});
  await page.getByText(/records could not be verified/).waitFor();
  assert.equal(await page.locator('.holding').count(),0);
  assert.equal(reads,1);
  assert.equal(checks,2);
  fail=false;
  await page.getByRole('button',{name:'Check again'}).click();
  await page.locator('.holding').waitFor();
  assert.equal(reads,2);

  // A test session has no corresponding server cookie. Simulate a stale
  // private rank on a still-valid session without ever reading real data.
  let privateRanks=0;
  await page.route('**/api/studio/holders',route=>{
    if(!route.request().postDataJSON().expectedWallet)return route.fallback();
    return route.fulfill({status:++privateRanks>3?503:409,json:{}});
  });
  await page.goto(origin+'/eligibility',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Retry ranking'}).waitFor();
  assert.equal(privateRanks,1);
  assert.equal(reads,2);
});

test('public discovery keeps sign-out without reading a private portfolio',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  Object.assign(s,snapshot('upcoming'));
  let reads=0;
  page.on('request',r=>{if(r.url().endsWith('/api/studio/portfolio'))reads++;});
  for(const path of ['/memes','/memes/10x']){
    await page.goto(origin+path,{waitUntil:'networkidle'});
    await page.getByRole('button',{name:'11111…11111'}).waitFor();
    assert.equal(reads,0);
  }
  Object.assign(s,snapshot('active'));
  await page.reload();
  await page.locator('#position .claims').waitFor();
  assert.equal(reads,1);
});

test('malformed sessions fail closed before a private read, including on focus',async t=>{
  const s=await setup(t);
  const {page,origin,session}=s;
  let reads=0;
  page.on('request',r=>{if(r.url().endsWith('/api/studio/portfolio'))reads++;});
  for(const invalid of [{wallet:'not a wallet'},{wallet:'2'.repeat(32)},{chain:'other'},
    {revision:'short'},{expiresAt:'invalid'},{expiresAt:1},{expiresAt:Date.now()+2*86_400_000}]){
    s.session={...session,...invalid};
    await page.goto(origin,{waitUntil:'networkidle'});
    await page.locator('.hero').waitFor();
    assert.equal(reads,0);
  }
  s.session=session;
  await page.reload();
  await page.locator('.holding').waitFor();
  const gate=Promise.withResolvers(),started=Promise.withResolvers();
  await page.route('**/api/v1/me',async route=>{
    started.resolve();
    await gate.promise;
    return route.fulfill({json:{...session,wallet:'2'.repeat(44)}});
  });
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await started.promise;
  assert.equal(await page.locator('.holding').isVisible(),false);
  gate.resolve();
  await page.locator('.hero').waitFor();
  assert.equal(await page.locator('.holding').count(),0);
  assert.equal(reads,1);
});

test('suspended tabs drop expired estimates, deposit drafts and stale balances without polling',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  const at=Date.now(),reads=[];
  Object.assign(s,snapshot('active',at));
  s.feed.pools[0].endsAt=at+60_000;
  page.on('request',r=>{
    if(/\/api\/studio\/(ecosystem|portfolio)$/.test(r.url()))reads.push(r.url());
  });
  await page.clock.setFixedTime(new Date(at));
  await page.goto(origin+'/stake#my-stakes');
  const manage=page.locator('.manage-stake');
  await page.locator('.pool-metrics').waitFor();
  await manage.locator('input').fill('120');
  const wake=async ms=>{
    await page.clock.setFixedTime(new Date(at+ms));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  };
  await wake(60_000);
  await page.getByText(/Rates unavailable/).waitFor();
  assert.equal(await page.locator('.pool-metrics').count(),0);
  assert.ok(await manage.getByRole('button',{name:'Stake',exact:true}).isDisabled());
  assert.equal(await manage.locator('input').inputValue(),'');
  await manage.getByText('Unstake all').click();
  await wake(300_000);
  await page.getByText(/Snapshot expired/).waitFor();
  assert.equal(await manage.count(),0);
  assert.equal(reads.length,2);
});

test('pool estimates disappear on stale, future and deviating snapshots across discovery and detail',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  const at=Date.now();
  await page.clock.setFixedTime(new Date(at));
  for(const mode of ['future','stale','ended','deviation']){
    Object.assign(s,snapshot('active',at));
    const [pool]=s.feed.pools,[release]=s.feed.releases;
    if(mode==='future')pool.asOf=at+1;
    if(mode==='stale')pool.asOf=at-300_000;
    if(mode==='ended')Object.assign(release,{validUntil:at-1,asOf:at-100});
    if(mode==='deviation')release.deviations='Nonstandard emissions';
    await page.goto(origin+'/stake');
    await page.getByText(/Pool data and rates unavailable/).waitFor();
    assert.equal(await page.locator('.pool-metrics').count(),0);
    if(mode==='stale'){
      await page.goto(origin+'/memes/10x');
      await page.getByText(/Rates unavailable/).waitFor();
      assert.equal(await page.locator('.pool-metrics').count(),0);
    }
  }
});

test('a historical release stays open for new posts without reopening old financial entry',async t=>{
  const s=await setup(t);
  Object.assign(s,snapshot('historical'));
  await s.page.goto(s.origin);
  await s.page.locator('.holding').waitFor();
  await s.page.getByText(/Eligible posts and responses enter Earn automatically/).waitFor();
  await s.page.locator('.account a[href="/social/profile"]').waitFor();
  assert.equal(await s.page.locator('#post-url').count(),0);
});

test('switching sessions clears personal views before a delayed response and cancels private drafts',async t=>{
  const s=await setup(t);
  const {page,origin}=s;
  await page.goto(origin);
  await page.locator('.holding').waitFor();
  const pending=Promise.withResolvers(),release=Promise.withResolvers();
  await page.route('**/api/studio/portfolio',async route=>{
    const previous=s.portfolio;
    pending.resolve();
    await release.promise;
    await route.fulfill({json:previous}).catch(()=>{});
  },{times:1});
  const switchTo=async(revision,wallet)=>{
    const next=snapshot('empty');
    s.session={...next.session,revision,wallet};
    s.portfolio={...next.portfolio,...s.session};
    await page.evaluate(()=>window.dispatchEvent(new Event('studio:session-changed')));
  };
  await switchTo('b'.repeat(64),'2'.repeat(44));
  await pending.promise;
  await page.getByText(/Checking your local snapshot/).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/24,500|11111…11111/);
  await switchTo('c'.repeat(64),'3'.repeat(44));
  await page.getByText(/No token positions/).waitFor();
  release.resolve();
  await page.getByRole('button',{name:'33333…33333'}).waitFor();
  assert.equal(await page.locator('.holding').count(),0);
  await page.goto(origin+'/earn');
  await page.getByText(/Previous entry settled|Latest entry/).first().waitFor();
  assert.equal(await page.locator('#post-url').count(),0);
  await page.locator('#submit a[href="/social/compose"]').first().waitFor();
  await switchTo('d'.repeat(64),'4'.repeat(44));
  await page.getByRole('button',{name:'44444…44444'}).waitFor();
  assert.equal(await page.locator('#post-url').count(),0);
  assert.equal(await page.locator('input[type=url]').count(),0);
  await page.getByRole('button',{name:'44444…44444'}).click();
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.getByRole('link',{name:'Check address'}).waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/44444…44444|My Earn activity/i);
});
