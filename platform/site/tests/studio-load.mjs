// Cold-load diagnostics for the built Studio. No remote traffic, stored
// credentials or extensions. Compare encoded asset bytes, not timing scores.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

const server=createStudio({accessFile:null});
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  const measurements=[];
  for (const path of ['/','/social','/memes','/cards','/stake','/earn','/eligibility']) {
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
    const errors=[];
    await context.route('**/*',route=>{
      if (new URL(route.request().url()).origin===origin) return route.continue();
      errors.push('External request');
      return route.abort();
    });
    const page=await context.newPage();
    page.on('pageerror',error=>errors.push(error.message));
    let sessions=0;
    page.on('requestfinished',request=>{
      if(new URL(request.url()).pathname==='/api/v1/me')sessions++;
    });
    page.on('requestfailed',request=>errors.push('Incomplete request '+new URL(request.url()).pathname));
    await page.addInitScript(()=>{
      // Diagnostic only. Local CPU load and Chromium scheduling affect time.
      const heading=new MutationObserver(()=>{
        if(!document.querySelector('h1'))return;
        window.firstHeadingMs=Math.round(performance.now());
        heading.disconnect();
      });
      heading.observe(document,{childList:true,subtree:true});
      window.unexpectedShift=0;
      window.contentShift=0;
      window.footerShift=0;
      new PerformanceObserver(list=>{
        for(const entry of list.getEntries()){
          if(entry.hadRecentInput) continue;
          window.unexpectedShift+=entry.value;
          if(entry.sources.some(s=>s.node?.closest?.('.showcase,#earn-example')))window.contentShift+=entry.value;
          if(entry.sources.some(s=>s.node?.tagName==='FOOTER'))window.footerShift+=entry.value;
        }
      }).observe({type:'layout-shift',buffered:true});
    });
    await page.goto(origin+path,{waitUntil:'networkidle'});
    await page.locator('h1').waitFor({timeout:5000});
    const row=await page.evaluate(async()=>{
      await document.fonts.ready;
      const resources=performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname.startsWith('/assets/'));
      const total=(pattern,metric)=>resources.filter(r=>pattern.test(r.name)).reduce((n,r)=>n+r[metric],0);
      return {
        samples:performance.getEntriesByType('resource')
          .filter(r=>/^\/api\/studio\/(?:example|history|launches)$/.test(new URL(r.name).pathname))
          .reduce((n,r)=>n+r.encodedBodySize,0),
        sessionReads:performance.getEntriesByType('resource')
          .filter(r=>new URL(r.name).pathname==='/api/v1/me').length,
        firstHeadingMs:window.firstHeadingMs,
        contentShift:window.contentShift,
        assetRequests:resources.length,
        optional:resources.filter(r=>/\/(simulation-checks|post-data|wallet-adapters|examples|stake-practice)-/.test(r.name)).length,
        scripts:resources.filter(r=>/\.js$/.test(r.name)).length,
        js:total(/\.js$/,'encodedBodySize'),
        jsDecoded:total(/\.js$/,'decodedBodySize'),
        css:total(/\.css$/,'encodedBodySize'),
        font:total(/\.ttf$/,'encodedBodySize'),
        images:total(/\.webp$/,'encodedBodySize'),
        staticBytes:total(/./,'encodedBodySize'),
        width:document.documentElement.scrollWidth,
        unexpectedShift:window.unexpectedShift,
        footerShift:window.footerShift,
      };
    });
    assert.ok(row.js>0 && row.css>0 && row.font>0,path+' missing expected resources');
    assert.equal(row.width,390,path+' overflow');
    assert.equal(row.contentShift,0,path+' content moved as the image or results loaded');
    assert.equal(row.optional,0,path+' requested an optional tool on first load');
    const scripts={'/':1,'/social':4,'/memes':3,'/cards':3,'/stake':3,'/earn':5,'/eligibility':1};
    assert.ok(row.scripts<=scripts[path],path+' script request budget');
    assert.equal(row.footerShift,0,path+' footer jumped as page loaded');
    assert.equal(row.samples,0,path+' fetched sample ledgers before opt-in');
    assert.equal(row.sessionReads,1,path+' initial session checks');
    assert.equal(sessions,1,path+' signed-out check must finish without timing out');
    assert.ok(row.js<row.jsDecoded&&row.font<30_000,path+' expected compressed public assets');
    // Preserve room for small additions while catching a return to one
    // monolithic bundle or a font preloaded twice. Count response bodies.
    if (path==='/'||path==='/eligibility') {
      assert.equal(row.scripts,1,path+' fetched unrelated examples');
      assert.ok(row.jsDecoded<247_000,path+' base JavaScript budget');
    }
    assert.ok(row.staticBytes-row.images<113_500,path+' script, style and font budget');
    assert.deepEqual(errors,[]);
    measurements.push({path,...row});
    await context.close();
  }
  console.log(JSON.stringify({node:process.version,browser:browser.version(),measurements},null,2));
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
