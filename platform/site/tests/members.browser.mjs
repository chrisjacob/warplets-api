import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

// Each test gets a private in-memory server. The second browser context
// represents another device, with no shared cookies or stored credentials.
async function lab(t) {
  const start = Date.now();
  const now = () => Date.UTC(2026,11,16,8,0) + Date.now() - start;
  const server = createStudio({accessFile:null,now});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.BROWSER_EXE ?
    {executablePath:process.env.BROWSER_EXE,headless:true} : {channel:'chrome',headless:true});
  const errors = [];
  t.after(async () => {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(errors, []);
  });
  async function device() {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
    await page.route('**/*',route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || /wallet-adapters|\/api\/v1\/auth/.test(url.pathname) ||
        (request.method() !== 'GET' && url.pathname !== '/api/studio/community')) {
        errors.push('Unexpected request to ' + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    return page;
  }
  return {device,origin};
}

const button = (page, name) => page.getByRole('button', {name,exact:true});
async function fit(page) {
  await page.evaluate(() => document.fonts.ready);
  for (const [width,scale] of [[320,1],[320,1.5],[390,1],[768,1],[1440,1]]) {
    await page.setViewportSize({width,height:880});
    const spill = await page.evaluate(factor => {
      const area = document.querySelector('.member-page, .earn-results');
      area.style.fontSize = factor * 100 + '%';
      return [...area.querySelectorAll('*')].filter(e => {
        const box = e.getBoundingClientRect();
        return box.right > window.innerWidth + 0.5 || box.left < -0.5;
      }).map(e => [e.tagName,e.className]);
    },scale);
    assert.deepEqual(spill,[],width + 'px at ' + scale + '×');
  }
}

async function signIn(page, alias, method = 'email', recover = false) {
  await page.getByLabel('Fictional alias').fill(alias);
  const adult=page.getByRole('checkbox',{name:'I am at least 18 years old.'});
  assert.equal(await adult.isChecked(),false);
  for (const path of ['Google','email'])assert.equal(await button(page,'Continue with '+path).isDisabled(),true);
  await adult.check();
  if (recover) await page.getByLabel(/Recover an existing/).check();
  await button(page,'Continue with ' + method).click();
  const confirm = button(page,'Confirm demo code');
  await confirm.waitFor();
  assert.equal(await confirm.evaluate(e => e === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.waitForURL(url => url.pathname !== '/social/join');
}

test('T01, T02, T21 · sign-in returns to the creator, follows persist, inbox remains without push', async t => {
  const {device,origin} = await lab(t);
  const page = await device();
  await page.goto(origin + '/social/creator/studio-0');
  const profile = page.locator('.member-story');
  await profile.getByRole('link',{name:'Follow MoonCircuit'}).click();
  await page.locator('#member-alias').waitFor();
  await fit(page);
  await signIn(page,'SkySketch','Google');
  assert.equal(page.url(),origin + '/social/creator/studio-0#follow-studio-0');
  await page.locator('.member-heading .member-follow:focus').waitFor();
  await button(profile,'Follow MoonCircuit').click();
  await profile.locator('button[aria-pressed=true]').waitFor();
  await fit(page);
  const second = await device();
  await second.goto(origin + '/social/join?next=%2Fsocial%3Ffeed%3Dfollowing');
  await signIn(second,'SkySketch','Google');
  await second.getByRole('article',{name:'Post by MoonCircuit'}).first().waitFor();
  await second.goto(origin + '/social/profile#preferences');
  await second.locator('#preferences[open]').waitFor();
  const form = second.locator('#preferences');
  await form.getByLabel('Email',{exact:true}).check();
  await form.getByLabel('Simulated push permission').selectOption('denied');
  assert.equal(await form.getByLabel('Push notifications').isDisabled(),true);
  await form.getByLabel(/Quiet mode/).check();
  await button(form,'Save preferences').click();
  await form.getByText('Preferences saved.').waitFor();
  await second.goto(origin + '/social/inbox#preferences');
  await form.getByLabel('Simulated push permission').waitFor();
  assert.equal(await form.getByLabel('Simulated push permission').inputValue(),'denied');
  assert.equal(await form.getByLabel('Email',{exact:true}).isChecked(),true);
  await fit(second);
  await second.goto(origin + '/social/creator/studio-0');
  await second.locator('.member-story summary[aria-label="Manage MoonCircuit"]').click();
  await button(second.locator('.member-story'),'Block').click();
  await second.getByText('Profile unavailable',{exact:false}).first().waitFor();
  await second.goto(origin + '/social/profile#controls');
  await button(second,'Unblock').click();
  await second.locator('#controls').getByText(/blocked creators · 0/).waitFor();
  await second.goto(origin + '/social/profile#trust');
  const trust = second.locator('#trust');
  await trust.getByLabel(/associate a sample/).check();
  await button(trust,'Simulate social verification').click();
  await button(trust,'Remove social proof').waitFor();
  await fit(second);
  await second.goto(origin + '/social/profile#close-profile');
  const closing = second.locator('#close-profile');
  await closing.locator('input').fill('OtherAlias');
  assert.equal(await button(closing,'Close profile permanently').isDisabled(),true);
  await closing.locator('input').fill('SkySketch');
  await button(closing,'Close profile permanently').click();
  await second.waitForURL(origin + '/social');
  await page.goto(origin + '/social/profile');
  await page.locator('#member-alias').waitFor();
  assert.equal(await page.locator('.member-story').count(),0);
});

test('T02, T11, T16, T17 · one native article, a public sample wallet and recoverable claims', async t => {
  const {device,origin} = await lab(t);
  const page = await device();
  await page.goto(origin + '/social/join?next=%2Fsocial%2Fcompose%3Ftag%3D10x');
  await signIn(page,'BlueSkies');
  await button(page,'Article').click();
  await page.getByLabel('Your contribution').fill('Solar kites on the far side of the Moon carry letters home from the new observatory.');
  await page.locator('.assent input').check();
  await button(page,'Publish post').click();
  await page.getByRole('link',{name:'View score',exact:true}).click();
  await page.locator('.earn-personal details[open]').getByText(/Default 1X/).waitFor();
  await page.locator('.earn-board li[data-self=true]').waitFor();
  await button(page,'Daily').click();
  await page.getByText(/Recognition only/).waitFor();
  await button(page,'Weekly').click();
  await fit(page);
  await button(page,'Load sample awards').click();
  await page.locator('.earn-lines input').first().check();
  assert.equal(await button(page,/Review costs/).isDisabled(),true);
  await page.goto(origin + '/social/profile#wallet');
  const wallet = page.locator('#wallet');
  await wallet.getByRole('combobox',{name:'Sample wallet',exact:true}).selectOption('Aurora');
  assert.equal(await button(wallet,'Review sample proof').isDisabled(),true);
  await wallet.getByLabel(/linked wallet and holdings/).check();
  await button(wallet,'Review sample proof').click();
  await wallet.getByText(/Associate sample Aurora/).waitFor();
  await button(wallet,'Approve sample proof').click();
  await wallet.getByText(/Aurora verified/).waitFor();
  await wallet.getByRole('combobox',{name:'Sample wallet',exact:true}).selectOption('Comet');
  await wallet.getByText(/Replacement available/).waitFor();
  await fit(page);
  await page.locator('.member-finance a').click();
  await page.getByText(/10X-preview-Aurora/).waitFor();
  await page.getByText(/\$700\.00 estimated/).waitFor();
  await page.goto(origin + '/social/inbox');
  await button(page,'Mark as read').click();
  await button(page,'Mark as read').waitFor({state:'detached'});
  await page.locator('.member-list a').filter({hasText:'sample awards'}).click();
  await page.locator('.earn-lines input').first().check();
  await button(page,/Review costs/).click();
  const review = page.locator('.earn-quote');
  await review.getByText('2,000,000 lamports',{exact:true}).waitFor();
  await fit(page);
  await review.getByText('Test an interruption').click();
  await button(review,'Leave pending').click();
  await button(page,'Reconcile batch').waitFor();
  await page.goto(origin + '/social/profile#close-profile');
  const close = page.locator('#close-profile');
  await close.locator('input').fill('BlueSkies');
  await button(close,'Close profile permanently').click();
  await page.getByRole('alert').filter({hasText:/claim is pending/i}).waitFor();
  await fit(page);
  await close.getByRole('link',{name:'Check claims in Earn'}).click();
  await button(page,'Reconcile batch').waitFor();
  await page.reload();
  await button(page,'Reconcile batch').click();
  await button(page,'Reconcile batch').waitFor({state:'detached'});
  await button(page,'Past').click();
  await page.locator('.earn-lines').getByText(/Confirmed/).first().waitFor();
  await button(page,'Open').click();
  await page.getByLabel('Filter by token').selectOption('token-15');
  await page.locator('.earn-lines summary').first().click();
  await page.locator('.earn-lines').getByText(/extended by 60 hours/).first().waitFor();
  await button(page.locator('.earn-lines li').first(),'Request deadline review').click();
  await page.getByText(/Deadline review requested/).waitFor();
  await page.getByLabel('Filter by token').selectOption('');
  await button(page,/Select all/).click();
  await button(page,/Review costs/).click();
  await review.getByLabel('Review a batch').waitFor();
  await button(review,'Simulate claim').click();
  await review.waitFor({state:'detached'});
  await fit(page);
  await page.goto(origin + '/social/profile#queue');
  await page.getByText(/Deadline review · token-15/).waitFor();
  await page.goto(origin + '/earn#claims');
  await page.locator('.earn-awards').waitFor();
  const second = await device();
  await second.goto(origin + '/social/join?next=%2Fearn%23claims');
  await signIn(second,'BlueSkies','email',true);
  await second.getByText('Verify your wallet again').waitFor();
  await page.reload();
  await page.getByText('Sign in to see awards',{exact:false}).waitFor();
  assert.equal(await page.locator('.earn-lines').count(),0);
});

test('T02, T17 · an unused demo code cannot reopen a recovered profile', async t => {
  const {device,origin} = await lab(t);
  const create = await device();
  const join = origin + '/social/join?next=%2Fearn%23claims';
  await create.goto(join);
  await signIn(create,'CloudYard');
  await button(create,'Load sample awards').click();
  await create.locator('.earn-lines input').first().waitFor();

  const stale = await device();
  await stale.goto(join);
  await stale.getByLabel('Fictional alias').fill('CloudYard');
  await stale.getByLabel('I am at least 18 years old.').check();
  await button(stale,'Continue with email').click();
  await button(stale,'Confirm demo code').waitFor();
  const recovery = await device();
  await recovery.goto(join);
  await signIn(recovery,'CloudYard','email',true);
  await recovery.locator('.earn-lines input').first().waitFor();

  await button(stale,'Confirm demo code').click();
  await stale.getByRole('alert').waitFor();
  await stale.locator('#member-alias').waitFor();
  await stale.goto(origin + '/earn#claims');
  await stale.getByText('Sign in to see awards',{exact:false}).waitFor();
  assert.equal(await stale.locator('.earn-lines').count(),0);
});
