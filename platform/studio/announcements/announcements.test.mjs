import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { ANNOUNCEMENT_TERMS, createAnnouncements } from './announcements.mjs';
import { announcementDemo } from './demo.mjs';

const email = 'demo@example.com';
const signup = { email, consent: true, terms: ANNOUNCEMENT_TERMS, source: 'studio' };
const accepted = { accepted: true, simulation: true, externalDelivery: false };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../storage/001-identity.sql', import.meta.url), 'utf8'));
  t.after(() => db.close());
  const origin = 'http://127.0.0.1:4198';
  const backend = createAnnouncements();
  let now = 1_800_000_000_000;
  const request = (action, data, { method = 'POST', headers = {}, peer = 'loopback' } = {}) =>
    backend.handle(db, new Request(origin + '/api/studio/announcements/' + action, {
      method, headers: { origin, 'content-type': 'application/json', ...headers },
      body: method === 'POST' ? JSON.stringify(data) : undefined,
    }), peer, now);
  return { backend, db, request, advance: ms => { now += ms; } };
}

test('only current consent with a fixed alias and approved campaign can enter the isolated inbox', async t => {
  const { backend, request, db } = fixture(t);
  for (const [i, bad] of [{ consent: false }, { consent: 'yes' }, { terms: 'old' },
    { email: 'other@example.com' }, { email: 'demo@example.com.invalid' }, { wallet: 'unneeded' },
    { source: 'unreviewed' }, { source: 'https://example.net' }].entries()) {
    const reply = await request('signup', { ...signup, ...bad }, { peer: 'p' + i });
    assert.equal(reply.status, 400);
    assert.doesNotMatch(await reply.text(), /@|wallet|https:/);
  }
  assert.equal(backend.takePreview(email), null);
  const response = await request('signup', signup);
  assert.equal(response.status, 202);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), accepted);
  assert.equal(backend.inspectPreview(email).state, 'pending');
  const message = backend.takePreview(email);
  assert.equal(message.confirmToken.length, 43);
  assert.equal(message.unsubscribeToken.length, 43);
  assert.ok(message.confirmToken !== message.unsubscribeToken);
  assert.equal(backend.takePreview(email), null);
  assert.deepEqual(await (await request('signup', { ...signup, source: 'fomo' })).json(), accepted);
  assert.equal(backend.inspectPreview(email).source, 'studio');
  assert.equal(backend.takePreview(email), null);
  assert.equal(await request('inbox', {}), null);
  assert.equal(await request('status', {}), null);
  assert.doesNotMatch(JSON.stringify(db.prepare('SELECT * FROM request_limits').all()), /@|studio-launch-v1/);
});

test('confirmation, replay and invalid tokens return a uniform receipt. Unsubscribe prevents later opt-in', async t => {
  const { backend, request, advance } = fixture(t);
  await request('signup', signup);
  const { confirmToken, unsubscribeToken } = backend.takePreview(email);
  async function send(action, token) {
    const response = await request(action, { token });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), accepted);
  }
  await send('confirm', unsubscribeToken);
  await send('unsubscribe', confirmToken);
  await send('confirm', 'x'.repeat(43));
  assert.equal(backend.inspectPreview(email).state, 'pending');
  await send('confirm', confirmToken);
  const first = backend.inspectPreview(email);
  assert.equal(first.state, 'confirmed');
  advance(900_000);
  await send('confirm', confirmToken);
  assert.deepEqual(backend.inspectPreview(email), first);
  assert.deepEqual(await (await request('signup', signup)).json(), accepted);
  assert.equal(backend.takePreview(email), null);
  await send('unsubscribe', unsubscribeToken);
  await send('unsubscribe', unsubscribeToken);
  await send('confirm', confirmToken);
  assert.deepEqual(await (await request('signup', signup)).json(), accepted);
  assert.equal(backend.takePreview(email), null);
  assert.deepEqual(backend.inspectPreview(email), { state: 'suppressed', revokedAt: 1_800_000_900_000 });
});

test('15 minute expiry, reissue, alias separation and pre-confirmation revocation', async t => {
  const { backend, request, advance } = fixture(t);
  await request('signup', signup);
  const old = backend.takePreview(email);
  advance(900_000);
  await request('confirm', { token: old.confirmToken });
  assert.equal(backend.inspectPreview(email).state, 'pending');
  await request('signup', signup);
  const replacement = backend.takePreview(email);
  assert.ok(old.confirmToken !== replacement.confirmToken);
  await request('confirm', { token: old.confirmToken });
  assert.equal(backend.inspectPreview(email).state, 'pending');
  await request('signup', { email: 'demo@example.net', consent: true, terms: ANNOUNCEMENT_TERMS });
  const other = backend.takePreview('demo@example.net');
  await request('unsubscribe', { token: replacement.unsubscribeToken });
  await request('confirm', { token: replacement.confirmToken });
  await request('confirm', { token: other.confirmToken });
  assert.equal(backend.inspectPreview(email).state, 'suppressed');
  assert.equal(backend.inspectPreview('demo@example.net').state, 'confirmed');
});

test('the first unsubscribe still suppresses a replacement before and after confirmation', async t => {
  for (const confirmed of [false, true]) {
    const { backend, request, advance } = fixture(t);
    await request('signup', signup);
    const first = backend.takePreview(email);
    advance(900_000);
    await request('signup', { ...signup, source: 'fomo' });
    const replacement = backend.takePreview(email);
    assert.notEqual(first.confirmToken, replacement.confirmToken);
    await request('confirm', { token: first.confirmToken });
    assert.equal(backend.inspectPreview(email).state, 'pending');
    if (confirmed) {
      await request('confirm', { token: replacement.confirmToken });
      assert.equal(backend.inspectPreview(email).state, 'confirmed');
    }
    assert.deepEqual(await (await request('unsubscribe', { token: first.unsubscribeToken })).json(), accepted);
    await request('confirm', { token: replacement.confirmToken });
    await request('signup', signup);
    assert.deepEqual(backend.inspectPreview(email), { state: 'suppressed', revokedAt: 1_800_000_900_000 });
    assert.equal(backend.takePreview(email), null);
  }
});

test('same-origin bounded POST only and separate signup quota cannot prevent one-click unsubscribe', async t => {
  const { backend, request, advance } = fixture(t);
  assert.equal((await request('signup', signup, { method: 'GET' })).status, 405);
  assert.equal((await request('signup', signup, { headers: { origin: 'https://example.net' } })).status, 403);
  assert.equal((await request('signup', signup, { headers: { 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await request('confirm?token=forbidden', {})).status, 400);
  assert.equal((await request('confirm', { token: 'bad' })).status, 400);
  assert.equal((await request('signup', { padding: 'x'.repeat(600) })).status, 413);
  for (let i = 0; i < 4; i++) assert.equal((await request('signup', signup)).status, 202);
  assert.equal((await request('signup', signup)).status, 429);
  const message = backend.takePreview(email);
  assert.equal((await request('unsubscribe', { token: message.unsubscribeToken })).status, 202);
  assert.equal(backend.inspectPreview(email).state, 'suppressed');
  advance(60_000);
  assert.equal((await request('signup', signup)).status, 202);
  assert.equal(backend.takePreview(email), null);
});

test('loopback rehearsal runs every stage and returns no tokens, email, wallet or provider payload', async () => {
  assert.deepEqual(await announcementDemo(), {
    states: ['pending', 'confirmed', 'suppressed', 'suppressed'], simulation: true, externalDelivery: false,
  });
});
