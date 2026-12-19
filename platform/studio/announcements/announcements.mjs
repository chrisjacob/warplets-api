import { createHash, createHmac, randomBytes } from 'node:crypto';
import { consumeQuota } from '../../server/auth.mjs';
import { failure, json } from '../../server/responses.mjs';
import { BodyInputError, boundedJson } from '../../server/body.mjs';

export const ANNOUNCEMENT_TERMS = 'studio-launch-v1';
const routes = new Map(['signup', 'confirm', 'unsubscribe']
  .map(action => ['/api/studio/announcements/' + action, action]));
const aliases = new Map([['demo@example.com', 1], ['demo@example.org', 2], ['demo@example.net', 3]]);
const sources = new Set(['studio', 'meteora', 'nft-collectors', 'long-term-holders', 'fomo', 'warplets']);
const ttl = 15 * 60_000;
const digest = token => createHash('sha256').update(token).digest('hex');
const issue = () => randomBytes(32).toString('base64url');
const accepted = () => json({ accepted: true, simulation: true, externalDelivery: false }, 202);
const invalid = () => failure(400, 'invalid_input', 'Use the studio example and current consent terms.');

// Three fixed aliases, no address storage, external transport, logs or wallet linkage.
// Only the local test harness can read preview messages. Never route those methods.
export function createAnnouncements() {
  const records = new Map(), inbox = new Map();
  // A replacement confirmation must never strand an earlier unsubscribe.
  // Scope revocation to this alias and this disposable in-memory rehearsal.
  const revocationKey = randomBytes(32);
  const revokeToken = alias => createHmac('sha256', revocationKey)
    .update('studio-unsubscribe-v1:' + alias).digest('base64url');

  function signup(input, now) {
    const alias = aliases.get(input.email);
    if (!alias || input.consent !== true || input.terms !== ANNOUNCEMENT_TERMS ||
      Object.keys(input).some(k => !['email', 'consent', 'terms', 'source'].includes(k)) ||
      (Object.hasOwn(input, 'source') && !sources.has(input.source))) return invalid();
    const prior = records.get(alias);
    if (!prior || (prior.state === 'pending' && now >= prior.expiresAt)) {
      const confirmToken = issue(), unsubscribeToken = revokeToken(alias);
      records.set(alias, { state: 'pending', terms: input.terms, requestedAt: now,
        expiresAt: now + ttl, source: input.source ?? null,
        confirm: digest(confirmToken), unsubscribe: digest(unsubscribeToken) });
      inbox.set(alias, Object.freeze({ confirmToken, unsubscribeToken }));
    }
    return accepted();
  }

  function consume(action, input, now) {
    if (Object.keys(input).length !== 1 || typeof input.token !== 'string' ||
      !/^[a-zA-Z0-9_-]{43}$/.test(input.token)) return invalid();
    const hashed = digest(input.token);
    for (const [alias, row] of records) {
      if (row[action] !== hashed) continue;
      if (action === 'unsubscribe') {
        // Revoke even an unconfirmed opt-in. Remove attribution and all token digests.
        records.set(alias, { state: 'suppressed', revokedAt: now });
      } else if (row.state === 'pending' && now >= row.requestedAt && now < row.expiresAt) {
        records.set(alias, { state: 'confirmed', terms: row.terms, source: row.source,
          requestedAt: row.requestedAt, confirmedAt: now, unsubscribe: row.unsubscribe });
      }
      inbox.delete(alias);
    }
    return accepted();
  }

  async function handle(identity, request, peer, now) {
    const url = new URL(request.url);
    const action = routes.get(url.pathname);
    if (!action) return null;
    if (request.method !== 'POST') return failure(405, 'method', 'Use POST.', { allow: 'POST' });
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || request.headers.get('origin') !== url.origin)
      return failure(403, 'invalid_origin', 'Use the local studio origin.');
    if (url.search || url.hash) return invalid();
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      return failure(415, 'json_only', 'Use JSON.');
    const limited = consumeQuota(identity, 'announcements:' + action + ':' + peer, now, action === 'signup' ? 5 : 20);
    if (limited) return limited;
    let body;
    try { body = await boundedJson(request, 512); }
    catch (error) {
      if (error instanceof BodyInputError) return failure(error.status, error.code, error.message);
      throw error;
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
    return action === 'signup' ? signup(body, now) : consume(action, body, now);
  }

  return Object.freeze({
    handle,
    takePreview(email) {
      const alias = aliases.get(email);
      const message = inbox.get(alias);
      inbox.delete(alias);
      return message ?? null;
    },
    inspectPreview(email) {
      const row = records.get(aliases.get(email));
      if (!row) return null;
      const { confirm, unsubscribe, ...summary } = row;
      return summary;
    },
  });
}
