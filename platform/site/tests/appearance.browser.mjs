// Exercise the public preview with local records only, including a fixed
// opening-fee clock so the two appearances show precisely the same warning.
import {test} from 'node:test';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

const paths=['/','/social','/memes','/cards','/stake','/earn'];
const out=process.env.STUDIO_SCREENSHOTS;
const now=Date.UTC(2027,0,1);
const launch={id:'10x',ticker:'10X',name:'10X Everything',phase:'launch',spec:'standard-v1',
  asOf:now,validUntil:now+120000,activatedAt:now,
  pool:{quote:'120000000000',tokens:'400000000000000000',schedule:'exact-finish'}};

// A guard against accidentally inheriting a pale dark-mode label on paper.
// Campaign images, gradients and drawn art are reviewed in screenshots.
function contrastIssues(){
  const luminance=rgb=>rgb.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
    .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
  const issues=[];
  for(const el of document.querySelectorAll('body *')){
    if(!el.checkVisibility()||el.closest('svg,:disabled,option')||
      ![...el.childNodes].some(n=>n.nodeType===3&&n.data.trim()))continue;
    let background=[0,0,0],remaining=1;
    for(let e=el;e&&remaining>0;e=e.parentElement){
      const style=getComputedStyle(e),color=style.backgroundColor;
      if(style.backgroundImage!=='none'||!color.startsWith('rgb'))break;
      const channels=color.match(/[\d.]+/g).map(Number),alpha=channels[3]??1;
      background=background.map((c,i)=>c+channels[i]*alpha*remaining);
      remaining*=1-alpha;
    }
    if(remaining>0)continue;
    const style=getComputedStyle(el),fg=style.color;
    if(!fg.startsWith('rgb('))continue;
    const [a,b]=[fg.match(/[\d.]+/g).map(Number),background].map(luminance).sort((x,y)=>x-y);
    const threshold=parseFloat(style.fontSize)>=(Number(style.fontWeight)>=700?18.67:24)?3:4.5;
    if((b+.05)/(a+.05)<threshold)issues.push([el.tagName,el.className,fg,background]);
  }
  return issues;
}

async function layout(page,width,name){
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,name+' overflow');
  assert.deepEqual(await page.evaluate(contrastIssues),[],name+' contrast');
  if(out){
    mkdirSync(out,{recursive:true});
    await page.screenshot({path:join(out,'daylight-'+name+'-'+width+'.png')});
  }
}

test('dark default, optional light, six public destinations, motion, reflow and fee warnings', {timeout:90000},async t=>{
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'});
  page.setDefaultTimeout(8000);
  const issues=[];
  let snapshot=false,styles=0;
  page.on('pageerror',e=>issues.push(e.message));
  page.on('console',m=>{if(/Content Security Policy/i.test(m.text()))issues.push(m.text());});
  await page.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin||/wallet-adapters|\/api\/v1\/auth|\/api\/studio\/portfolio/.test(url.pathname)){
      issues.push(url.pathname);return route.abort();
    }
    if(/\/daylight-.*\.css$/.test(url.pathname))styles++;
    if(snapshot&&url.pathname==='/api/studio/ecosystem')
      return route.fulfill({json:{releases:[launch],simulation:true,pools:[],posts:[]}});
    return route.continue();
  });
  const control=page.getByRole('button',{name:'Light theme',exact:true});
  const scheme=async expected=>{
    await page.waitForFunction(name=>getComputedStyle(document.documentElement).colorScheme===name,expected);
    assert.equal(await control.getAttribute('aria-pressed'),String(expected==='light'));
  };
  await page.goto(origin);
  await page.locator('.hero img').waitFor();
  await scheme('dark');
  assert.equal(styles,0);
  await control.focus();await page.keyboard.press('Space');
  await scheme('light');
  assert.equal(styles,1);

  for(const width of [1440,320]){
    await page.setViewportSize({width,height:900});
    for(const path of paths){
      const name=path.slice(1)||'home';
      await page.goto(origin+path);
      await page.locator('main h1').first().waitFor();
      if(path==='/social')await page.locator('.idea').first().waitFor();
      await scheme('light');
      await layout(page,width,name);
      assert.equal(await page.locator('nav a').first().evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>{
        const skip=document.activeElement,rect=skip.getBoundingClientRect();
        return document.elementFromPoint(rect.x+5,rect.y+5)===skip&&skip.className==='skip';
      }),true,name+' skip link obscured');
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
      if(width===320){
        await page.evaluate(()=>{
          document.documentElement.style.fontSize='200%';
          const post=document.querySelector('.idea .native');
          if(post)post.append('X'.repeat(500));
        });
        await layout(page,width,name+'-doubled');
      }
    }
  }
  await page.getByRole('button',{name:'15 months',exact:true}).click();
  await page.locator('footer').getByRole('button',{name:'15 months',pressed:true}).waitFor();
  assert.equal(await page.locator('header .timeline-picker,.months-bar').count(),0);
  for(const path of paths){
    await page.goto(origin+path);
    await page.locator('main h1').first().waitFor();
    await scheme('light');
    await layout(page,320,'sample-'+(path.slice(1)||'home'));
  }
  await page.getByRole('button',{name:'First launch',exact:true}).click();
  await page.locator('footer').getByRole('button',{name:'First launch',pressed:true}).waitFor();
  await page.clock.setFixedTime(new Date(now));
  snapshot=true;
  await page.goto(origin+'/memes/10x');
  const event=page.locator('#event.high-fee');
  await event.waitFor();
  await scheme('light');
  const warning=event.locator('.event-warning').first();
  const text=await warning.innerText();
  assert.match(text,/Fees can take up to/);
  assert.match(await event.innerText(),/Default · Wait for 1%/);
  assert.equal(await event.getByRole('checkbox').isChecked(),false);
  await warning.scrollIntoViewIfNeeded();
  await layout(page,320,'opening-warning');
  await control.click();
  await scheme('dark');
  assert.equal(await warning.innerText(),text);
  assert.equal(await event.getByRole('checkbox').isChecked(),false);
  const before=styles;
  snapshot=false;
  await page.goto(origin+'/social');
  await page.locator('.idea').first().waitFor();
  await scheme('dark');
  assert.equal(styles,before);
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{
    get(){throw new DOMException('Storage disabled','SecurityError');},
  }));
  await page.goto(origin+'/cards');
  await scheme('dark');
  await control.click();
  await scheme('light');
  await page.reload();
  await scheme('dark');
  assert.deepEqual(issues,[]);
});
