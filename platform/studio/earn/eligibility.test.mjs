import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY, SUPPLY, TOKEN } from '../economics.mjs';
import { capturePost } from './eligibility.mjs';
import { EarnLedger, stakeEligible } from './cohort.mjs';
import { address, fixtureWeek, stake, start, submission } from './fixtures.mjs';

const alice = address(1);
const check = p => stakeEligible(p, alice, '10X', start);
function price(update) {
  const p = stake(start, alice);
  Object.assign(p.price, update);
  return p;
}

test('stake threshold uses exact claimed units, a common finalized cut and corroborated decimal prices', () => {
  assert.equal(check(stake(start, alice)), true);
  assert.equal(check(stake(start, alice, '10X', 100n * TOKEN - 1n)), false);
  assert.equal(check(price({ usd: '0.099999999999999999' })), false);
  assert.equal(check(price({ usd: '0.100000000000000001' })), true);
  for (const bad of [
    stake(start - 1, alice), stake(start, address(2)), stake(start, alice, 'OTHER'),
    { ...stake(start, alice), finalized: false }, price({ blockId: start + 1 }), price({ meme: 'OTHER' }),
    price({ source: 'anonymous' }), price({ usd: '0' }), price({ usd: 1.25 }), price({ usd: '1e-4' }),
    price({ crossCheck: { passed: false, source: 'official-pool-twap', at: start } }),
    price({ observedAt: start - 61 }), price({ observedAt: start + 1 }),
  ]) assert.throws(() => check(bad));
});

test('only a transient outage allows validated cache for at most 24 hours, never a missing mint or quality hold', () => {
  const cached = { status: 'transient-outage', observedAt: start - DAY };
  assert.equal(check(price(cached)), true);
  for (const bad of [{ status: 'missing' }, { status: 'rejected' }, { quality: 'rejected' },
    { observedAt: start - DAY - 1 }, { observedAt: start + 1 },
    { crossCheck: { source: 'official-pool-twap', at: start - 1, passed: true } },
  ]) assert.throws(() => check(price({ ...cached, ...bad })), /Defer/);
});

test('admission checks wallet, verified author, complete captures and stake before consuming a daily slot', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const entry = submission(1);
  for (const patch of [
    { link: { ...entry.link, verified: false } }, { link: { ...entry.link, wallet: address(2) } },
    { link: { ...entry.link, authorId: '3' } }, { link: { ...entry.link, platform: 'x' } },
    { link: { ...entry.link, at: start + 1 } }, { link: { ...entry.link, method: 'oauth' } },
    { post: { ...entry.post, complete: false } }, { post: { ...entry.post, postId: '0xabcdefab' } },
    { post: { ...entry.post, url: 'https://farcaster.xyz.example/evil/0x00000000' } },
    { post: { ...entry.post, url: 'https://127.0.0.1/status/1' } },
    { post: { ...entry.post, text: '   ' } }, { post: { ...entry.post, images: ['http://localhost'] } },
    { stake: stake(start, alice, '10X', 99n * TOKEN) }, { cards: { ...entry.cards, complete: false } },
    { cards: { ...entry.cards, slot: start + 1 } }, { raw: 100 },
  ]) assert.throws(() => ledger.submit({ ...entry, ...patch }));
  const receipt = ledger.submit(entry);
  assert.equal(receipt, ledger.submit(entry));
  assert.throws(() => ledger.submit({ ...entry, at: start + 1 }), /replay/);
});

test('global daily admission and edit-chain dedup extend across platforms, memes, wallets and weeks', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  ledger.activate({ id: 'Y', at: start });
  const original = submission(1, { platform: 'x' });
  ledger.submit(original);
  assert.throws(() => ledger.submit(submission(2, { wallet: alice, meme: 'Y' })), /One submission/);
  const update = submission(3, { platform: 'x' });
  update.post.editIds = [original.post.postId, update.post.postId];
  assert.throws(() => ledger.submit(update), /Duplicate/);
  const copy = submission(4);
  copy.post.text = '  SYnThetic   local\u200d  contribution １ ';
  assert.throws(() => ledger.submit(copy), /Duplicate/);
  for (let i = 1; i < 7; i++) {
    ledger.submit(submission(10 + i, { wallet: alice, meme: 'Y', at: start + i * DAY }));
  }
  const next = start + 7 * DAY;
  ledger.open({ start: next, at: next });
  const later = submission(30, { wallet: alice, meme: 'Y', at: next });
  later.post.text = original.post.text;
  assert.throws(() => ledger.submit(later), /Duplicate/);
  ledger.submit(submission(31, { wallet: alice, at: next }));
});

test('Farcaster short links reserve the canonical URL, author prefix and full hash without changing the tie key', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const first = submission(1);
  const canonical = capturePost(first.post, first.link, first.wallet, start);
  first.post.url = 'https://warpcast.com/Fixture/0x00000000?utm_source=test';
  const short = capturePost(first.post, first.link, first.wallet, start);
  assert.equal(short.aliases[0], canonical.aliases[0]);
  ledger.submit(first);
  const linked = submission(2);
  linked.post.url = 'https://farcaster.xyz/fixture/0x00000000';
  const previous = ledger.checkpoint();
  assert.throws(() => ledger.submit(linked), /Duplicate/);
  linked.post.url = 'https://farcaster.xyz/renamed/0x00000000';
  linked.link.authorId = linked.post.authorId = first.post.authorId;
  assert.throws(() => ledger.submit(linked), /Duplicate/);
  linked.post.url = 'https://farcaster.xyz/renamed/' + first.post.postId;
  linked.post.postId = first.post.postId;
  assert.throws(() => ledger.submit(linked), /Duplicate/);
  assert.deepEqual(ledger.checkpoint(), previous);
  // A genuinely different fully resolved cast can still be submitted.
  ledger.submit(submission(2));
  const copy = EarnLedger.replay(ledger.journal(), ledger.checkpoint());
  assert.deepEqual(copy.checkpoint(), ledger.checkpoint());
});

test('submission rejects inconsistent prices and excess stake before consuming the post or UTC day', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const first = submission(1);
  first.stake.units = SUPPLY - 100n * TOKEN;
  ledger.submit(first);
  const previous = ledger.checkpoint();
  const second = submission(2);
  second.stake.units = 10n * TOKEN;
  second.stake.price.usd = '1.00';
  assert.throws(() => ledger.submit(second), /source block/);
  second.stake.price.blockId--;
  assert.throws(() => ledger.submit(second), /same finalized slot/);
  const corrected = submission(2);
  corrected.stake.units++;
  assert.throws(() => ledger.submit(corrected), /Aggregate stake/);
  assert.deepEqual(ledger.checkpoint(), previous);
  corrected.stake.units--;
  ledger.submit(corrected);
  assert.equal(ledger.checkpoint().count, previous.count + 1);
});

test('stake slots advance across weeks and a source block cannot be repriced at a later cut', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  ledger.submit(submission(1));
  const later = submission(2, { at: start + 1 });
  later.stake.price.blockId = start;
  later.stake.price.usd = '0.100000000000000001';
  assert.throws(() => ledger.submit(later), /source block/);
  later.stake.price.usd = '0.1';
  ledger.submit(later);
  const next = start + 7 * DAY;
  ledger.open({ start: next, at: next });
  const stale = submission(3, { at: next });
  for (const slot of [start, start + 1]) {
    stale.stake.slot = stale.cards.slot = stale.stake.price.blockId = slot;
    assert.throws(() => ledger.submit(stale), /finalized stake slot/);
  }
  ledger.submit(submission(3, { at: next }));
});

test('capture the highest active minted Level at submission and ignore unactivated or completed levels', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const entry = submission(1);
  entry.cards.latestIndex = 9;
  entry.cards.items = [
    { launchIndex: 9, level: 4, mintedAt: start },
    { launchIndex: 1, level: 8, mintedAt: start },
    { launchIndex: 9, level: 10, mintedAt: null },
    { launchIndex: null, level: 10, mintedAt: start },
    { launchIndex: 9, level: 2, mintedAt: start },
  ];
  const receipt = ledger.submit(entry);
  entry.cards.items[0].level = 10;
  assert.equal(receipt.level, 4);
  assert.equal(ledger.submit(submission(2)).level, 1);
  assert.throws(() => ledger.submit(submission(3, { meme: 'absent' })), /emitting/);
});
