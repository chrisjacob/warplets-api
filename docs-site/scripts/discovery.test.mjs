import test from 'node:test';
import assert from 'node:assert/strict';
import {origin} from './catalog.mjs';
import {guides, guideManifest, llms} from './publication.mjs';

const entries = guides();
const byPath = new Map(entries.map(page => [page.path,page]));
const read = slug => byPath.get('/'+slug+'/').markdownBody;

test('Readers following only in-text guide links can reach every page from the introduction',()=>{
  const reached = new Set(['/']);
  for (const path of reached) {
    for (const [,href] of byPath.get(path).markdownBody.matchAll(/\]\(([^)]+)\)/g)) {
      const link = new URL(href);
      if (link.origin === origin && byPath.has(link.pathname)) reached.add(link.pathname);
    }
  }
  assert.deepEqual([...byPath.keys()].filter(path=>!reached.has(path)),[]);
});

test('A reader can follow the developer example using the two static indexes',()=>{
  const index = JSON.parse(guideManifest(entries));
  const example = index.guides.find(item=>item.path==='/agents/briefings/');
  const instructions = read('agents/developers');
  for (const value of [index.schema,index.status,example.path,example.markdown,'sha256','versions','archived']) {
    assert.ok(instructions.includes(value),value);
  }
  assert.ok(llms(entries).includes('('+origin+example.markdown+')'));
  assert.match(instructions,/public 10X API.*MCP.*unavailable/);
  assert.match(read('agents/briefings'),/What changed in Robotics this week\?/);
});

test('Preview guides distinguish proposed access, draft expiry, and live transactions',()=>{
  for (const slug of ['agents/briefings','agents/permissions','social/farcaster','social/universe',
    'cards/finder','memes/pool-comparison']) {
    assert.match(read(slug),/unavailable in the public preview/,slug);
  }
  assert.match(read('agents/permissions'),/30 minutes or when the connection expires/);
  assert.match(read('agents/permissions'),/None allows .*publish.*withdraw.*trade.*sign/);
  assert.match(read('cards/finder'),/does not monitor marketplaces/);
  assert.match(read('memes/pool-comparison'),/no order is created/);
  assert.match(read('safety/availability'),/No trading access is confirmed/);
});

test('Cross-posting, excerpt consent and fictional guest participation stay separate',()=>{
  assert.match(read('social/farcaster'),/ordinary mention.*leaves the conversation on Farcaster/);
  assert.match(read('social/farcaster'),/verify a backup before disconnecting/);
  assert.match(read('social/universe'),/no effect on rankings, Trust or Earn/);
  assert.match(read('social/cc0'),/Withdrawing permission.*CC0 dedication still applies/);
  assert.match(read('safety/privacy'),/Revoking a personal connection and withdrawing an excerpt are separate/);
});
