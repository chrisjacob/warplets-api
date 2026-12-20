// Optional local-only check. Reuses the browser dependency pinned in platform/site.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pages } from './catalog.mjs';
import { headers } from './headers.mjs';

const {chromium} = createRequire(new URL('../../platform/site/package.json',import.meta.url))('playwright-core');
const port=process.env.STUDIO_GUIDE_PORT??'4321';
assert.ok(/^[1-9][0-9]{3,4}$/.test(port)&&Number(port)>=1024&&Number(port)<=65535,'Invalid guide test port');
const origin = 'http://127.0.0.1:'+port;
const browser = await chromium.launch(process.env.BROWSER_EXE
  ? {executablePath:process.env.BROWSER_EXE,headless:true}
  : {channel:'chrome',headless:true});
const out = process.env.STUDIO_SCREENSHOTS;
if (out) mkdirSync(out,{recursive:true});
const issues = [];
const featureGuides = [
  'agents/briefings','agents/permissions','agents/developers','social/farcaster',
  'social/universe','cards/finder','memes/pool-comparison','safety/availability',
];
try {
  for (const width of [1440,390,320,768,1024]) {
    const page = await browser.newPage({viewport:{width,height:width<600?844:960},colorScheme:'dark'});
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>issues.push(e.message));
    page.on('console',m=>{if(m.type()==='error')issues.push(m.text());});
    page.on('response',r=>{if(r.status()>=400)issues.push(r.url());});
    await page.route('**/*',route=>{
      if (new URL(route.request().url()).origin===origin) return route.continue();
      issues.push('Attempted unexpected request');
      return route.abort();
    });
    const targets = pages.filter(p=>width===320||width===1440||
      ['index','social/discovery','social/publishing','social/notifications','earn/submit','earn/scoring','earn/claims','cards/levels','cards/collecting','memes/eligibility','standard/tokenomics','stake/claims',...featureGuides].includes(p.slug));
    for (const p of targets) {
      const res = await page.goto(origin+p.path);
      assert.equal(res.status(),200);
      for (const [name,value] of Object.entries(headers)) {
        assert.equal(res.headers()[name.toLowerCase()],value,'Missing preview header '+name);
      }
      await page.locator('[data-app-link]').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      assert.deepEqual(await page.evaluate(()=>performance.getEntriesByType('resource')
        .filter(r=>r.name.endsWith('/BarlowCondensed-BlackItalic.ttf')).map(r=>r.initiatorType)),['link']);
      assert.equal(await page.locator('h1').count(),1);
      if (['start/wallet','memes/eligibility'].includes(p.slug)) {
        assert.equal(await page.locator('[data-app-link]').getAttribute('href'),'http://127.0.0.1:4198/eligibility');
      }
      if (p.group==='Social' || p.group==='Earn') {
        const action = {
          'social/publishing':'social/compose', 'earn/submit':'social/compose', 'social/notifications':'social/inbox',
        }[p.slug] ?? p.group.toLowerCase();
        assert.equal(await page.locator('[data-app-link]').getAttribute('href'), 'http://127.0.0.1:4198/'+action);
      }
      assert.equal(await page.locator('[data-rule-version]').getAttribute('data-rule-version'),p.version);
      assert.equal(await page.locator('.context-line a').getAttribute('href'),p.markdown);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,p.slug);
      if(p.slug==='cards/collecting'){
        const content=await page.locator('main').innerText();
        assert.match(content,/more than 50 US cents and less than US\$10 before fees/);
        assert.match(content,/Only minted Cards would be revealed/);
        assert.equal(await page.locator('[data-founding-version]').getAttribute('data-founding-version'),p.founding);
      }
      if (out && ['index','standard/tokenomics','social/discovery','earn/claims','cards/collecting',...featureGuides].includes(p.slug) && [1440,390,320].includes(width)) {
        await page.screenshot({path:out+'/docs-'+(p.slug==='index'?'guide':p.slug==='standard/tokenomics'?'supply':p.slug.split('/')[1])+'-'+width+'.png'});
      }
      if (p.slug!=='index') continue;
      if (width>=1024) {
        const select = page.getByLabel('Select theme').first();
        await select.selectOption('light');
        assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
        if(out && width===1440)await page.screenshot({path:out+'/docs-light-1440.png'});
        await select.selectOption('dark');
        await page.keyboard.press('Control+k');
      } else {
        await page.locator('.sl-menu-button').click();
        await page.locator('a[aria-current="page"]').first().waitFor();
        await page.keyboard.press('Escape');
        await page.locator('[data-open-modal]').click();
      }
      await page.locator('dialog input').fill('vesting');
      await page.locator('dialog a[href*="/memes/vesting/"]').first().waitFor();
      await page.locator('dialog input').fill('sellout');
      await page.locator('dialog a[href*="/cards/collecting/"]').first().waitFor();
      for (const [query,path] of [
        ['Farcaster','social/farcaster'],['Connected agents','agents/permissions'],
        ['match alerts','cards/finder'],['regional availability','safety/availability'],
      ]) {
        await page.locator('dialog input').fill(query);
        await page.locator('dialog a[href*="/'+path+'/"]').first().waitFor();
      }
      await page.locator('dialog input').fill('CC0');
      await page.locator('dialog a[href*="/social/cc0/"]').first().waitFor();
      if (out && width===390) await page.screenshot({path:out+'/docs-search-390.png'});
      await page.keyboard.press('Escape');
    }
    if(width===320){
      await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
      for(const path of ['/','/social/notifications/','/earn/claims/','/cards/collecting/','/archive/standard-v1/',
        '/safety/privacy/','/safety/terms/','/resources/faq/',...featureGuides.map(slug=>'/'+slug+'/')]){
        await page.goto(origin+path);
        await page.locator('[data-app-link]').waitFor();
        await page.evaluate(()=>{ document.documentElement.style.fontSize='200%'; });
        await page.evaluate(()=>document.fonts.ready);
        const layout=await page.evaluate(()=>{
          const mark=document.querySelector('.wordmark').getBoundingClientRect();
          const wrapper=document.querySelector('.title-wrapper').getBoundingClientRect();
          return {
            clipped:mark.right>wrapper.right||mark.left<wrapper.left,
            width:document.documentElement.scrollWidth,
            reduced:matchMedia('(prefers-reduced-motion: reduce)').matches
          };
        });
        assert.deepEqual(layout,{clipped:false,width,reduced:true},path+' at 200% text');
        if(out&&path==='/')await page.screenshot({path:out+'/docs-doubled-320.png'});
        await page.keyboard.press('Tab');
        assert.match(await page.locator(':focus').innerText(),/Skip to content/i);
      }
    }
    await page.close();
    console.log('Pass: %dpx, %d routes and search',width,targets.length);
  }
  assert.deepEqual(issues,[]);
} finally {
  await browser.close();
}
