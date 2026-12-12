// Fresh loopback origin, in-memory signing fixtures and a disposable ranking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';
import { createStudio } from '../../studio/server.mjs';
import { initWhitelist, applyWhitelist } from '../../studio/access/whitelist.mjs';
import { encode58 } from '../../server/base58.mjs';

function account() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const wallet = encode58(publicKey.export({ type: 'spki', format: 'der' }).subarray(-32));
  return { wallet, privateKey, label: wallet.slice(0, 5) + '…' + wallet.slice(-5) };
}

async function fixture(t, { paged = false, launchId = 'founding', separatePorts = false } = {}) {
  const users = [account(), account()];
  const directory = mkdtempSync(join(tmpdir(), '10x-wallet-tabs-'));
  const accessFile = join(directory, 'list.sqlite');
  const db = new DatabaseSync(accessFile);
  try {
    initWhitelist(db);
    const snapshotMs = 20 * 86_400_000;
    const ranked = paged ? [users[0], ...Array.from({length:50},account)] : users;
    const histories = ranked.map(({ wallet }, i) => ({ wallet, meme: 'demo', throughMs: snapshotMs,
      registeredAtMs: 0, complete: true, decimals: 0,
      events: [{ atMs: 0, walletUnits: i ? '100000' : '10000', stakedUnits: '0' }] }));
    applyWhitelist(db, { launchId: 'regular', kind: 'regular', action: 'snapshot', histories,
      operator: 'qa', requestId: 'cut', evidence: 'demo', expectedVersion: 0, snapshotMs });
    applyWhitelist(db, { launchId: 'founding', kind: 'founding', action: 'import',
      entries: [{ wallet: users[0].wallet, cohort: 'private' }], operator: 'qa', requestId: 'list', expectedVersion: 0 });
    if (paged) applyWhitelist(db, { launchId: 'regular', kind: 'regular', action: 'import',
      entries: [{ wallet: users[1].wallet, cohort: 'private' }], operator: 'qa', requestId: 'expand', expectedVersion: 1 });
  } finally { db.close(); }
  const servers = [], origins = [];
  for (let i=0; i<(separatePorts ? 2 : 1); i++) {
    const server = createStudio({ accessFile, launchId, rankingLaunchId: 'regular' });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    servers.push(server);
    origins.push('http://127.0.0.1:' + server.address().port);
  }
  const browser = await chromium.launch(process.env.BROWSER_EXE ?
    { executablePath: process.env.BROWSER_EXE, headless: true } : { channel: 'chrome', headless: true });
  const errors = [];
  t.after(async () => {
    await browser.close();
    await Promise.all(servers.map(server=>new Promise(resolve => server.close(resolve))));
    unlinkSync(accessFile);
    rmdirSync(directory);
    assert.deepEqual(errors, []);
  });
  const context = await browser.newContext();
  context.setDefaultTimeout(5_000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (origins.includes(url.origin) && !url.search) return route.continue();
    errors.push('unexpected request');
    return route.abort();
  });
  const tabs = [];
  for (const [i,user] of users.entries()) {
    const origin = origins[separatePorts ? i : 0];
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('signFixture', bytes => {
      const data = Buffer.from(bytes);
      assert.ok(data.toString().startsWith(origin + ' requests a 10X.MEME wallet signature.\nAction: Sign in to the local preview\n'));
      return Array.from(sign(null, data, user.privateKey));
    });
    await page.addInitScript(address => {
      const publicKey = { toString: () => address };
      const listeners = new Map();
      window.solana = {
        publicKey, connect: async () => ({ publicKey }),
        signMessage: async bytes => ({ signature: new Uint8Array(await window.signFixture([...bytes])) }),
        on: (name, fn) => listeners.set(name, fn),
        removeListener(name, fn) {
          if (name === 'disconnect') window.staleDisconnect = fn;
          if (listeners.get(name) === fn) listeners.delete(name);
        },
      };
      window.observers = () => listeners.size;
      window.disconnectFixture = () => listeners.get('disconnect')?.();
    }, user.wallet);
    await page.goto(origin + '/eligibility');
    await page.getByText('Holder ranking',{exact:true}).waitFor();
    await page.getByRole('heading', { name: launchId === 'founding' ? 'Founding list' : 'Presale list' }).waitFor();
    tabs.push({ page, user, accessFile });
  }
  return tabs;
}

function walletButton(page, user) {
  return page.getByRole('button', { name: user?.label ?? 'Connect wallet', exact: true });
}

async function connect({ page, user }) {
  await walletButton(page).click();
  await page.getByRole('button', { name: 'Solana wallet', exact: true }).click();
  await page.getByText(user.wallet, { exact: true }).click();
  await page.getByRole('button', { name: 'Sign message', exact: true }).click();
}

test('separate local previews keep independent API cookies and logout affects only one port', { timeout: 30_000 }, async t => {
  const [a,b] = await fixture(t,{separatePorts:true});
  const context = a.page.context();
  const name = page => 'tenx_studio_session_' + new URL(page.url()).port;
  const cookieNames = async url => (await context.cookies(url)).map(item=>item.name).sort();
  for (const tab of [a,b]) {
    await connect(tab);
    await walletButton(tab.page,tab.user).waitFor();
  }
  const origin = new URL(a.page.url()).origin;
  // Cookies on the API path are shared by the browser across both ports.
  assert.deepEqual(await cookieNames(origin+'/api/v1/me'),[name(a.page),name(b.page)].sort());
  for (const path of ['/', '/eligibility', '/assets/mark.svg'])
    assert.deepEqual(await cookieNames(origin+path),[]);
  for (const {page,user} of [a,b]) {
    await page.reload();
    await walletButton(page,user).waitFor();
    await page.getByText('Holder ranking',{exact:true}).click();
    await page.getByText(page===a.page ? /Your rank #2/ : /Your rank #1/).waitFor();
  }
  await walletButton(b.page,b.user).click();
  await b.page.getByRole('button',{name:'Sign out'}).click();
  await walletButton(b.page).waitFor();
  assert.deepEqual(await cookieNames(origin+'/api/v1/me'),[name(a.page)]);
  await a.page.reload();
  await walletButton(a.page,a.user).waitFor();
});

test('cross-tab switching clears stale private state, late reads and old provider callbacks', { timeout: 30_000 }, async t => {
  const [a, b] = await fixture(t);
  await connect(a);
  for (const { page } of [a, b]) {
    await walletButton(page, a.user).waitFor();
    await page.getByText('Holder ranking',{exact:true}).click();
    await page.getByText(/Holder ranking does not grant founding access/).waitFor();
    await page.getByText(/Your rank #2/).waitFor();
    await page.getByText('Use ' + a.user.label).click();
    assert.equal(await page.locator('#address').inputValue(), a.user.wallet);
  }
  await walletButton(a.page, a.user).click();
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  const complete = Promise.withResolvers();
  await a.page.route('**/api/v1/me', async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    ready.resolve(response.status());
    await release.promise;
    await route.fulfill({ response });
    complete.resolve();
  }, { times: 1 });
  await a.page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await ready.promise, 200);
  await walletButton(b.page, a.user).click();
  await b.page.getByRole('button', { name: 'Sign out' }).click();
  for (const { page } of [a, b]) {
    await walletButton(page).waitFor();
    assert.equal(await page.locator('#address').inputValue(), '');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.getByText(/Your rank/).count(), 0);
  }
  assert.equal(await a.page.evaluate(() => window.observers()), 0);
  await connect(b);
  for (const { page } of [a, b]) await walletButton(page, b.user).waitFor();
  release.resolve();
  await complete.promise;
  await a.page.evaluate(() => window.staleDisconnect());
  await a.page.getByText('Holder ranking',{exact:true}).click();
  await a.page.getByText(/Your rank #1/).waitFor();
  await a.page.getByText('Use ' + b.user.label).click();
  await a.page.getByRole('button', { name: 'Check address' }).click();
  await a.page.getByText(/No access on the local founding list/).waitFor();
  await walletButton(a.page, b.user).waitFor();
  await b.page.evaluate(() => window.disconnectFixture());
  for (const { page } of [a, b]) await walletButton(page).waitFor();
});

test('sign-out hides the address and personal rank before the delayed server reply', {timeout:30_000}, async t => {
  const [a] = await fixture(t);
  const {page,user}=a;
  await connect(a);
  await walletButton(page,user).waitFor();
  await page.getByText('Holder ranking',{exact:true}).click();
  await page.getByText(/Your rank #2/).waitFor();
  await page.getByText('Use '+user.label).click();
  const waiting=Promise.withResolvers(),release=Promise.withResolvers();
  await page.route('**/api/v1/auth/logout',async route=>{
    waiting.resolve();
    await release.promise;
    await route.continue();
  },{times:1});
  const revoked=page.waitForResponse('**/api/v1/auth/logout');
  await walletButton(page,user).click();
  await page.getByRole('button',{name:'Sign out'}).click();
  try {
    await waiting.promise;
    await page.locator('dialog').waitFor({state:'hidden'});
    assert.equal(await page.locator('#address').inputValue(),'');
    assert.equal(await page.getByText(/Your rank/).count(),0);
    assert.equal(await page.getByText(user.wallet,{exact:true}).count(),0);
    assert.equal(await page.locator('button.wallet').isDisabled(),true);
    assert.equal(await page.evaluate(()=>window.observers()),0);
  } finally {release.resolve();}
  assert.equal((await revoked).status(),200);
  await walletButton(page).waitFor();
});

test('failed cancellation cleanup cannot silently sign the user back in on refresh', {timeout:30_000}, async t => {
  const [a] = await fixture(t);
  const {page,user}=a;
  const waiting=Promise.withResolvers(),release=Promise.withResolvers();
  await page.route('**/api/v1/auth/verify',async route=>{
    waiting.resolve();
    await release.promise;
    await route.continue();
  },{times:1});
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:503}),{times:1});
  await connect(a);
  try {
    await waiting.promise;
    await page.keyboard.press('Escape');
  } finally {release.resolve();}
  const warning=page.getByText(/Sign-out could not be confirmed/);
  await warning.waitFor();
  // A real, still-valid test cookie is returned to the focus refresh.
  const me=page.waitForResponse('**/api/v1/me');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const current=await me;
  assert.equal(current.status(),200);
  const {revision}=await current.json();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({state:'hidden'});
  const reloaded=page.waitForResponse('**/api/v1/me');
  await page.reload();
  assert.equal((await reloaded).status(),200);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('studio:pending-sign-out')),revision);
  await page.locator('header').getByRole('button',{name:'Retry sign-out',exact:true}).click();
  await warning.waitFor();
  assert.equal(await walletButton(page,user).count(),0);
  assert.equal(await page.getByText('Use '+user.label).count(),0);
  const revoked=page.waitForResponse('**/api/v1/auth/logout');
  await page.locator('dialog').getByRole('button',{name:'Retry sign-out'}).click();
  assert.equal((await revoked).status(),200);
  await walletButton(page).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('studio:pending-sign-out')),null);
  await page.reload();
  await walletButton(page).waitFor();
  assert.equal((await page.request.get(new URL('/api/v1/me',page.url()).href)).status(),401);
});

test('a stale sign-out retry cannot revoke a newer wallet session in another tab', {timeout:45_000}, async t => {
  const [a,b]=await fixture(t);
  const {page}=a;
  await connect(a);
  for(const tab of [a,b])await walletButton(tab.page,a.user).waitFor();
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:503}),{times:1});
  await walletButton(page,a.user).click();
  await page.getByRole('button',{name:'Sign out'}).click();
  await page.getByText(/Sign-out could not be confirmed/).waitFor();
  const revision=await page.evaluate(()=>sessionStorage.getItem('studio:pending-sign-out'));
  assert.match(revision,/^[a-f0-9]{64}$/);
  // Focus and broadcast refreshes are temporarily unavailable in the first tab.
  let offline=true;
  await page.route('**/api/v1/me',route=>offline ? route.fulfill({status:503}) : route.continue());
  await page.keyboard.press('Escape');
  await walletButton(b.page,a.user).click();
  await b.page.getByRole('button',{name:'Sign out'}).click();
  await walletButton(b.page).waitFor();
  await connect(b);
  await walletButton(b.page,b.user).waitFor();
  await page.locator('header').getByRole('button',{name:'Retry sign-out'}).click();
  await page.getByText(/newer sign-in in another tab stays active/).waitFor();
  await page.route('**/api/v1/auth/logout',route=>{offline=false;return route.continue();},{times:1});
  const response=page.waitForResponse('**/api/v1/auth/logout');
  await page.locator('dialog').getByRole('button',{name:'Retry sign-out'}).click();
  const stale=await response;
  assert.deepEqual(stale.request().postDataJSON(),{revision});
  assert.equal(stale.status(),409);
  await walletButton(page,b.user).waitFor();
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('studio:pending-sign-out')),null);
  await b.page.reload();
  await walletButton(b.page,b.user).waitFor();
});

test('a declined signing prompt releases provider listeners and allows a fresh connection', {timeout:30_000}, async t => {
  const [a] = await fixture(t);
  const {page,user}=a;
  await page.evaluate(()=>{
    const original=window.solana.signMessage;
    window.solana.signMessage=async()=>{
      window.solana.signMessage=original;
      throw Error('Declined test prompt');
    };
  });
  await connect(a);
  await page.getByText(/Sign-in cancelled or expired/).waitFor();
  assert.equal(await page.evaluate(()=>window.observers()),0);
  await page.evaluate(()=>window.staleDisconnect());
  await page.keyboard.press('Escape');
  await connect(a);
  await walletButton(page,user).waitFor();
});

test('cancelling pending verification revokes only that sign-in before another tab continues', { timeout: 30_000 }, async t => {
  const [a, b] = await fixture(t);
  const ready = Promise.withResolvers();
  const release = Promise.withResolvers();
  await a.page.route('**/api/v1/auth/verify', async route => {
    ready.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  await connect(a);
  await ready.promise;
  await a.page.keyboard.press('Escape');
  const revoked = a.page.waitForResponse('**/api/v1/auth/logout');
  release.resolve();
  assert.equal((await revoked).status(), 200);
  await connect(b);
  for (const { page } of [a, b]) {
    await walletButton(page, b.user).waitFor();
    assert.equal(await page.getByText('Use ' + a.user.label).count(), 0);
  }
});

test('public ranks survive a failed page, private ranks clear on failure and session mismatch', { timeout: 30_000 }, async t => {
  const [a] = await fixture(t, { paged: true });
  const { page } = a;
  await page.setViewportSize({ width: 320, height: 780 });
  const retry = page.getByRole('button', { name: 'Retry ranking' });
  const ranking = page.getByText('Holder ranking', { exact: true });
  const founding = page.getByRole('heading', { name: 'Founding list' });
  await page.route('**/api/studio/holders', route => route.fulfill({status:503}), {times:1});
  await page.reload();
  await retry.waitFor();
  await founding.waitFor();
  await retry.click();
  await ranking.waitFor();
  await connect(a);
  await walletButton(page, a.user).waitFor();
  await ranking.click();
  const own = page.getByText(/Your rank #51/);
  await own.waitFor();
  await page.route('**/api/studio/holders', route => route.fulfill({status:429}), {times:1});
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText(/Too many requests/).waitFor();
  await page.getByText(/^#50 ·/).waitFor();
  assert.equal(await own.count(), 0);
  await founding.waitFor();
  await retry.click();
  await page.getByText(/^#51 ·/).waitFor();
  await own.waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320);
  // Revoke this synthetic session without notifying the tab. The next page
  // must detect the changed cookie and forget its previous disclosure.
  const origin = new URL(page.url()).origin;
  const { revision } = await (await page.request.get(origin+'/api/v1/me')).json();
  assert.equal((await page.request.post(origin+'/api/v1/auth/logout', {headers:{origin},data:{revision}})).status(),200);
  const stale = page.waitForResponse('**/api/studio/holders');
  await page.getByRole('button', {name:'Previous'}).click();
  assert.equal((await stale).status(),409);
  await walletButton(page).waitFor();
  await ranking.waitFor();
  assert.equal(await own.count(),0);
  assert.equal(await retry.count(),0);
});

test('manual paging detects a list update and restarts a changed ranking without submitting a wallet again', {timeout:30_000}, async t=>{
  const [a,b]=await fixture(t,{paged:true});
  const {page,user,accessFile}=a;
  await connect(a);
  await walletButton(page,user).waitFor();
  const ranking=page.getByText('Holder ranking',{exact:true});
  await ranking.click();
  await page.getByText(/Your rank #51/).waitFor();
  let checks=0;
  page.on('request',request=>{if(new URL(request.url()).pathname==='/api/studio/eligibility')checks++;});
  await page.locator('#address').fill(b.user.wallet);
  const lookup=page.getByRole('button',{name:'Check address'});
  await lookup.click();
  await page.getByText(/No access on the local founding list/).waitFor();
  const writer=new DatabaseSync(accessFile);
  try {
    applyWhitelist(writer,{launchId:'founding',kind:'founding',operator:'qa',requestId:'extend',expectedVersion:1,
      action:'import',entries:[{wallet:b.user.wallet,cohort:'private'}]});
  } finally {writer.close();}
  const second=page.waitForResponse('**/api/studio/holders');
  await page.getByRole('button',{name:'Next'}).click();
  const {snapshotKey}=await (await second).json();
  await page.getByText(/^#51 ·/).waitFor();
  await page.getByText(/Check this address again/).waitFor();
  assert.equal(checks,1);
  await lookup.click();
  await page.getByText(/Eligible on the local founding list. Version 2/).waitFor();
  // Simulate a preview restart after page two, with the wallet still connected.
  await page.route('**/api/studio/holders',route=>route.fulfill({status:412}),{times:1});
  const prior=page.waitForRequest('**/api/studio/holders');
  await page.getByRole('button',{name:'Previous'}).click();
  assert.deepEqual((await prior).postDataJSON(),{afterRank:0,expectedSnapshot:snapshotKey,expectedWallet:user.wallet});
  const restart=page.getByRole('button',{name:'Restart ranking'});
  await restart.waitFor();
  await walletButton(page,user).waitFor();
  assert.equal(await page.getByText(/Your rank|^#51 ·|Eligible on/).count(),0);
  const first=page.waitForRequest('**/api/studio/holders');
  await restart.click();
  assert.deepEqual((await first).postDataJSON(),{afterRank:0,expectedWallet:user.wallet});
  await ranking.click();
  await page.getByText(/^#1 ·/).waitFor();
  assert.equal(checks,2);
});

test('a connected wallet without a holder rank can independently qualify on a regular list', { timeout: 30_000 }, async t => {
  const [, b] = await fixture(t, { paged: true, launchId: 'regular' });
  const { page, user } = b;
  await connect(b);
  await walletButton(page,user).waitFor();
  await page.getByText('Holder ranking',{exact:true}).click();
  await page.getByText(/Your connected wallet has no rank/).waitFor();
  await page.getByText('Use '+user.label).click();
  await page.getByRole('button',{name:'Check address'}).click();
  await page.getByText(/Eligible on the local presale list/).waitFor();
  assert.doesNotMatch(await page.locator('main').innerText(),/private|cohort|risk|founding list/i);
});
