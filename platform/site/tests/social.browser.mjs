import {test} from 'node:test';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';
import briefs from '../../studio/community/memes.json' with {type:'json'};

async function setup(t){
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch(process.env.BROWSER_EXE?{executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  const errors=[];
  t.after(async()=>{await browser.close();await new Promise(resolve=>server.close(resolve));assert.deepEqual(errors,[]);});
  const page=await browser.newPage({viewport:{width:390,height:850},reducedMotion:'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(7500);
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin||/wallet-adapters|\/api\/v1\/auth|\/api\/studio\/portfolio/.test(url.pathname)){
      errors.push(url.pathname);return route.abort();
    }
    return route.continue();
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))errors.push(m.text());});
  return {page,origin};
}
const get=(page,role,name)=>page.getByRole(role,{name,exact:true});
async function fit(page,width,label){
  await page.evaluate(()=>document.fonts.ready);
  if(process.env.STUDIO_SCREENSHOTS){
    mkdirSync(process.env.STUDIO_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:join(process.env.STUDIO_SCREENSHOTS,'community-'+label+'-'+width+'.png')});
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,label+' overflow at '+width);
}

test('T01, T22, 73 · six routes, header Home, narrow text, motion, public topics and history',async t=>{
  const {page,origin}=await setup(t);
  for(const width of [1440,390,320,768,1024]){
    await page.setViewportSize({width,height:860});
    await page.goto(origin+'/social');
    await page.locator('.idea').first().waitFor();
    await fit(page,width,'feed');
    assert.deepEqual(await page.locator('nav a:visible').allTextContents(),
      ['Social','Memes','Cards','Stake','Earn']);
    assert.equal(await page.locator('header a[href="/"]:visible').count(),1);
    assert.equal(await page.locator('header .logo').getAttribute('aria-label'),'10X.meme home');
    assert.equal(await page.locator('nav [aria-current]').innerText(),'Social');
    const prompt=page.getByRole('complementary',{name:'Creative challenge'});
    await prompt.getByRole('heading',{name:'Outrun the drone.'}).waitFor();
    const art=prompt.getByRole('img');
    await art.evaluate(async img=>{img.loading='eager';await img.decode();});
    assert.equal(await art.evaluate(img=>img.naturalWidth),1536);
    assert.equal(await prompt.locator('a[download]').getAttribute('href'),await art.getAttribute('src'));
    assert.equal(await prompt.locator('a.link').getAttribute('href'),'/social/compose?tag=pico');
    assert.equal(await page.locator('.reaction-row').first().locator('svg').count()>=3,true);
    assert.doesNotMatch(await page.locator('body').innerText(),/local preview|robot Olympics|made the Olympics|[♡♥↩↗]/i);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.className),'skip');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
    await get(page,'link','Latest').click();
    await page.locator('.idea').first().waitFor();
    await page.goBack();await page.locator('.idea').first().waitFor();
    await page.goto(origin+'/social/post/lunar-relay');
    await page.locator('.idea').first().waitFor();
    await fit(page,width,'shared');
    assert.equal(await page.locator('dialog[open]').count(),0);
    if(width===320){
      await page.evaluate(()=>{document.documentElement.style.fontSize='200%';});
      await fit(page,width,'large');
    }
  }
});
test('T01–04, 73 · follow a shared post into a topic, publish once, return from inbox and find the same result',async t=>{
  const {page,origin}=await setup(t);
  await page.goto(origin+'/social/post/telescope?via=share');
  await page.getByRole('link',{name:'Source',exact:true}).waitFor();
  await page.getByRole('link',{name:'#Big ideas'}).first().click();
  await page.locator('.topic-context').waitFor();
  await page.getByRole('link',{name:/New post/}).click();
  await page.getByLabel('Username').waitFor();
  assert.equal(new URL(page.url()).pathname,'/social/compose');
  await page.getByLabel('Username').fill('SpaceArtist');
  await page.getByLabel('I am at least 18 years old.').check();
  await get(page,'button','Continue with email').click();
  await get(page,'button','Confirm code').click();
  const body=page.getByLabel('Your contribution');
  await body.fill('What if an orchestra of satellites played music using the northern lights?');
  await get(page,'button','Article').click();
  await get(page,'button','Space').click();
  await get(page,'button','Robotics').click();
  assert.equal(await page.locator('.tag-picker [aria-pressed=true]').count(),3);
  await fit(page,390,'composer');
  const publish=get(page,'button','Publish post');
  assert.equal(await publish.isDisabled(),true);
  await page.locator('.assent input').check();
  await publish.click();await page.waitForURL(/\/social\/post\/.+#share$/);
  const permalink=page.url().split('#')[0],id=permalink.split('/').at(-1);
  await get(page,'button','Dismiss').click();
  await page.getByRole('link',{name:/Inbox/}).first().click();
  await page.locator('a[href="/social/post/'+id+'"]').first().click();
  await page.waitForURL(permalink);
  assert.equal(page.url(),permalink);
  await page.getByRole('link',{name:'View score'}).click();
  await page.locator('#score-'+id).waitFor();
  assert.equal(await page.locator('#score-'+id).count(),1);
  await page.goto(origin+'/memes/10x');
  await page.getByRole('link',{name:/See all posts about/}).click();
  await page.locator('a[href="/social/post/'+id+'"]').first().click();
  await page.waitForURL(permalink);
  assert.equal(page.url(),permalink);
  await page.goto(origin+'/social?tag=pico');
  await page.locator('.idea').filter({hasText:'an orchestra of satellites'}).waitFor();
  await page.reload();await page.locator('.idea').filter({hasText:'an orchestra of satellites'}).waitFor();
});

for(const legacy of [false,true])test('Monthly topics and single publication on '+(legacy?'an existing subject feed':'a release feed'),async t=>{
  const {page,origin}=await setup(t);
  const item=briefs[14],id=item.ticker.toLowerCase(),later=briefs.at(-1);
  const reads=[],writes=[];
  await page.route('**/api/studio/community',async route=>{
    const input=route.request().postDataJSON();
    if(input.context.meme)reads.push([input.context.tag,input.context.meme]);
    if(input.kind==='publish')writes.push(input.tags);
    if(!legacy)return route.fallback();
    // A long-lived session knows the original subjects only. It neither
    // reads the new filter field nor advertises release-specific writes.
    delete input.context.meme;
    const response=await route.fetch({postData:JSON.stringify(input)});
    const json=await response.json();
    delete json.releaseTags;
    return route.fulfill({response,json});
  });
  await page.goto(origin+'/social');
  const timeline=page.locator('footer');
  await timeline.getByRole('button',{name:'15 months',exact:true}).click();
  await timeline.getByRole('button',{name:'15 months',pressed:true}).waitFor();
  await page.goto(origin+'/social?tag='+id);
  await get(page,'heading',item.topic+'.').waitFor();
  await page.locator('.mobile-topics summary').click();
  const topics=page.locator('.mobile-topics');
  await topics.getByRole('searchbox').fill('$'+later.ticker);
  assert.equal(await topics.locator('a[href="/social?tag='+later.ticker.toLowerCase()+'"]').count(),0);
  await topics.getByRole('searchbox').fill(item.character);
  await topics.locator('a[href="/social?tag='+id+'"]').waitFor();
  await topics.locator('summary').click();
  await fit(page,390,'creative-topic');
  await page.locator('.creative-brief .link').click();
  await page.getByLabel('Username').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('tag'),id);
  await page.getByLabel('Username').fill('SkyParcel');
  await page.getByLabel('I am at least 18 years old.').check();
  await get(page,'button','Continue with email').click();
  await get(page,'button','Confirm code').click();
  const body=page.getByLabel('Your contribution');
  await body.waitFor();
  assert.equal(await body.getAttribute('placeholder'),item.prompt);
  assert.equal(await get(page,'button',item.topic).getAttribute('aria-pressed'),'true');
  await page.getByRole('searchbox',{name:'Find a Meme'}).fill('$'+briefs[1].ticker);
  await get(page,'button',briefs[1].topic).waitFor();
  assert.equal(await page.locator('.tag-picker [aria-pressed=true]').count(),1);
  const text='Somewhere above the city, the last delivery drone is waiting for a traffic light to turn green.';
  await body.fill(text);
  await page.locator('.assent input').check();
  await get(page,'button','Publish post').click();
  await page.waitForURL(/\/social\/post\/.+#share$/);
  await get(page,'button','Dismiss').click();
  assert.deepEqual(writes,[[legacy?item.tag:id]]);
  await page.goto(origin+'/social?tag='+id);
  await page.locator('.idea').filter({hasText:text}).waitFor();
  assert.ok(reads.length>0&&reads.every(([tag,key])=>key===id&&tag===item.tag));
  await timeline.getByRole('button',{name:'60 months',exact:true}).click();
  await timeline.getByRole('button',{name:'60 months',pressed:true}).waitFor();
  await page.goto(origin+'/social?tag='+later.ticker.toLowerCase());
  await get(page,'heading',later.topic+'.').waitFor();
  await page.locator('.creative-brief .link').click();
  assert.equal(await get(page,'button',later.topic).getAttribute('aria-pressed'),'true');
});

test('T02, T05, T22 · linked Earn composer, exact Unicode limit, safe native still and no external embed request',async t=>{
  const {page,origin}=await setup(t);
  await page.goto(origin+'/earn?meme=pico#submit');
  await page.locator('.earn-opening .action').click();
  await page.waitForURL(origin+'/social/compose?tag=pico');
  assert.equal(new URL(page.url()).search,'?tag=pico');
  await page.getByLabel('Username').waitFor();
  assert.equal(await page.getByRole('link',{name:/Create profile or sign in/}).count(),0);
  await page.getByLabel('Username').fill('StarSurvey');
  await page.getByLabel('I am at least 18 years old.').check();
  await get(page,'button','Continue with email').click();
  await get(page,'button','Confirm code').click();
  await get(page,'button','Article').click();
  assert.equal(await get(page,'button','Robotics').getAttribute('aria-pressed'),'true');
  const body=page.getByLabel('Your contribution');
  await body.fill('🔴🌕'.repeat(5000));
  await page.getByText('Images, video and sources',{exact:true}).click();
  const file=page.locator('input[type=file]');
  await file.setInputFiles({name:'not-real.png',mimeType:'image/png',buffer:Buffer.from('wrong format')});
  await page.getByText('This file does not match its image format.').waitFor();
  const frame=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=400;canvas.height=200;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#559966';ctx.fillRect(0,0,400,200);
    return canvas.toDataURL().split(',')[1];
  });
  await file.setInputFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from(frame,'base64')});
  const description='Green rectangle representing the field';
  await page.getByLabel('Description for image 1').fill(description);
  await page.getByLabel('Prerecorded YouTube video').fill('https://youtu.be/Abcde012345');
  await page.locator('.assent input').check();
  await get(page,'button','Publish post').click();
  await page.waitForURL(/\/social\/post\/.+#share$/);
  await page.getByText(/Video hidden until/).waitFor();
  const still=page.getByRole('img',{name:description});
  await still.scrollIntoViewIfNeeded();
  assert.equal(await still.evaluate(async e=>{await e.decode();return e.naturalWidth;}),320);
  assert.equal(Array.from(await page.locator('.native span').first().textContent()).length,10000);
  await fit(page,390,'media');
  const permalink=page.url().split('#')[0];
  await page.goto(origin+'/social?feed=latest');
  const tile=page.locator('.idea').filter({hasText:'StarSurvey'}).first();
  await tile.getByText('Read article').click();
  await page.waitForURL(permalink);
  assert.equal(page.url(),permalink);
  await page.locator('.native span').first().waitFor();
  assert.equal(Array.from(await page.locator('.native span').first().textContent()).length,10000);
});
