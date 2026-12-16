import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {createServer as httpServer} from 'node:http';
import {fileURLToPath} from 'node:url';

test('Stake and Earn public projections use exact token math and validated post links', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envFile: false, optimizeDeps: {noDiscovery: true},
    server: {middlewareMode: true, hmr: {server: httpServer()}}, appType: 'custom', logLevel: 'error',
  });
  t.after(() => vite.close());
  const {isPost, parseLink} = await vite.ssrLoadModule('/studio/post-data.tsx');
  const {isPool, amountError, poolStats} = await vite.ssrLoadModule('/studio/participate-data.tsx');
  const post = {
    ticker: '10X', author: 'example', excerpt: 'Original work', url: 'https://x.com/example/status/100',
    rank: 1, score: 70, week: '2026-12-07', settled: true,
  };
  const pool = {
    ticker: '10X', totalStaked: '100000000', remainingRewards: '1000000', founderStake: '10.5',
    asOf: Date.UTC(2026, 11, 1), endsAt: Date.UTC(2026, 11, 11),
  };

  await t.test('normalizes only supported post URLs without visiting or embedding them', () => {
    assert.deepEqual(parseLink(post.url + '?s=20'), {platform: 'X', href: 'https://x.com/i/status/100'});
    assert.deepEqual(parseLink('https://warpcast.com/Eg/0xABCDEF12'), {
      platform: 'Farcaster', href: 'https://farcaster.xyz/eg/0xabcdef12',
    });
    for (const url of ['http://x.com/e/status/1', 'https://x.com/eg', 'https://x.com.evil.test/e/status/1',
      'https://e@x.com/e/status/1', 'https://x.com/e/%2e%2e/eg/status/1', 'https://x.com/e/status/01',
      'https://x.com/e/status/1?url=https://example.org', 'https://farcaster.xyz/e/0x123', 'javascript:alert()']) {
      assert.equal(parseLink(url), null, url);
      assert.equal(isPost({...post, url}), false);
    }
    assert.equal(isPost(post), true);
    for (const patch of [{rank: 0}, {rank: 101}, {score: 101}, {excerpt: '\u202eSpoof'}, {week: '2026-02-30'},
      {week: '2026-11-01T00:00:00Z'}, {settled: 'true'}, {author: ''}]) assert.equal(isPost({...post, ...patch}), false);
  });

  await t.test('15 and 60 months share a launch history and retain collectible identities', async t => {
    // The Studio entry checks the location on import. No browser or network is needed.
    globalThis.location = new URL('https://studio.invalid');
    t.after(() => {delete globalThis.location;});
    const {monthlySnapshot} = await vite.ssrLoadModule('/studio/months.tsx');
    const cutoff = Date.UTC(2024, 2, 1, 15);
    const earlier = monthlySnapshot(false, 15, cutoff - 1);
    assert.equal(earlier.feed.releases[0].activatedAt, Date.UTC(2024, 1, 1, 15));
    const short = monthlySnapshot(true, 15, cutoff);
    const full = monthlySnapshot(true, 60, Date.UTC(2027, 11, 1, 15));
    const identities = ({feed}) => feed.releases.map(r => [r.id, r.ticker, r.name, r.activatedAt, r.market.openFdv]);
    assert.deepEqual(identities(full).slice(-15), identities(short));
    for (const {ticker, market} of short.feed.releases) {
      const later = full.feed.releases.find(r => r.ticker === ticker);
      assert.ok(BigInt(later.market.highFdv) >= BigInt(market.highFdv));
      const keepsake = short.balances.cards.find(c => c.collection === ticker);
      const archived = full.balances.cards.find(c => c.collection === ticker);
      assert.equal(archived.id, keepsake.id);
      assert.equal(archived.level, keepsake.level);
      assert.equal(archived.active, false);
    }
    for (const [{feed, balances}, count, latest] of [[short, 15, 'FRIES'], [full, 60, 'AGAIN']]) {
      assert.equal(feed.releases[0].ticker, latest);
      assert.equal(feed.releases.at(-1).ticker, '10X');
      assert.equal(new Set(feed.releases.map(r => r.id)).size, count);
      assert.equal(feed.releases.filter(r => r.phase === 'active').length, 10);
      assert.equal(feed.releases.filter(r => r.phase === 'historical').length, count - 10);
      assert.equal(balances.positions.length, count);
      assert.equal(new Set(balances.cards.map(c => c.id)).size, count + 2);
      const archive = feed.posts;
      assert.equal(feed.posts, archive);
      assert.ok(archive.length && archive.every(p => p.excerpt.length > 0 && p.excerpt.length <= 500 && !p.url));
      const totals = new Map();
      for (const card of balances.cards) {
        const number = Number(card.id.split('#')[1]);
        assert.ok(number >= 1 && number <= 1000);
        for (const {ticker, amount} of card.rewards) totals.set(ticker, (totals.get(ticker) ?? 0n) + BigInt(amount));
      }
      for (const p of balances.positions) assert.equal(BigInt(p.cards), totals.get(p.ticker) ?? 0n);
    }
  });

  await t.test('rate at a snapshot is distinct from earnings through the finite end', () => {
    assert.equal(isPool(pool), true);
    assert.deepEqual(poolStats(pool), {apr: '36.50%', throughEnd: '1.00%', supplyShare: '10.00%', timeLeft: '10d 0h'});
    assert.equal(poolStats({...pool, remainingRewards: '0.000000001'}).apr, '<0.01%');
    assert.equal(poolStats({...pool, totalStaked: '0', founderStake: '0'}).apr, 'Unavailable');
    assert.equal(poolStats({...pool, endsAt: pool.asOf, remainingRewards: '0'}).apr, 'Unavailable');
    for (const patch of [{totalStaked: '1000000000.000000001'}, {founderStake: '100000000.1'},
      {remainingRewards: '50000000.000000001'}, {asOf: pool.endsAt}, {endsAt: NaN}, {totalStaked: '-1'}]) {
      assert.equal(isPool({...pool, ...patch}), false);
    }
    for (const value of [null, {}, '']) assert.ok(!isPool(value) && !isPost(value));
  });

  await t.test('exact position previews reject overdrafts and floating point shortcuts', () => {
    assert.equal(amountError('0.000000001', '1'), '');
    assert.equal(amountError('1.000000001', '1.000000001'), '');
    assert.equal(amountError('1000000000', '1000000000'), '');
    assert.match(amountError('1.000000002', '1.000000001'), /exceeds/);
    for (const v of ['0', '0.000', '1e2', '1.0000000001', '-1', '0x1', '01', '.5']) assert.ok(amountError(v, '2'));
  });
});
