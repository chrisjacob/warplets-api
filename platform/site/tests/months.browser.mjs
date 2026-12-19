import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {review} from './ecosystem-review.mjs';

async function setup(t){
  const s=await review();
  t.after(async()=>{await s.close();assert.deepEqual(s.errors,[])});
  return s;
}
async function view(page,name,width){
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,name);
  if(process.env.STUDIO_SCREENSHOTS){
    mkdirSync(process.env.STUDIO_SCREENSHOTS,{recursive:true});
    await page.screenshot({path:join(process.env.STUDIO_SCREENSHOTS,name+'-'+width+'.png')});
  }
}

test('footer opens an isolated 15-month catalogue and restores ordinary wallet handling on exit',async t=>{
  const s=await setup(t), {origin,page}=s;
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await page.goto(origin);
  await page.getByText('Review SOL refund',{exact:true}).waitFor();
  const requests=[];
  page.on('request',r=>{
    const u=new URL(r.url());
    // Only independent read-only community views. Never pass a sample
    // wallet, address, month, query string or portfolio observation.
    if(u.origin===origin&&r.method()==='GET'&&!u.search&&
      ['/api/studio/community/home','/api/studio/community/earn'].includes(u.pathname)&&!r.postData())return;
    if(u.origin!==origin||u.pathname.startsWith('/api/')||u.pathname.includes('wallet-adapters')||r.method()!=='GET')requests.push(u.pathname);
  });
  const demo=page.locator('footer').getByRole('group',{name:'Demo'});
  assert.equal(await demo.getByRole('button',{name:'First launch',pressed:true}).count(),1);
  await demo.getByRole('button',{name:'15 months'}).click();
  await page.locator('.newest').waitFor();
  assert.equal(await page.locator('.latest-grid a').count(),4);
  assert.equal(await page.getByText('Review SOL refund',{exact:true}).count(),0);
  await page.locator('nav').getByText('Memes',{exact:true}).click();
  await page.locator('.month-row').first().waitFor();
  assert.equal(await page.locator('.month-row').count(),15);
  const ids=await page.locator('.month-row').evaluateAll(rows=>rows.map(a=>a.pathname));
  assert.equal(new Set(ids).size,15);
  assert.equal(await page.locator('.poster-tile').count(),15);
  await page.getByRole('button',{name:'List',exact:true}).click();
  assert.equal(await page.locator('.month-thumb').count(),15);
  assert.equal(new URL(page.url()).searchParams.get('view'),'list');
  assert.equal(ids.at(-1),'/memes/10x');
  await page.getByRole('button',{name:/^History/}).click();
  assert.equal(await page.locator('.month-row').count(),5);
  await page.getByRole('searchbox',{name:'Search memes'}).fill('$10X');
  assert.equal(await page.locator('.month-row').count(),1);
  await page.locator('.month-row').click();
  await page.locator('.month-detail').waitFor();
  await page.getByRole('link',{name:/Legacy Collection/}).first().click();
  await page.locator('.edition-detail').waitFor();
  assert.equal(await page.locator('.edition-detail').getByText('Reward Period Complete').count(),1);
  await page.goto(origin+'/cards#mine');
  await page.getByRole('heading',{name:'My Cards',exact:true}).waitFor();
  await click('My portfolio');
  await page.locator('.edition-tile').first().waitFor();
  assert.equal(await page.locator('.edition-tile').count(),17);
  const search=page.getByRole('searchbox',{name:'Search My Cards'});
  const first=await page.locator('.edition-meta strong').first().innerText();
  await search.fill(first.toLowerCase());
  assert.equal(await page.locator('.edition-meta strong').first().innerText(),first);
  await search.fill('No match here');
  assert.equal(await page.locator('.edition-tile').count(),0);
  await page.getByRole('button',{name:'Reset filters'}).click();
  assert.equal(await page.locator('.edition-tile').count(),17);
  assert.equal(await search.inputValue(),'');
  assert.equal(await search.evaluate(el=>el===document.activeElement),true);
  await page.goto(origin+'/cards');
  const collections=page.getByRole('searchbox',{name:'Search collections'});
  const date=await page.locator('.edition-meta span').first().innerText();
  await collections.fill(date);
  assert.equal(await page.locator('.edition-tile').count(),1);
  await collections.fill('$10x');
  assert.equal(await page.locator('.edition-meta strong').innerText(),'$10X');
  await page.getByRole('button',{name:/^Active \d+$/}).click();
  assert.equal(await page.locator('.edition-tile').count(),0);
  await page.getByRole('button',{name:/^Legacy \d+$/}).click();
  assert.equal(await page.locator('.edition-meta strong').innerText(),'$10X');
  await page.goto(origin+'/stake#my-stakes');
  await page.locator('.pool-record').first().waitFor();
  assert.equal(await page.locator('.pool-record').count(),6);
  await page.goto(origin+'/earn?meme=10x#weekly');
  await page.locator('#results-meme').waitFor();
  assert.equal(await page.locator('#results-meme').inputValue(),'10X');
  assert.equal(await page.locator('a[href^="https://x.com/"],a[href^="https://farcaster.xyz/"]').count(),0);
  await page.goto(origin);
  await page.locator('.hold-filters').waitFor();
  assert.equal(await page.locator('.sample-holding').count(),15);
  await page.getByRole('link',{name:/View amounts/}).click();
  await page.waitForFunction(()=>{
    const y=document.querySelector('#position')?.getBoundingClientRect().top;
    return y>=40&&y<innerHeight;
  },null,{timeout:4000});
  await page.goto(origin);
  await click('Past releases');
  assert.equal(await page.locator('.sample-holding').count(),5);
  await page.locator('.sample-holding>button').last().click();
  await page.locator('.sample-amounts .claims').waitFor();
  await click('Public view');
  await page.locator('.newest').waitFor();
  assert.deepEqual(requests,[]);
  await page.goto(origin+'/memes/fries');
  await page.locator('.month-detail').waitFor();
  await demo.getByRole('button',{name:'First launch'}).click();
  await demo.getByRole('button',{name:'First launch',pressed:true}).waitFor();
  assert.equal(page.url(),origin+'/memes');
  assert.equal(await page.locator('.months-bar').count(),0);
  await page.goto(origin);
  await page.getByText('Review SOL refund',{exact:true}).waitFor();
});

test('a non-loopback host cannot opt in through tab storage or a link',async t=>{
  const {page,origin}=await setup(t);
  // Resolve this fictitious origin entirely inside the browser harness.
  await page.route('http://studio.invalid/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/v1/me')return route.fulfill({status:401,json:{}});
    if(path==='/api/studio/ecosystem')return route.fulfill({json:{simulation:false,releases:[],pools:[],posts:[]}});
    if(path!=='/'&&!path.startsWith('/assets/'))return route.abort();
    const r=await fetch(origin+path);
    await route.fulfill({status:r.status,contentType:r.headers.get('content-type'),body:Buffer.from(await r.arrayBuffer())});
  });
  await page.addInitScript(()=>sessionStorage.setItem('studio:15-month-preview:v1','collector'));
  await page.goto('http://studio.invalid/?months=15#local-preview');
  await page.locator('.hero').waitFor();
  assert.equal(await page.locator('#local-preview,.months-bar,.sample-holding,.timeline-picker').count(),0);
});

test('monthly layouts scale from narrow screens to desktop without wallet calls or spill',async t=>{
  const s=await setup(t), {origin,page}=s;
  s.session=null;
  s.feed={simulation:false,releases:[],posts:[],pools:[]};
  await page.goto(origin+'/?months=15#local-preview');
  await page.locator('.hero').waitFor();
  await page.waitForFunction(()=>document.activeElement?.id==='local-preview');
  await view(page,'footer',1440);
  assert.equal(await page.locator('.months-bar').count(),0);
  await page.getByRole('button',{name:'15 months'}).click();
  await page.locator('.newest').waitFor();
  const pages=[['/','.newest','home'],['/memes','.month-row','memes'],['/memes/10x','.month-detail','archive'],
    ['/cards','.edition-tile','collections'],['/cards?collection=10x','.edition-detail','legacy'],
    ['/stake','.pool-list-row','stake'],['/earn','#results-meme','earn']];
  for(const width of [320,390,768,1024,1440]){
    await page.setViewportSize({width,height:width<600?844:960});
    for(const [path,selector,name] of pages){
      await page.goto(origin+path);
      await page.locator(selector).first().waitFor();
      await view(page,name,width);
    }
    await page.goto(origin);
    await page.getByRole('button',{name:'My portfolio'}).click();
    await page.locator('.hold-filters').waitFor();
    await view(page,'dashboard',width);
    await page.getByRole('button',{name:'Public view'}).click();
    await page.locator('.newest').waitFor();
  }
});
