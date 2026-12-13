// Only intercepted browser reads can supply these sample balances and posts.
// Local app routes must never visit a pasted URL or send a submission.
import {test} from 'node:test';
import {once} from 'node:events';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {createStudio} from '../../studio/server.mjs';

const session = {chain: 'solana', wallet: '1'.repeat(32), revision: 'f'.repeat(64), expiresAt: Date.now() + 600_000};
const position = {
  ticker: '10X', liquid: '1000.05', staked: '24.000000001', unvested: '1000', vested: '5',
  cards: '0', stake: '10.1', earn: '17.02', refund: '1.7',
};
const submission = {available: true, status: 'In review', eligibleTickers: ['10X'], score: 77, rank: 32};
const balances = {positions: [position], cards: [], highestLevel: 0, submission};
const release = {id: '10x', ticker: '10X', name: '10X Everything', phase: 'active', spec: 'standard-v1'};
const asOf = Date.now() - 1000;
const pool = {ticker: '10X', totalStaked: '100000000', founderStake: '10', remainingRewards: '1000000',
  asOf, endsAt: asOf + 10 * 86_400_000};
const post = {
  ticker: '10X', author: 'Example creator', excerpt: 'A rocket built from all my first drafts. What would you 10X?',
  rank: 1, score: 78, week: '2026-12-07', settled: false, url: 'https://x.com/example/status/23?t=1',
};
const sample = {
  simulation: true,
  releases: [release, {...release, id: 'test', ticker: 'TEST', name: 'Example'}],
  pools: [pool, {...pool, ticker: 'TEST', totalStaked: '0', founderStake: '0'}],
  posts: [post, {...post, excerpt: 'Local test <script>not executed</script>', week: '2026-11-30', url: 'https://warpcast.com/example/0x12345678', settled: true}],
};

test('Stake and Earn keep public examples separate from scoped wallet views', async t => {
  const server = createStudio({accessFile: null});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch(process.env.BROWSER_EXE ?
    {executablePath: process.env.BROWSER_EXE, headless: true} : {channel: 'chrome', headless: true});
  t.after(() => browser.close());
  const out = process.env.STUDIO_SCREENSHOTS;
  if (out) mkdirSync(out, {recursive: true});

  for (const width of [320, 390, 1440]) {
    const page = await browser.newPage({viewport: {width, height: 900}, serviceWorkers: 'block'});
    page.setDefaultTimeout(5500);
    const errors = [];
    let connected = false;
    let feed = null;
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (/Content Security Policy/i.test(msg.text())) errors.push(msg.text()); });
    await page.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin !== origin || /wallet-adapters|\/api\/v1\/auth|paste-example/.test(url.href)) {
        errors.push('unexpected request ' + url.pathname);
        return route.abort();
      }
      if (url.pathname === '/api/v1/me' && connected) return route.fulfill({json: session});
      if (url.pathname === '/api/studio/ecosystem' && feed) return route.fulfill({json: feed});
      if (url.pathname === '/api/studio/portfolio' && connected && req.method() === 'POST' &&
        req.postData() === JSON.stringify({revision: session.revision})) {
        return route.fulfill({json: {...session, asOf: Date.now(), simulation: true, eligible: true, rank: 32, balances}});
      }
      if (req.method() !== 'GET') {
        errors.push('unexpected write ' + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    async function fit(label) {
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, label + ' overflow');
      assert.deepEqual(errors, []);
      if (out && width > 320) {
        if (width < 600) await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path: join(out, label + '-' + width + '.png'), fullPage: width >= 600});
      }
    }
    await page.goto(origin + '/stake');
    await page.getByText('No active pools').waitFor();
    assert.equal(await page.locator('#stake-practice').count(), 0);
    await fit('pools-before-launch');
    await page.locator('#my-stakes').click();
    assert.equal(await page.locator('.manage-stake').count(), 0);

    await page.goto(origin + '/earn');
    const url = page.locator('#post-url');
    await url.waitFor();
    await fit('earn-before-launch');
    assert.equal(await page.locator('#report').count(), 0);
    await url.fill('https://x.com.evil.invalid/paste-example/status/1');
    assert.equal(await url.getAttribute('aria-invalid'), 'true');
    await url.fill('https://x.com/paste_example/status/111');
    await page.getByText(/X link recognized/).waitFor();
    await url.fill('https://farcaster.xyz/paste-example/0xabcdef12');
    await page.getByText(/Farcaster link recognized/).waitFor();

    feed = sample;
    await page.goto(origin + '/stake');
    await page.getByText('36.50%').waitFor();
    assert.equal(await page.locator('.pool-metrics').count(), 2);
    await fit('pools-sample');
    connected = true;
    await page.goto(origin + '/stake#my-stakes');
    await page.reload(); // Fragment-only navigation keeps the previous document and session.
    const manage = page.locator('.manage-stake');
    await manage.getByText('Max').click();
    assert.equal(await manage.locator('input').inputValue(), '1000.05');
    await manage.getByRole('button', {name: 'Unstake', exact: true}).click();
    await manage.locator('input').fill('24.000000002');
    await manage.getByText(/exceeds the available/).waitFor();
    await manage.locator('input').fill('0.000000001');
    assert.equal(await manage.locator('input').getAttribute('aria-invalid'), 'false');
    await manage.getByText('Unstake all').click();
    assert.equal(await manage.locator('input').inputValue(), '24.000000001');
    assert.ok(await manage.getByText('Unstake unavailable').isDisabled());
    await page.locator('.claims summary').click();
    assert.ok(await page.getByText('Claim & Restake', {exact: true}).isDisabled());
    await fit('my-stakes-sample');

    await page.goto(origin + '/earn');
    await page.getByText('One submission available today').waitFor();
    await page.getByText('1X multiplier').waitFor();
    await page.getByText('77 / 100').waitFor();
    await page.getByText('17.02 $10X').waitFor();
    assert.ok(await page.getByText('Submit unavailable').isDisabled());
    assert.equal(await url.inputValue(), '');
    assert.equal(await page.locator('.creator-row a').getAttribute('href'), 'https://x.com/i/status/23');
    await fit('earn-sample');
    await page.locator('#choose-meme').selectOption('TEST');
    await page.getByText('Eligibility unconfirmed').waitFor();
    await page.getByText(/US\$10 staked in \$TEST/).waitFor();
    await page.locator('#week').selectOption('2026-11-30');
    await page.getByText('Local test <script>not executed</script>').waitFor();
    assert.equal(await page.locator('.creator-row script').count(), 0);
    assert.equal(await page.locator('.creator-row a').getAttribute('href'), 'https://farcaster.xyz/example/0x12345678');
    assert.deepEqual(errors, []);
    await page.close();
  }
});
