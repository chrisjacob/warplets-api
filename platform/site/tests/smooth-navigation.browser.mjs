import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {build} from 'vite';
import {createStudio} from '../../studio/server.mjs';

const origin='https://app-local.10x.meme';
const types={css:'text/css',js:'text/javascript',ttf:'font/ttf',webp:'image/webp',svg:'image/svg+xml',html:'text/html'};

// Build the invitation variant in memory. Its apparent HTTPS origin never leaves the browser.
test('Studio keeps a visible page and one document through navigation and history',async t=>{
  const root=fileURLToPath(new URL('../studio/',import.meta.url));
  const configFile=fileURLToPath(new URL('../vite.studio.config.ts',import.meta.url));
  const result=await build({root,configFile,mode:'studio-preview',logLevel:'silent',build:{write:false}});
  const files=new Map(result.output.map(o=>['/'+o.fileName,o.type==='chunk'?o.code:o.source]));
  const server=createStudio({accessFile:null,communityFile:':memory:'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const loopback='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  t.after(()=>browser.close());

  for(const [width,months] of [[390,15],[1366,60]])await t.test(width+'px · '+months+' months',async t=>{
    const page=await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
    t.after(()=>page.close());
    page.setDefaultTimeout(8500);
    const errors=[],documents=[];
    let navigating=false;
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{
      if(navigating&&r.isNavigationRequest()&&r.frame()===page.mainFrame())documents.push(r.url());
    });
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      const refuse=()=>{errors.push(req.method()+' '+path);return route.abort();};
      if(url.origin!==origin||path.includes('wallet-adapters'))return refuse();
      // Give cold chunks and reads several paint opportunities while the old page is visible.
      if(navigating&&(path.endsWith('.js')||path.startsWith('/api/')))await delay(80);
      if(path.startsWith('/api/')){
        const post=req.method()==='POST';
        if(post){
          if(path!=='/api/studio/community'||req.postDataJSON()?.kind!=='read')return refuse();
        }else if(req.method()!=='GET'||!/^\/api\/studio\/(community\/(home|earn)|ecosystem|example|history|launches)$/.test(path))return refuse();
        const headers=post?{origin:loopback,'content-type':'application/json'}:{};
        const response=await route.fetch({url:loopback+path,headers,maxRedirects:0});
        return route.fulfill({response});
      }
      const key=req.isNavigationRequest()?'/index.html':path;
      const body=files.get(key);
      if(req.method()!=='GET'||body===undefined)return refuse();
      return route.fulfill({contentType:types[key.split('.').at(-1)],body:Buffer.from(body)});
    });

    await page.goto(origin);
    await page.locator('.hero').waitFor();
    const timeline=page.locator('footer').getByRole('group',{name:'Demo'});
    const label=months+' months';
    navigating=true;
    await timeline.getByRole('button',{name:label,exact:true}).click();
    await timeline.getByRole('button',{name:label,pressed:true}).waitFor();
    await page.locator('.sample-holding').first().waitFor();
    assert.equal(await page.locator('.sample-holding').count(),months);

    // Sample frames, not every DOM mutation. React can replace a node before a paint.
    const monitor=await page.evaluateHandle(()=>{
      const sample={document,frames:0,failure:null};
      function watch(){
        const main=document.querySelector('main');
        const visible=el=>el?.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
        const loading=[...document.querySelectorAll('#studio [role="status"]')].some(el=>
          visible(el)&&/Loading\s+|Opening community/i.test(el.innerText));
        if(loading||!visible(main)||!main.innerText.trim()||!visible(main.querySelector('h1'))){
          sample.failure={path:location.pathname,loading,content:main?.innerText.slice(0,80)??'missing main'};
          return;
        }
        sample.frames++;
        requestAnimationFrame(watch);
      }
      requestAnimationFrame(watch);
      return sample;
    });
    async function ready(path,selector,push=true,tab=path,view=label){
      await page.waitForURL(u=>u.pathname===path);
      await page.locator('main '+selector).first().waitFor();
      assert.deepEqual(documents,[],'Internal navigation requested another document');
      const state=await monitor.evaluate(async sample=>{
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
        return {same:sample.document===document,frames:sample.frames,failure:sample.failure};
      });
      assert.equal(state.same,true,path);
      assert.equal(state.failure,null,JSON.stringify(state.failure));
      assert.ok(state.frames>0);
      assert.deepEqual(await page.locator('header a[aria-current="page"]').evaluateAll(links=>
        links.map(link=>link.pathname)),[tab]);
      if(push)await page.waitForFunction(()=>scrollY===0);
      await timeline.getByRole('button',{name:view,pressed:true}).waitFor();
    }
    async function visit(path,selector){
      await page.locator('header a[href="'+path+'"]').click();
      await ready(path,selector);
    }
    await visit('/memes','.month-row');
    assert.equal(await page.locator('.month-row').count(),months);
    // On phones the fixed navigation remains available far down the catalogue.
    if(width===390){
      await page.evaluate(()=>scrollTo(0,900));
      await page.waitForFunction(()=>scrollY>500);
    }
    await visit('/cards','.edition-tile');
    await page.goBack();
    await ready('/memes','.month-row',false);
    if(width===390)assert.equal(await page.evaluate(()=>scrollY),900);
    await page.goForward();
    await ready('/cards','.edition-tile',false);
    // A slower previous selection cannot replace the user's latest tap.
    await page.evaluate(()=>{
      document.querySelector('header a[href="/earn"]').click();
      document.querySelector('header a[href="/stake"]').click();
    });
    await ready('/stake','.pool-record');
    await page.waitForTimeout(180);
    assert.equal(new URL(page.url()).pathname,'/stake');
    await visit('/earn','.earn-results');
    await visit('/social','.social-grid .stream-tabs');
    await visit('/','.sample-holding');
    assert.equal(await page.locator('.sample-holding').count(),months);
    await visit('/memes','.month-row');
    const search=page.getByRole('searchbox',{name:'Search memes'});
    await search.fill('Fork');
    await page.locator('#release-grave').click();
    await ready('/memes/grave','.month-detail',true,'/memes');
    await page.goBack();
    await ready('/memes','#release-grave',false);
    assert.equal(await search.inputValue(),'Fork');
    assert.equal(await page.locator('.month-row').count(),1);
    await timeline.getByRole('button',{name:'First launch',exact:true}).click();
    await timeline.getByRole('button',{name:'First launch',pressed:true}).waitFor();
    await ready('/memes','h1',true,'/memes','First launch');
    assert.deepEqual(errors,[]);
    await monitor.dispose();
  });
});
