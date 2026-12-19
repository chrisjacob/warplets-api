import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createLocalServer } from '../../server/local-http.mjs';
import { ANNOUNCEMENT_TERMS, createAnnouncements } from './announcements.mjs';

export async function announcementDemo() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../storage/001-identity.sql', import.meta.url), 'utf8'));
  const service = createAnnouncements();
  const server = createLocalServer(async (request, peer) =>
    await service.handle(db, request, peer, Date.now()) ?? new Response(null, { status: 404 }));
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const email = 'demo@example.com';
    const states = [];
    async function post(action, data, expected) {
      const result = await fetch(origin + '/api/studio/announcements/' + action,
        { method: 'POST', redirect: 'error', headers: { origin, 'content-type': 'application/json' },
          body: JSON.stringify(data) });
      const state = service.inspectPreview(email)?.state;
      if (result.status !== 202 || (await result.json()).externalDelivery !== false || state !== expected)
        throw Error('Unexpected consent rehearsal result.');
      states.push(state);
    }
    const input = { email, consent: true, terms: ANNOUNCEMENT_TERMS, source: 'studio' };
    await post('signup', input, 'pending');
    const message = service.takePreview(email);
    await post('confirm', { token: message.confirmToken }, 'confirmed');
    await post('unsubscribe', { token: message.unsubscribeToken }, 'suppressed');
    await post('signup', input, 'suppressed');
    if (service.takePreview(email)) throw Error('Suppressed alias was issued another message.');
    return { states, simulation: true, externalDelivery: false };
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await announcementDemo()));
}
