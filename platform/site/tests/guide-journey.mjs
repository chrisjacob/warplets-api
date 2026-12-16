// Optional end-to-end smoke against both built previews. No outside traffic,
// wallet provider, signed session or real social URL is needed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chromium} from 'playwright-core';

const app='http://127.0.0.1:4198';
const guide='http://127.0.0.1:4321';
test('keyboard navigation, archived terms, and the two-way public guide journey',async t=>{
  const browser=await chromium.launch(process.env.BROWSER_EXE
    ? {executablePath:process.env.BROWSER_EXE,headless:true}
    : {channel:'chrome',headless:true});
  t.after(()=>browser.close());
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
    page.setDefaultTimeout(8000);
    const issues=[];
    page.on('pageerror',e=>issues.push(e.message));
    await page.route('**/*',route=>{
      const {origin,pathname}=new URL(route.request().url());
      if (![app,guide].includes(origin)||/wallet-adapters|\/api\/v1\/auth\//.test(pathname)){
        issues.push('Unexpected navigation or wallet request');
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(app);
    await page.locator('h1').waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.matches('.skip:focus-visible')),true);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
    await page.getByRole('link',{name:'Documentation'}).click();
    await page.waitForURL(guide+'/');
    const openApp=page.getByRole('link',{name:'Open 10X',exact:true});
    await openApp.click();
    await page.waitForURL(app+'/');
    const header=page.locator('header');
    const logo=header.getByRole('link',{name:'10X.meme home',exact:true});
    const nav=page.getByRole('navigation',{name:'Main'});
    await logo.waitFor();
    assert.equal(await header.locator('a[href="/"]').count(),1);
    assert.equal(await logo.getAttribute('aria-current'),'page');
    assert.deepEqual(await nav.locator('a:visible').allTextContents(),['Social','Memes','Cards','Stake','Earn']);
    for(const tab of ['Social','Memes','Cards','Stake','Earn','Home']){
      const target=tab==='Home'?logo:nav.getByRole('link',{name:tab,exact:true});
      await target.click();
      // Same-document transitions keep the previous heading visible until
      // the requested route commits. Wait for that route, not any heading.
      await header.locator('a[aria-current="page"][href="'+await target.getAttribute('href')+'"]').waitFor();
      await page.locator('main h1').first().waitFor();
      assert.equal(await target.getAttribute('aria-current'),'page');
      assert.equal(await header.locator('[aria-current="page"]').count(),1);
    }
    assert.equal(page.url(),app+'/');
    assert.equal(await page.title(),'Home · 10X.meme');
    await page.getByRole('link',{name:'Explore $10X'}).first().click();
    await page.getByRole('link',{name:/Launch rules/}).click();
    await page.waitForURL(guide+'/archive/standard-v1/');
    assert.match(await page.locator('h1').innerText(),/10X Standard v1/i);
    await page.goto(guide+'/start/wallet/');
    await openApp.click();
    await page.waitForURL(app+'/eligibility');
    await page.getByLabel('Public wallet address').waitFor();
    await page.getByText('What can 10X ask me to sign?').click();
    await page.getByRole('link',{name:/Verify contracts/}).click();
    await page.waitForURL(guide+'/resources/contracts/');
    await page.getByText(/No verified production addresses/).first().waitFor();
    await page.goto(app+'/cards');
    await page.getByText('How do rewards reach my wallet?').click();
    await page.getByRole('link',{name:/How Card claims work/}).click();
    await page.waitForURL(guide+'/cards/rewards/');
    await page.getByText(/person claiming pays the network fee/).first().waitFor();
    await page.goto(guide+'/standard/fees/');
    await page.getByText(/0\.89999992 SOL/).first().waitFor();
    await page.goto(guide+'/start/first-steps/');
    await page.getByText(/First launch.*15 months.*60 months/).first().waitFor();
    await openApp.click();
    await page.waitForURL(app+'/');
    await page.locator('footer').getByRole('button',{name:'60 months',exact:true}).click();
    await page.locator('.newest').waitFor();
    await page.locator('footer').getByRole('button',{name:'60 months',pressed:true}).waitFor();
    await page.goto(guide+'/memes/releases/');
    await page.getByText(/Graveyard Shift.*Fork/).first().waitFor();
    await openApp.click();
    await page.waitForURL(app+'/memes');
    await page.locator('.month-row').first().waitFor();
    assert.equal(await page.locator('.month-row').count(),60);
    await page.getByRole('searchbox',{name:'Search memes'}).fill('Fork');
    await page.locator('#release-grave').click();
    await page.locator('.month-detail .remix').waitFor();
    assert.match(await page.locator('.month-detail .remix').innerText(),/Fork/);
    assert.deepEqual(issues,[]);
    await page.close();
  }
});
