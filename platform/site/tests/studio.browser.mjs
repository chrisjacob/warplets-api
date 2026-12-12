// Against a fresh loopback instance only. No extension or real wallet.
import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { chromium } from 'playwright-core';
import { createStudio } from '../../studio/server.mjs';
import { encode58 } from '../../server/base58.mjs';

test('studio responsive routes, quote controls, eligibility and message-only authentication',async t=>{
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const out=process.env.STUDIO_SCREENSHOTS;
  if(out) mkdirSync(out,{recursive:true});
  const browser=await chromium.launch(process.env.BROWSER_EXE?
    {executablePath:process.env.BROWSER_EXE,headless:true}:{channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const errors=[];
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const wallet=encode58(publicKey.export({type:'spki',format:'der'}).subarray(-32));
  for (const width of [320,390,768,1024,1440]) {
    const context=await browser.newContext({viewport:{width,height:width<600?844:950}});
    const page=await context.newPage();
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',request=>{
      const url=new URL(request.url());
      if(url.origin!==origin||url.href.includes(wallet))errors.push(url.pathname);
    });
    page.on('console',msg=>{if(/Content Security Policy/i.test(msg.text()))errors.push(msg.text());});
    for(const route of ['/','/memes','/cards','/stake','/earn','/eligibility']) {
      const response=await page.goto(origin+route);
      assert.equal(response.status(),200);
      await page.locator('h1').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      assert.deepEqual(await page.locator('nav a').allTextContents(),['Home','Memes','Cards','Stake','Earn']);
      const copy=await page.locator('body').innerText();
      assert.doesNotMatch(copy,/ATTN|attention tokens?|genesis collection|10k pfp|trend(ing)? tokens/i);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,route+' overflow at '+width);
      assert.equal(await page.evaluate(()=>Array.from(document.images).every(im=>im.loading==='lazy'||im.naturalWidth>0)),true);
      if(out&&[390,1440].includes(width)) await page.screenshot({path:join(out,(route.slice(1)||'home')+'-'+width+'.png'),fullPage:route!=='/'});
      if(route==='/memes') {
        const archive=page.locator('#history');
        await page.locator('#history-launch').selectOption('8');
        await archive.getByRole('heading',{name:'Refunded'}).waitFor();
        await page.locator('#history-launch').selectOption('11');
        await archive.getByText(/Emissions complete/).waitFor();
        assert.equal(await archive.getByRole('link').getAttribute('href'),'/cards?sample=10X#collection');
        assert.match(copy,/120 SOL ACCEPTED/i);
        await page.locator('#scenario').selectOption('3');
        await page.getByText('0 SOL accepted',{exact:true}).waitFor();
        const slider=page.locator('#elapsed');
        assert.equal(await slider.isDisabled(),true);
        await page.getByText('1% fee',{exact:true}).waitFor();
        const ack=page.getByRole('checkbox');
        await ack.check();
        await slider.focus();
        await slider.press('Home');
        await page.getByText('90% fee',{exact:true}).waitFor();
        const change=page.locator('#schedule'), latency=page.locator('#latency');
        await latency.selectOption('wallet');
        await page.getByText(/quote expired/).waitFor();
        await change.selectOption('nine-second');
        await page.getByText(/within the original limits/).waitFor();
        await slider.press('End');
        await slider.press('ArrowLeft');
        await page.getByText('9.9% fee',{exact:true}).waitFor();
        await page.getByText(/quote expired/).waitFor();
        await page.getByRole('button',{name:'Play 90-second simulation'}).click();
        await page.getByRole('button',{name:'Stop simulation'}).click();
        await ack.uncheck();
        assert.equal(await slider.inputValue(),'90');
        await change.selectOption('sdk');
        await page.getByText(/scheduled rate is above the 1%/).waitFor();
        await change.selectOption('exact-finish');
        await page.getByText('1% fee',{exact:true}).waitFor();
        await latency.selectOption('competition');
        await page.getByText(/falls below the original minimum/).waitFor();
        await latency.selectOption('unknown');
        await page.getByText(/Status unknown/).waitFor();
        await change.selectOption('target');
        await latency.selectOption('short');
        await page.locator('#spend').fill('0.000000002');
        await page.getByText('50% fee',{exact:true}).waitFor();
        await page.getByText(/rounding takes this fee above the 1% limit/).waitFor();
        await page.locator('#spend').fill('0.000000100');
        await page.getByText('1% fee',{exact:true}).waitFor();
        assert.equal(await page.locator('#trading [role="alert"]').count(),0);
        await page.locator('#spend').fill('-1');
        await page.getByText(/Enter a positive SOL/).waitFor();
      }
      if(route==='/stake') {
        const step=page.locator('#step');
        await step.waitFor();
        assert.equal(await step.inputValue(),'0');
        await page.getByRole('button',{name:'Next →'}).click();
        assert.equal(await step.inputValue(),'1');
        await step.selectOption('4');
        assert.equal(await page.getByRole('button',{name:'Next →'}).isDisabled(),true);
        assert.match(await page.locator('#example').innerText(),/641,025/);
        const vault=page.locator('#vault');
        const prices=vault.locator('#vault-prices');
        assert.equal(await prices.inputValue(),'missing');
        assert.doesNotMatch(await vault.innerText(),/US\$/);
        await vault.locator('summary').click();
        await prices.selectOption('current');
        assert.match(await vault.innerText(),/US\$153\.50/);
        assert.match(await vault.innerText(),/US\$276\.31/);
        assert.match(await vault.innerText(),/659,446/);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'reward vault width');
        if(out&&[390,1440].includes(width)) await vault.screenshot({path:join(out,'vault-'+width+'.png')});
        await prices.selectOption('stale');
        await vault.getByText(/last sample is stale/).waitFor();
        assert.doesNotMatch(await vault.innerText(),/US\$/);
      }
      if(route==='/earn') {
        await page.locator('#report').selectOption('two');
        await page.getByText(/480 \/ 10,000/).waitFor();
        assert.equal(await page.locator('.allocation').count(),2);
      }
      if(route==='/cards') {
        await page.getByText('Buyer claims',{exact:true}).waitFor();
        const deck=page.locator('#collection');
        await page.locator('#edition').waitFor();
        if(out&&[390,1440].includes(width)) await deck.screenshot({path:join(out,'collection-'+width+'.png')});
        assert.equal(await page.locator('#token-balance option').count(),9);
        await page.locator('#token-balance').selectOption('0');
        await deck.getByText('Unclaimed $SIM03',{exact:true}).waitFor();
        assert.equal(await deck.getByText('Inspect this reserve →').getAttribute('href'),'/memes?sample=SIM03#history');
        await deck.getByText(/Collection statistics/).click();
        await deck.getByText('6 / 1,000',{exact:true}).waitFor();
        await deck.getByRole('button',{name:'SIM11-01, Level 1X'}).click();
        await deck.getByText(/Pairing would cost/).waitFor();
        await page.locator('#edition').selectOption('10');
        await deck.getByRole('button',{name:'10X-07, Level 1X'}).click();
        await deck.getByText(/No accrued rewards/).waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'archive width');
        const market=page.locator('#market');
        await market.locator('summary').click();
        await market.getByText(/Listing count, prices and owner/).waitFor();
        await page.locator('#feed').selectOption('fresh');
        await market.getByText('0.035 SOL',{exact:true}).waitFor();
        await page.locator('#feed').selectOption('stale');
        await market.getByText(/The snapshot is stale/).waitFor();
        assert.equal(await market.locator('a').count(),0);
        assert.doesNotMatch(await market.innerText(),/0\.0\d+ SOL/);
        await page.locator('#age').press('ArrowRight');
        await page.getByText('Reward Period Complete',{exact:true}).waitFor();
        await page.getByRole('checkbox').check();
        await page.getByText('Upgrade fee · US$2',{exact:true}).waitFor();
        await page.locator('#age').press('End');
        assert.equal(await page.getByRole('checkbox').count(),0);
      }
      if(route==='/eligibility') {
        await page.getByLabel('Public wallet address').fill(wallet);
        await page.getByRole('button',{name:'Check address'}).click();
        await page.getByText(/Eligibility is unknown/).waitFor();
        await page.getByLabel('Public wallet address').fill('invalid');
        await page.getByRole('button',{name:'Check address'}).click();
        await page.getByText(/Enter a valid Solana/).waitFor();
        await page.getByText('Launch announcement demo').click();
        const consent=page.getByRole('button',{name:'Test opt-in'});
        assert.equal(await consent.isDisabled(),true);
        await page.getByLabel(/Use demo@example.com/).check();
        await consent.click();
        await page.getByText(/Demo request recorded/).waitFor();
        await page.getByRole('button',{name:'Connect wallet'}).click();
        await page.getByText(/No compatible wallet/).waitFor();
        await page.keyboard.press('Escape');
      }
    }
    if(width===390){
      await page.goto(origin+'/cards?sample=10X#collection');
      await page.locator('#edition').waitFor();
      assert.equal(await page.locator('#edition').inputValue(),'10');
      await page.getByText('Inspect this reserve →').click();
      await page.locator('#history-launch').waitFor();
      assert.equal(await page.locator('#history-launch').inputValue(),'11');
      await page.goto(origin+'/eligibility');
      await page.exposeFunction('signFixture',bytes=>{
        const data=Buffer.from(bytes);
        assert.ok(data.toString().startsWith(origin+' requests a 10X.MEME wallet signature.\nAction: Sign in to the local preview\n'));
        return Array.from(sign(null,data,privateKey));
      });
      await page.addInitScript(address=>{
        const publicKey={toString:()=>address};
        window.solana={publicKey,connect:async()=>({publicKey}),signMessage:async bytes=>({
          signature:new Uint8Array(await window.signFixture([...bytes])),
        })};
      },wallet);
      await page.reload();
      await page.getByRole('button',{name:'Connect wallet'}).click();
      await page.getByRole('button',{name:'Solana wallet',exact:true}).click();
      await page.getByText(wallet,{exact:true}).click();
      await page.getByText('Sign message',{exact:true}).click();
      const short=wallet.slice(0,5)+'…'+wallet.slice(-5);
      await page.getByText('Use '+short,{exact:true}).click();
      assert.equal(await page.locator('#address').inputValue(),wallet);
      await page.reload();
      await page.getByText(short,{exact:true}).click();
      await page.getByText('Sign out',{exact:true}).click();
      await page.getByRole('button',{name:'Connect wallet'}).waitFor();
      assert.equal(await page.locator('#address').inputValue(),'');
    }
    await context.close();
  }
  assert.deepEqual(errors,[]);
});
