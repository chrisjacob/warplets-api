import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {build} from 'vite';
import {createStudio} from '../../studio/server.mjs';

const origin='https://app-local.10x.meme';

// Resolve the entire example locally. No network connection to the invitation host.
test('invited demo keeps one profile across timelines and never connects a wallet',async t=>{
  const site=fileURLToPath(new URL('../studio/',import.meta.url));
  const configFile=fileURLToPath(new URL('../vite.studio.config.ts',import.meta.url));
  const result=await build({root:site,configFile,mode:'studio-preview',logLevel:'silent',build:{write:false}});
  const files=new Map(result.output.map(o=>['/'+o.fileName,o.type==='chunk'?o.code:o.source]));
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const loopback='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const errors=[];
  const types={css:'text/css',js:'text/javascript',ttf:'font/ttf',webp:'image/webp',svg:'image/svg+xml',html:'text/html'};
  async function device(width,host){
    const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
    page.setDefaultTimeout(6500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const r=route.request();
      const u=new URL(r.url());
      const path=u.pathname;
      if(u.origin!==host||path.includes('wallet-adapters')){errors.push(path);return route.abort();}
      if(path.startsWith('/api/')){
        if(host!==origin&&path==='/api/v1/me')return route.fulfill({status:401,json:{}});
        if(!/^\/api\/studio\/(community(?:\/(?:home|earn))?|ecosystem|example|history|launches)$/.test(path)){
          errors.push(path);return route.abort();
        }
        const method=r.method();
        const headers=method==='POST'?{origin:loopback,'content-type':'application/json'}:{};
        const response=await route.fetch({url:loopback+path,headers});
        // The active invitation may predate preset storage. Keep that
        // member's choice in the tab and never send an unsupported write.
        if(width===390&&path.startsWith('/api/studio/community')){
          if(method==='POST'&&r.postDataJSON()?.kind==='avatar')errors.push('Legacy portrait write');
          const json=JSON.parse(await response.text(),(k,v)=>k==='avatar'||k==='avatarPresets'?undefined:v);
          return route.fulfill({response,json});
        }
        return route.fulfill({response});
      }
      const key=path.startsWith('/assets/')?path:'/index.html';
      const body=files.get(key);
      if(!body){errors.push(key);return route.abort();}
      return route.fulfill({contentType:types[key.split('.').at(-1)],body:Buffer.from(body)});
    });
    return page;
  }
  const other=await device(390,'https://studio.invalid');
  await other.addInitScript(()=>sessionStorage.setItem('studio:demo-months:v1','collector'));
  await other.goto('https://studio.invalid/?months=15');
  await other.locator('.hero').waitFor();
  assert.equal(await other.locator('.timeline-picker,.sample-holding').count(),0);
  assert.equal(await other.locator('header .manual').getAttribute('href'),'https://docs.10x.meme/');
  for(const width of [320,390,1366]){
    const page=await device(width,origin);
    await page.goto(origin);
    await exercise(page,origin);
    await page.close();
  }
  assert.deepEqual(errors,[]);
});

async function exercise(page,origin) {
  const button=name=>page.getByRole('button',{name,exact:true});
  const header=page.locator('header');
  const login=header.getByRole('link',{name:'Sign in'});
  const profile=header.getByRole('link',{name:'My profile'});
  const holding=page.locator('.sample-holding');
  const timeline=page.locator('footer').getByRole('group',{name:'Demo'});
  async function choose(label){
    const choice=timeline.getByRole('button',{name:label,exact:true});
    await choice.scrollIntoViewIfNeeded();
    assert.ok(await choice.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'Footer choice is reachable above mobile navigation');
    await choice.click();
    await timeline.getByRole('button',{name:label,pressed:true}).waitFor();
  }
  const width=async()=>{
    assert.doesNotMatch(await page.locator('body').innerText(),/local preview|demo (sign-in|code|profile)|sample (wallet|collector)|[♡♥↗↓→←↩]/i);
    assert.equal(await header.locator('a[href="/"]').count(),1);
    assert.equal(await page.locator('header .timeline-picker,.months-bar').count(),0);
    assert.equal(await timeline.getByRole('button').count(),3);
    assert.equal(await timeline.getByRole('button',{pressed:true}).count(),1);
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),page.viewportSize().width,page.url());
  };
  await login.waitFor();
  assert.equal(await header.getByRole('link',{name:'Documentation'}).getAttribute('href'),'https://docs-local.10x.meme/');
  assert.equal(await page.locator('footer').getByRole('link',{name:'Terms',exact:true}).getAttribute('href'),'https://docs-local.10x.meme/safety/terms/');
  await width();
  await login.click();
  const alias=await page.getByLabel('Username').inputValue();
  assert.match(alias,/^Orbit[a-f0-9]{6}$/);
  const age=page.getByLabel('I am at least 18 years old.');
  assert.equal(await age.isChecked(),false);
  assert.equal(await button('Continue').isDisabled(),true);
  await width();
  await age.check();
  await button('Continue').click();
  await button('Confirm code').click();
  const dashboard=page.getByRole('heading',{name:/My 10X/});
  const empty=page.getByText('No token positions or claims in this snapshot.');
  await dashboard.waitFor();
  await empty.waitFor();
  await page.getByText('Welcome back, '+alias,{exact:false}).waitFor();
  await width();
  const portrait=async link=>link.locator('.profile-avatar').getAttribute('data-avatar');
  const original=await portrait(profile);
  assert.equal(await portrait(page.locator('.account-person')),original);
  const choice=original==='0'?'15':'0';
  await profile.click();
  await button('Change avatar').click();
  const picker=page.getByRole('dialog',{name:'Choose an avatar'});
  assert.equal((await picker.innerText()).includes('this tab'),page.viewportSize().width===390);
  assert.equal(await picker.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await picker.locator('input[name=portrait][value="'+choice+'"]').locator('..').click();
  await button('Save avatar').click();
  await picker.waitFor({state:'hidden'});
  assert.equal(await portrait(profile),choice);
  await page.goto(origin);
  await empty.waitFor();
  assert.equal(await portrait(page.locator('.account-person')),choice);
  await choose('15 months');
  await holding.first().waitFor();
  assert.equal(await holding.count(),15);
  assert.equal(await timeline.getByRole('button',{name:'15 months'}).getAttribute('aria-pressed'),'true');
  await page.getByText('Welcome back, '+alias,{exact:false}).waitFor();
  await width();
  for(const [path,selector,count] of [['/memes','.month-row',15],['/cards#mine','.edition-tile',17],
      ['/stake#my-stakes','.pool-record',6],['/earn','.earn-results',1]]){
    await page.goto(origin+path);
    await page.locator(selector).first().waitFor();
    assert.equal(await page.locator(selector).count(),count,path);
    await profile.waitFor();
    await width();
    if(path==='/cards#mine'){
      await choose('First launch');
      await page.locator('.card-page:not(.monthly-cards)').waitFor();
      assert.equal(await page.locator(selector).count(),0);
      await choose('15 months');
      await page.locator(selector).first().waitFor();
    }
  }
  // The weekly archive loads after the current results and moves the footer.
  await page.locator('#results-meme').waitFor();
  assert.equal(await page.locator('#results-meme optgroup option').count(),15);
  await choose('60 months');
  for(const [path,selector,count] of [['/','.sample-holding',60],['/memes','.month-row',60],['/cards#mine','.edition-tile',62],
      ['/stake#my-stakes','.pool-record',6],['/earn','.earn-results',1]]){
    await page.goto(origin+path);
    await page.locator(selector).first().waitFor();
    assert.equal(await page.locator(selector).count(),count,path);
    await profile.waitFor();
    assert.equal(await portrait(profile),choice);
    await width();
    if(path==='/memes'){
      const filter=page.getByRole('searchbox',{name:'Search memes'});
      await filter.fill('quantum');
      assert.equal(await page.locator('.month-row').count(),1);
      assert.equal(await page.locator('.month-row').getAttribute('id'),'release-both');
      await filter.fill('Fork');
      await page.locator('#release-grave').click();
      await page.locator('.month-detail .remix').waitFor();
      assert.match(await page.locator('.month-detail .remix').innerText(),/Fork/);
      await page.locator('.month-art').evaluate(image=>image.decode());
      assert.equal(await page.locator('.month-art').evaluate(image=>image.naturalWidth),500);
    }
  }
  await page.locator('#results-meme').waitFor();
  assert.equal(await page.locator('#results-meme optgroup option').count(),60);
  await page.goto(origin+'/social');
  await page.getByRole('link',{name:alias,exact:true}).first().waitFor();
  await page.goto(origin+'/social/compose');
  const editor=page.locator('textarea').first();
  await editor.fill('Keep this draft');
  assert.equal(await portrait(page.locator('.composer-byline')),choice);
  await choose('First launch');
  assert.equal(await editor.inputValue(),'Keep this draft');
  // The same tab can return to unfinished work. Publication consent must
  // be explicit again, and the change of timeline must survive navigation.
  await page.locator('.assent input').check();
  await header.locator('a[href="/memes"]').click();
  await page.waitForURL(origin+'/memes');
  await page.locator('main h1').first().waitFor();
  await timeline.getByRole('button',{name:'First launch',pressed:true}).waitFor();
  assert.equal(await page.locator('.month-row').count(),0);
  await page.goBack();
  await editor.waitFor();
  assert.equal(await editor.inputValue(),'Keep this draft');
  assert.equal(await page.locator('.assent input').isChecked(),false);
  await page.reload();
  await editor.waitFor();
  assert.equal(await editor.inputValue(),'');
  await page.goto(origin);
  await empty.waitFor();
  await profile.click();
  await page.getByRole('heading',{name:new RegExp(alias,'i')}).waitFor();
  await button('Sign out').click();
  await login.waitFor();
  await page.goto(origin);
  await page.locator('.hero').waitFor();
  await choose('15 months');
  await holding.first().waitFor();
  assert.equal(await holding.count(),15);
  await page.goto(origin+'/memes/fries');
  await page.locator('.month-detail').waitFor();
  await choose('First launch');
  await page.waitForURL(origin+'/memes');
  assert.equal(await page.locator('#timeline-options button').first().getAttribute('aria-pressed'),'true');
}
