// All identity and contribution records are disposable and local to each test.
import {test} from 'node:test';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

const role=(page,kind,name)=>page.getByRole(kind,{name,exact:true});
const link=(page,name)=>role(page,'link',name);
const button=(page,name)=>role(page,'button',name);
const nav=(page,path)=>page.locator('nav a[href="'+path+'"]');
const frame=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));

async function setup(t,width=390){
  const server=createStudio({accessFile:null,communityFile:':memory:'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const errors=[],writes=[];
  t.after(async()=>{
    await browser.close();
    await new Promise(done=>server.close(done));
    assert.deepEqual(errors,[]);
  });
  async function open(){
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width,height:844},hasTouch:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(7500);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{
      if(m.type()==='error'&&!/401 \(Unauthorized\)/.test(m.text()))errors.push(m.text().slice(0,70));
    });
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      const deny=()=>{errors.push('Unexpected request');return route.abort();};
      if(url.origin!==origin||/wallet-adapters|\/auth\/|\/trial\//.test(url.pathname))return deny();
      if(request.method()==='GET')return route.continue();
      if(request.method()!=='POST'||url.pathname!=='/api/studio/community')return deny();
      const {kind,cc0,ageConfirmed}=request.postDataJSON();
      if(!['challenge','verify','publish','view','read','rehearse','pixels'].includes(kind))return deny();
      if(kind==='publish'&&!cc0||kind==='challenge'&&!ageConfirmed)return deny();
      if(!['view','read','pixels'].includes(kind))writes.push(kind);
      return route.continue();
    });
    return page;
  }
  return {origin,writes,open,page:await open()};
}
async function signIn(page,name){
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('I am at least 18 years old.').tap();
  await button(page,'Continue with email').tap();
  await button(page,'Confirm code').press('Enter');
}
async function write(page,text){
  const body=page.getByLabel('Your contribution');
  await body.fill(text);
  const cc0=page.locator('.assent input');
  assert.equal(await cc0.isChecked(),false);
  await cc0.tap();
  return button(page,'Publish post');
}

test('Return to the exact older result, without a second post or another person’s breakdown',async t=>{
  const {page,open,origin,writes}=await setup(t);
  await page.goto(origin+'/social/compose?tag=pico');
  await signIn(page,'NightOrbit');
  const first='My solar robot rebuilds an abandoned mountain trail one step at a time. Where should the first switchback go?';
  const texts=[first,'Can a repair drone read an old station map by tracing the grooves of every train that once arrived there?',
    'If the first space garden faced a year of winter, I would train a machine to grow sunlight from comet dust.'];
  const routes=[];
  for(const text of texts){
    if(routes.length)await page.goto(origin+'/social/compose?tag=pico');
    await (await write(page,text)).tap();
    await page.locator('.single-story .idea').waitFor();
    routes.push(page.url().split('#')[0]);
  }
  await page.goto(routes[0]);
  await link(page,'View score').tap();
  const id=routes[0].split('/').at(-1);
  await page.locator('#score-'+id+'[open] summary').waitFor();
  assert.equal(await page.locator('#score details').count(),3);
  assert.equal(await page.locator('#score details[open]').count(),1);
  await page.waitForFunction(()=>document.activeElement?.matches('#score details[open] summary'));
  assert.ok(await page.locator('#score details[open] summary').evaluate(el=>{
    const y=el.getBoundingClientRect().top;return y>40&&y<innerHeight;
  }));
  const score=page.url();
  assert.equal(new URL(score).hash,'#score-'+id);
  await page.goBack();
  await page.locator('.single-story .idea').getByText(first).waitFor();
  assert.equal(page.url(),routes[0]);
  assert.equal(await link(page,'View score').evaluate(el=>document.activeElement===el),true);
  await page.goForward();
  await page.locator('#score-'+id+'[open]').waitFor();
  await page.locator('.personal-result').filter({has:page.locator('#score-'+id)}).getByText('Read post').tap();
  await page.locator('.single-story .idea').getByText(first).waitFor();
  const other=await open();
  await other.goto(score);
  const start=other.locator('#score').getByText('Sign in or create a profile');
  await start.tap();
  await signIn(other,'OtherOrbit');
  await other.getByText(/This score is unavailable/).waitFor();
  assert.equal(await other.locator('#score details,.earn-personal .earn-score').count(),0);
  assert.equal(other.url(),score);
  // Render the two other assessment states without changing service clocks
  // or settling an award. Only the signed-in test author's row is altered.
  let pending=true;
  await page.route(origin+'/api/studio/community',async route=>{
    const input=route.request().postDataJSON();
    if(input.kind!=='read'||input.context.score!==id)return route.fallback();
    const response=await route.fetch({maxRedirects:0});
    const json=await response.json();
    const record=json.mine.find(row=>row.id===id);
    Object.assign(record.score,pending?{eligible:false,reason:'Awaiting assessment'}:{mature:true,provisional:false});
    await route.fulfill({response,json});
  });
  await page.goto(score);
  await page.locator('#score details[open]').getByText(/Under review. Your score is pending./).waitFor();
  pending=false;
  await page.reload();
  await page.locator('#score details[open]').getByText(/Final weekly results follow integrity checks./).waitFor();
  assert.deepEqual(writes,['challenge','verify','publish','publish','publish','challenge','verify']);
});

test('Guest response stays attached to its parent. Slow reads, malformed reply and a double tap never submit twice',async t=>{
  const {page,origin,writes}=await setup(t,320);
  await page.goto(origin+'/social/post/lunar-relay');
  const respond=page.locator('.single-story .reaction-row a').filter({hasText:'Respond'}).first();
  await respond.waitFor();
  let fail=true,attempts=0;
  const release=Promise.withResolvers();
  await page.route('**/api/studio/community',async route=>{
    const body=route.request().postDataJSON();
    if(body.kind==='read'&&body.context.page==='compose'){
      await release.promise;
    }
    if(body.kind==='publish'&&fail){
      fail=false;
      return route.fulfill({status:200,contentType:'application/json',body:'{'});
    }
    if(body.kind==='publish'){
      attempts++;
      await new Promise(done=>setTimeout(done,550));
    }
    return route.fallback();
  });
  await Promise.all([page.waitForRequest(req=>req.url()===origin+'/api/studio/community'&&
    req.method()==='POST'&&req.postDataJSON().context?.page==='compose'),respond.tap()]);
  await frame(page);
  assert.equal(await page.locator('.single-story h1').isVisible(),true);
  assert.equal(await page.locator('main .route-shell').count(),0);
  release.resolve();
  await page.getByLabel('Username').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('parent'),'lunar-relay');
  await signIn(page,'PilotBlue');
  await page.locator('.write-post blockquote').waitFor();
  const body=page.getByLabel('Your contribution');
  const text='I would add a solar powered relay at the top of this climb to stream the final lap from the moon.';
  await body.fill(text);
  const check=page.locator('.assent input');
  await check.tap();
  const submit=button(page,'Publish response');
  await submit.tap();
  await page.getByText(/Publication unconfirmed/).waitFor();
  assert.equal(await body.inputValue(),text);
  assert.equal(await check.isChecked(),false);
  assert.equal(await submit.isDisabled(),true);
  // The first request was intercepted before it reached the disposable service.
  await check.tap();
  await submit.scrollIntoViewIfNeeded();
  const box=await submit.boundingBox();
  const point=[box.x+box.width/2,box.y+box.height/2];
  await page.touchscreen.tap(...point);
  await page.touchscreen.tap(...point);
  await page.locator('.single-story .idea').getByText(text).waitFor();
  assert.equal(await page.locator('blockquote a[href="/social/post/lunar-relay"]').count(),1);
  assert.equal(attempts,1);
  assert.deepEqual(writes,['challenge','verify','publish']);
});

for(const width of [320,390,1440]){
  test('Second-page topic, order, cursor, focus and scroll survive both Back actions at '+width,async t=>{
    const {page,origin,writes}=await setup(t,width);
    // Duplicate only the rendered feed fixtures. The selected item opens a
    // real seed permalink. No extra posts or views enter the service.
    let cursor=false;
    await page.route('**/api/studio/community',async route=>{
      const {kind,context:q}=route.request().postDataJSON();
      if(kind!=='read'||q.page!=='feed')return route.fallback();
      const response=await route.fetch({maxRedirects:0});
      const json=await response.json();
      if(!q.before)return route.fulfill({response,json:{...json,before:1000,after:'seed-cursor'}});
      cursor=q.after==='seed-cursor'&&q.tag==='pico'&&q.feed==='latest';
      const initial=await page.request.post(origin+'/api/studio/community',{maxRedirects:0,
        headers:{origin},data:{kind:'read',context:{page:'feed',feed:'latest',tag:'pico'}}});
      const rows=(await initial.json()).posts;
      const posts=Array.from({length:16},(_,i)=>({...rows[0],id:'example-'+i}));
      posts[8]=rows[0];
      return route.fulfill({response,json:{...json,posts}});
    });
    await page.goto(origin+'/social?tag=pico&feed=latest');
    await link(page,'Older posts').tap();
    const item=page.locator('.stream .idea .native').nth(8);
    await item.waitFor();
    assert.ok(cursor);
    const feed=page.url();
    await page.evaluate(()=>document.fonts.ready);
    await item.evaluate(el=>el.scrollIntoView({block:'center'}));
    await frame(page);
    const y=await page.evaluate(()=>scrollY);
    assert.ok(y>800);
    for(const method of ['button','browser']){
      await item.press('Enter');
      await page.locator('.single-story .idea').first().waitFor();
      if(method==='button')await page.locator('.single-story .social-heading a[data-return]').tap();
      else await page.goBack();
      await item.waitFor();
      await frame(page);
      assert.equal(page.url(),feed);
      assert.equal(await item.evaluate(el=>el===document.activeElement),true);
      assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<=8);
      assert.equal(await link(page,'Latest').getAttribute('aria-current'),'page');
    }
    await page.goto(origin+'/social/post/lunar-relay');
    await page.locator('.single-story .social-heading a[data-return]').tap();
    await page.waitForURL(origin+'/social');
    assert.deepEqual(writes,[]);
  });
}

test('A delayed community feed keeps the Home footer touch target in place',async t=>{
  const {page,origin,writes}=await setup(t);
  await page.goto(origin+'/memes');
  for(const width of [320,360,390,850,851,1440])for(const light of [false,true])for(const months of [15,60]){
    const gate=Promise.withResolvers();
    let reads=0;
    const summary=origin+'/api/studio/community/home';
    await page.route(summary,async route=>{reads++;await gate.promise;await route.fallback();});
    await page.setViewportSize({width,height:width===1440?960:844});
    await page.evaluate(({light,months})=>{
      localStorage.setItem('studio:light',light?'1':'0');
      sessionStorage.setItem('studio:15-month-preview:v1',months===15?'public':'public60');
    },{light,months});
    const target=button(page,'My portfolio');
    let point;
    try{
      await page.goto(origin);
      await page.waitForFunction(light=>document.documentElement.hasAttribute('data-daylight')===light,light);
      await page.locator('.selection-preview').waitFor();
      assert.equal(await page.locator('.month-counts a[href="/memes"] b').innerText(),String(months));
      assert.equal(await link(page,'See all posts').getAttribute('href'),'/social');
      await target.scrollIntoViewIfNeeded();
      await page.evaluate(()=>document.fonts.ready);
      await frame(page);
      point=await target.boundingBox();
    }finally{gate.resolve();}
    await page.locator('.selections-grid article').first().waitFor();
    await frame(page);
    const current=await target.boundingBox();
    assert.ok(Math.abs(point.y-current.y)<2,'Footer moved at '+width+'px, '+months+' months');
    assert.ok(await target.evaluate((el,{x,y,width,height})=>
      el.contains(document.elementFromPoint(x+width/2,y+height/2)),point));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.equal(reads,1);
    await page.unroute(summary);
  }
  assert.deepEqual(writes,[]);
});

for(const months of [15,60])test('Search all '+months+' positions, review one, return, then inspect a withdrawal',async t=>{
  const {page,origin,writes}=await setup(t,320);
  await page.goto(origin);
  await button(page,months+' months').tap();
  // Check the public timeline and the optional feed before the next touch.
  await page.locator('.selections-grid').waitFor();
  assert.equal(await page.locator('.month-counts a[href="/memes"] b').innerText(),String(months));
  await button(page,'My portfolio').tap();
  const search=role(page,'searchbox','Find a holding');
  await search.waitFor();
  const count=()=>page.locator('.sample-holding:visible').count();
  assert.equal(await count(),8);
  assert.equal(await page.locator('.sample-amounts').count(),0);
  assert.equal(await page.locator('.asset-summary strong').first().innerText(),String(months));
  await button(page,'Show all '+months+' holdings').press('Enter');
  await page.waitForFunction(()=>document.activeElement?.closest('.sample-holding')!==null);
  assert.equal(await count(),months);
  await button(page,'Show fewer').press('Enter');
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  await search.fill('$10X');
  assert.equal(await count(),1);
  await page.locator('.sample-holding:visible > button').tap();
  const detail=page.locator('.sample-amounts');
  assert.match(await detail.innerText(),/Liquid in wallet.*Staked.*Unvested presale.*Available to claim/is);
  const view=link(page,'View $10X');
  await view.press('Enter');
  await page.locator('.month-detail').waitFor();
  await page.goBack();
  await detail.waitFor();
  assert.ok(await view.evaluate(el=>el===document.activeElement));
  assert.equal(await search.inputValue(),'$10X');
  await search.fill('zzquasarzz');
  await page.getByText('No holdings match these filters.').waitFor();
  assert.equal(await count(),0);
  await button(page,'Reset filters').tap();
  assert.equal(await search.inputValue(),'');
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  await button(page,'Staked').tap();
  assert.equal(await count(),6);
  await page.locator('.sample-holding:visible > button').first().tap();
  const ticker=await page.locator('.sample-holding:visible > button strong').first().innerText();
  await link(page,'Manage or withdraw').tap();
  const pool=page.locator('.pool-list-row[aria-expanded=true]');
  await pool.waitFor();
  assert.equal(await pool.locator('b').first().innerText(),ticker);
  assert.equal(await button(page,'My stakes').getAttribute('aria-pressed'),'true');
  await button(page,'Unstake').tap();
  await button(page,'Unstake all').waitFor();
  assert.ok(await button(page,'Unstake unavailable').isDisabled());
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  assert.deepEqual(writes,[]);
});

test('Unknown topic has an exit. Expiry reminder shows only the earliest open personal award',async t=>{
  const {page,open,origin,writes}=await setup(t,390);
  await page.goto(origin+'/social?tag=not-a-current-meme');
  await page.getByText('This topic is unavailable.').waitFor();
  await link(page,'See all posts').tap();
  await link(page,'Join or sign in').tap();
  await signIn(page,'AwardOrbit');
  await page.locator('.social-person').waitFor();
  await nav(page,'/earn').tap();
  const banner=page.locator('.earn-opening a[href="#claims"]').filter({hasText:'First deadline'});
  const load=button(page,'Explore award history');
  await load.waitFor();
  assert.equal(await banner.count(),0);
  await load.tap();
  await banner.waitFor();
  const date=(await banner.innerText()).match(/\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d UTC/)[0];
  await banner.tap();
  const award=page.locator('.earn-lines li').first();
  assert.ok((await award.innerText()).includes('Deadline '+date));
  assert.match(await award.innerText(),/Expires within 7 days/);
  const guest=await open();
  await guest.goto(origin+'/earn');
  await link(guest,'Sign in to see awards').waitFor();
  assert.equal(await guest.getByText(/First deadline/).count(),0);
  assert.deepEqual(writes,['challenge','verify','rehearse']);
});

test('A restored source and image stay visible. An upload failure requires a choice and fresh consent',async t=>{
  const {page,origin,writes}=await setup(t,390);
  await page.goto(origin+'/social/compose?tag=pico');
  await signIn(page,'MoonOrbit');
  const field=page.getByLabel('Your contribution');
  const text='Could the next space station be printed on Earth and folded like a paper crane for transport?';
  await field.fill(text);
  await page.getByText('Images, video and sources',{exact:true}).tap();
  const source=page.getByLabel('Direct source');
  const url='https://arxiv.org/abs/2301.00001';
  await source.fill(url);
  const choose=page.locator('input[type=file]');
  const consent=page.locator('.assent input');
  const submit=button(page,'Publish post');
  const check=async()=>{
    await nav(page,'/memes').tap();
    await page.locator('main h1').filter({hasText:'Memes'}).waitFor();
    await page.goBack();
    await source.waitFor();
    assert.equal(await source.inputValue(),url);
    assert.equal(await field.inputValue(),text);
    assert.equal(await consent.isChecked(),false);
    assert.equal(await submit.isDisabled(),true);
  };
  await consent.tap();
  await check();
  const buffer=await page.screenshot({clip:{x:3,y:3,width:32,height:32}});
  await choose.setInputFiles({name:'fixture.png',mimeType:'image/png',buffer});
  const alt=page.getByLabel('Description for image 1');
  await alt.fill('A square preview.');
  await consent.tap();
  await check();
  assert.ok(await alt.isVisible());
  assert.equal(await alt.inputValue(),'A square preview.');
  await page.route('**/api/studio/community',route=>route.request().postDataJSON().kind==='pixels'?
    route.fulfill({status:200,json:{compact:true}}):route.fallback());
  await choose.setInputFiles({name:'interrupted.png',mimeType:'image/png',buffer});
  await page.getByText(/didn’t finish uploading/).waitFor();
  await check();
  await consent.tap();
  assert.equal(await submit.isDisabled(),true);
  await button(page,'continue without it').tap();
  assert.equal(await consent.isChecked(),false);
  assert.equal(await submit.isDisabled(),true);
  assert.deepEqual(writes,['challenge','verify']);
});
