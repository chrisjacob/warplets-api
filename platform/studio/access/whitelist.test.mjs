import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { encode58 } from '../../server/base58.mjs';
import {
  initWhitelist, initWhitelistReader, lookupEligibility, admissionState, applyWhitelist, previewWhitelist, holderLeaderboard, ownHolderRank,
} from './whitelist.mjs';
import { auditWhitelist } from './audit.mjs';
import { runAccessCommand } from './cli.mjs';

function key(n) {
  const data = Buffer.alloc(32, 7);
  data.writeUInt32LE(n);
  return encode58(data);
}
const alice = key(0);
const ben = key(1);
const cy = key(2);
const asset = key(3);
const card = { asset, wallet: alice, level: 1, launchIndex: 5, mintedAt: 1 };
const row = (wallet, cohort = 'meteora') => ({ wallet, cohort });
const evidence = 'private-reference';
const entry = (expectedVersion, data, kind = 'founding') => ({
  launchId: kind, kind, expectedVersion, operator: 'qa', requestId: 'r' + expectedVersion, ...data,
});
const batch = (version, entries, kind) => entry(version, { action: 'import', entries }, kind);
const review = (version, wallet, decision) => entry(version, { action: 'review', wallet, decision, evidence });
const observe = (version, slot, cards = [card]) =>
  entry(version, { action: 'observe', latestIndex: 5, slot, cards, at: slot + 50, evidence }, 'regular');
const fund = (version, slot, wallet) => entry(version, { action: 'fund', slot, wallet, evidence, asset }, 'regular');

function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initWhitelist(db);
  return db;
}

function localFiles(t) {
  const dir = mkdtempSync(join(tmpdir(), '10x-studio-access-'));
  const dbFile = join(dir, 'studio.sqlite');
  const file = join(dir, 'command.json');
  t.after(() => {
    for (const path of [dbFile, file]) if (existsSync(path)) unlinkSync(path);
    rmdirSync(dir);
  });
  return { dbFile, file, directory: pathToFileURL(dir + sep) };
}

test('unknown is distinct from exclusion, no risk or cohort appears in a public response', t => {
  const db = database(t);
  const status = wallet => lookupEligibility(db, 'founding', wallet);
  assert.equal(status(alice).eligible, null);
  assert.throws(() => status(' ' + alice), TypeError);
  assert.throws(() => status('1'.repeat(32)), TypeError);
  const input = batch(0, [
    row(alice), row(alice, 'collectors'), { ...row(ben), flags: ['funding-cluster'] }, row(ben),
  ]);
  const preview = previewWhitelist(db, input);
  assert.equal(status(alice).version, 0);
  assert.equal(preview.duplicateRows, 2);
  assert.equal(preview.eligibleCount, 1);
  assert.throws(() => applyWhitelist(db, input, 'a'.repeat(64)), /digest changed/);
  assert.equal(status(alice).eligible, null);
  assert.deepEqual(applyWhitelist(db, input, preview.digest), preview);
  assert.deepEqual(status(alice), {
    version: 1, launchId: 'founding', eligible: true, source: 'local-preview', executable: false,
  });
  assert.deepEqual(status(ben), status(cy));
  assert.deepEqual(Object.keys(status(ben)).sort(), ['eligible', 'executable', 'launchId', 'source', 'version']);
  assert.equal(status(ben).eligible, false);
  assert.equal(lookupEligibility(db, 'other', alice).eligible, null);
  const journal = db.prepare('SELECT command FROM studio_access_batches').get();
  assert.match(journal.command, /collectors/);
  assert.match(journal.command, /funding-cluster/);
  assert.doesNotMatch(JSON.stringify(preview), /funding-cluster|collectors|meteora/);
});

test('imports append without overriding exclusions, concurrent versions and changed replays fail', t => {
  const db = database(t);
  const first = batch(0, [row(alice)]);
  const receipt = applyWhitelist(db, first);
  assert.throws(() => applyWhitelist(db, { ...first, entries: [row(ben)] }), /reused/);
  assert.throws(() => applyWhitelist(db, { ...first, requestId: 'other' }), /version/);
  assert.throws(() => applyWhitelist(db, { ...review(1, alice, 'excluded'), evidence: '' }), TypeError);
  assert.equal(applyWhitelist(db, review(1, alice, 'excluded')).eligibleCount, 0);
  assert.throws(() => applyWhitelist(db, batch(2, [row(ben), row('bad')])), TypeError);
  assert.throws(() => applyWhitelist(db, batch(2, [{ ...row(ben), allowance: 2 }])), TypeError);
  assert.equal(lookupEligibility(db, 'founding', ben).version, 2);
  const expanded = applyWhitelist(db, batch(2, [row(alice, 'fomo'), row(ben), row(cy, 'long-term')]));
  assert.equal(expanded.eligibleCount, 2);
  assert.equal(lookupEligibility(db, 'founding', alice).eligible, false);
  assert.deepEqual(applyWhitelist(db, first), receipt);
  const cleared = applyWhitelist(db, review(3, alice, 'clear'));
  assert.equal(cleared.eligibleCount, 3);
  assert.deepEqual(auditWhitelist(db, 'founding'), cleared);
  db.prepare('UPDATE studio_access_wallets SET status=? WHERE wallet=?').run('excluded', alice);
  assert.throws(() => auditWhitelist(db, 'founding'), /Projection mismatch/);
});

test('founding exceeds 10K, regular excess needs a separate documented exception', t => {
  const db = database(t);
  const entries = Array.from({ length: 10_001 }, (_, i) => row(key(i)));
  const count = applyWhitelist(db, batch(0, entries)).eligibleCount;
  assert.equal(count, 10_001);
  const opening = batch(0, entries.slice(0, 9_998), 'regular');
  assert.equal(applyWhitelist(db, opening).eligibleCount, 9_998);
  const cardRoute = observe(1, 5, [{ ...card, wallet: key(9_998) }]);
  assert.equal(applyWhitelist(db, cardRoute).eligibleCount, 9_999);
  const snapshotMs = 20 * 86_400_000;
  const histories = [key(9_999), key(10_000)].map((wallet, index) => ({
    wallet, registeredAtMs: snapshotMs, throughMs: snapshotMs, meme: 'first', decimals: 0,
    complete: true, events: [{ atMs: index * 86_400_000, walletUnits: '10000', stakedUnits: '0' }],
  }));
  const cut = entry(2, { action: 'snapshot', snapshotMs, histories, evidence }, 'regular');
  assert.equal(applyWhitelist(db, cut).eligibleCount, 10_000);
  assert.equal(lookupEligibility(db, 'regular', key(9_999)).eligible, true);
  const overflow = batch(3, entries.slice(-1), 'regular');
  assert.throws(() => applyWhitelist(db, overflow), /above 10K/);
  assert.equal(lookupEligibility(db, 'regular', key(10_000)).eligible, false);
  assert.equal(applyWhitelist(db, { ...overflow, overflowEvidence: evidence }).eligibleCount, count);
});

test('unused Card follows its owner, spent Card stays bound without granting transferable access', t => {
  const db = database(t);
  const eligible = wallet => lookupEligibility(db, 'regular', wallet).eligible;
  const first = observe(0, 10);
  assert.throws(() => applyWhitelist(db, { ...first, kind: 'founding' }), /activated/);
  assert.equal(applyWhitelist(db, first).eligibleCount, 1);
  assert.equal(eligible(alice), true);
  const moved = observe(1, 11, [{ ...card, wallet: ben }]);
  assert.throws(() => applyWhitelist(db, { ...moved, slot: 10 }), /stale/);
  assert.throws(() => applyWhitelist(db, { ...moved, latestIndex: 6 }), /activated/);
  assert.throws(() => applyWhitelist(db, observe(1, 11, [{ ...card, launchIndex: 4 }])), /anchor/);
  assert.equal(applyWhitelist(db, moved).eligibleCount, 1);
  assert.equal(eligible(alice), false);
  assert.equal(eligible(ben), true);
  assert.throws(() => applyWhitelist(db, fund(2, 11, alice)), /eligible/);
  assert.throws(() => applyWhitelist(db, fund(2, 12, ben)), /funding slot/);
  const funded = applyWhitelist(db, fund(2, 11, ben));
  assert.equal(eligible(ben), true);
  assert.deepEqual(applyWhitelist(db, fund(2, 11, ben)), funded);
  assert.throws(() => applyWhitelist(db, fund(3, 11, ben)), /already funded/);
  const transferred = applyWhitelist(db, observe(3, 12, [{ ...card, wallet: cy }]));
  assert.equal(transferred.eligibleCount, 1);
  assert.equal(eligible(ben), false);
  assert.equal(eligible(cy), false);
  assert.deepEqual(admissionState(db, 'regular', ben), {
    version: 4, admitted: true, funded: true, eligible: false, executable: false,
  });
  assert.deepEqual(lookupEligibility(db, 'regular', ben), lookupEligibility(db, 'regular', cy));
  assert.throws(() => applyWhitelist(db, { ...review(4, ben, 'excluded'),
    kind: 'regular', launchId: 'regular' }), /unfunded/);
  assert.throws(() => applyWhitelist(db, batch(4, [{ ...row(ben), flags: ['timing'] }], 'regular')),
    /Funded/);
  assert.deepEqual(auditWhitelist(db, 'regular'), transferred);
  applyWhitelist(db, observe(4, 13, [{ ...card, asset: key(55), wallet: ben }]));
  assert.equal(eligible(ben), false);
  applyWhitelist(db, observe(5, 14, [{ ...card, wallet: ben }]));
  assert.equal(eligible(ben), true);
});

test('funded eligibility checks current Level and preserves independent curated or ranked routes', t => {
  for (const route of ['card', 'curated', 'holder']) {
    const db = database(t);
    const eligible = () => lookupEligibility(db, 'regular', alice).eligible;
    const older = { ...card, launchIndex: 4, level: 2 };
    applyWhitelist(db, observe(0, 1, [older]));
    let version = 1;
    if (route === 'curated') applyWhitelist(db, batch(version++, [row(alice)], 'regular'));
    if (route === 'holder') {
      const snapshotMs = 20 * 86_400_000;
      const histories = [{ wallet: alice, registeredAtMs: snapshotMs, throughMs: snapshotMs,
        meme: 'first', decimals: 0, complete: true, events: [{ atMs: 0, walletUnits: '10000', stakedUnits: '0' }] }];
      applyWhitelist(db, entry(version++, { action: 'snapshot', snapshotMs, histories, evidence }, 'regular'));
    }
    applyWhitelist(db, fund(version++, 1, alice));
    const inactive = applyWhitelist(db, observe(version++, 2, [{ ...older, level: 1 }]));
    assert.equal(eligible(), route !== 'card');
    assert.equal(inactive.eligibleCount, 1);
    applyWhitelist(db, observe(version++, 3, [older]));
    assert.equal(eligible(), true);
    const moved = applyWhitelist(db, observe(version++, 4, [{ ...older, wallet: ben }]));
    assert.equal(eligible(), route !== 'card');
    assert.equal(lookupEligibility(db, 'regular', ben).eligible, false);
    assert.deepEqual(auditWhitelist(db, 'regular'), moved);
  }
});

test('group screening records evidence privately, deduplicates and never grants a curated route', t => {
  const db = database(t);
  const status = wallet => lookupEligibility(db, 'founding', wallet);
  applyWhitelist(db, batch(0, [row(alice)]));
  const linked = entry(1, { action: 'screen', wallets: [alice, ben, ben], evidence, flags: ['exchange-withdrawal'] });
  const preview = previewWhitelist(db, linked);
  assert.equal(preview.screened, 2);
  assert.equal(preview.duplicateRows, 1);
  assert.equal(status(alice).version, 1);
  assert.throws(() => applyWhitelist(db, { ...linked, wallets: [ben, ben] }), /distinct/);
  assert.throws(() => applyWhitelist(db, { ...linked, flags: ['other'] }), /signal/);
  assert.throws(() => applyWhitelist(db, { ...linked, hold: [alice] }), /funding/);
  assert.deepEqual(applyWhitelist(db, linked, preview.digest), preview);
  assert.deepEqual(applyWhitelist(db, linked), preview);
  assert.equal(status(alice).eligible, true);
  assert.deepEqual(status(ben), status(cy));
  const high = entry(2, { action: 'screen', wallets: [alice, ben], flags: ['direct-transfer', 'timing-pattern'],
    evidence, hold: [alice, ben] });
  assert.throws(() => applyWhitelist(db, { ...high, hold: [cy] }), /outside/);
  assert.equal(applyWhitelist(db, high).eligibleCount, 0);
  assert.deepEqual(status(alice), status(cy));
  assert.equal(applyWhitelist(db, review(3, ben, 'clear')).eligibleCount, 0);
  assert.equal(status(ben).eligible, false);
  const cleared = applyWhitelist(db, review(4, alice, 'clear'));
  assert.equal(cleared.eligibleCount, 1);
  assert.equal(status(alice).eligible, true);
  assert.deepEqual(auditWhitelist(db, 'founding'), cleared);
});

test('screening cannot erase exclusions, hold funded wallets or change prior receipts', t => {
  const db = database(t);
  const first = batch(0, [row(alice), row(ben), row(cy)]);
  const imported = applyWhitelist(db, first);
  applyWhitelist(db, review(1, ben, 'excluded'));
  const funded = applyWhitelist(db, entry(2, { action: 'fund', wallet: alice, evidence, slot: 1 }));
  const group = entry(3, { action: 'screen', wallets: [cy, ben, alice], evidence,
    flags: ['repeated-source'], hold: [cy, ben, alice] });
  assert.throws(() => applyWhitelist(db, group), /Funded/);
  assert.deepEqual(auditWhitelist(db, 'founding'), funded);
  const screened = applyWhitelist(db, { ...group, hold: [cy, ben] });
  assert.equal(screened.eligibleCount, 1);
  assert.equal(lookupEligibility(db, 'founding', alice).eligible, true);
  assert.equal(db.prepare('SELECT status FROM studio_access_wallets WHERE wallet=?').get(ben).status, 'excluded');
  assert.deepEqual(applyWhitelist(db, first), imported);
  assert.deepEqual(auditWhitelist(db, 'founding'), screened);
});

test('only explicit complete empty attestations freeze zero Cards or zero registrations', t => {
  const db = database(t);
  const empty = { complete: true, emptyAttested: true };
  const start = observe(0, 1, []);
  const snapshotMs = 20 * 86_400_000;
  const registry = entry(1, { action: 'snapshot', snapshotMs, histories: [], evidence }, 'regular');
  for (const command of [start, registry]) {
    for (const patch of [{}, { complete: true }, { emptyAttested: true },
      { ...empty, complete: false }, { ...empty, emptyAttested: false }, { ...empty, evidence: '' }]) {
      assert.throws(() => applyWhitelist(db, { ...command, ...patch }), TypeError);
    }
    const input = { ...command, ...empty };
    const preview = previewWhitelist(db, input);
    assert.equal(preview.eligibleCount, 0);
    assert.equal(preview.latestIndex, 5);
    assert.equal(preview.lastSlot, 1);
    assert.deepEqual(applyWhitelist(db, input, preview.digest), preview);
    assert.deepEqual(applyWhitelist(db, input), preview);
    assert.deepEqual(auditWhitelist(db, 'regular'), preview);
  }
  assert.equal(auditWhitelist(db, 'regular').ranked, 0);
  assert.equal(lookupEligibility(db, 'regular', alice).eligible, false);
  assert.equal(holderLeaderboard(db, 'regular').snapshotMs, snapshotMs);
  assert.deepEqual(holderLeaderboard(db, 'regular').items, []);
  assert.throws(() => applyWhitelist(db, { ...registry, ...empty, expectedVersion: 2, requestId: 'again' }), /static/);
  assert.throws(() => applyWhitelist(db, { ...observe(2, 1, []), ...empty }), /Stale/);
  assert.throws(() => applyWhitelist(db, { ...observe(2, 2), ...empty }), /empty array/);
  const inactive = applyWhitelist(db, observe(2, 2, [{ ...card, launchIndex: 4 }]));
  assert.equal(inactive.eligibleCount, 0);
  assert.throws(() => applyWhitelist(db, { ...observe(3, 3, []), ...empty }), /previously observed/);
  assert.deepEqual(auditWhitelist(db, 'regular'), inactive);
});

test('additional cards cannot multiply a wallet, expired levels lose admission, static routes survive', t => {
  const db = database(t);
  applyWhitelist(db, batch(0, [row(alice)], 'regular'));
  const old = { ...card, asset: key(4), launchIndex: 4 };
  assert.equal(applyWhitelist(db, observe(1, 1, [card, old])).eligibleCount, 1);
  assert.equal(applyWhitelist(db, observe(2, 2, [{ ...card, wallet: ben }])).eligibleCount, 2);
  assert.equal(lookupEligibility(db, 'regular', alice).eligible, true);
  assert.equal(applyWhitelist(db, observe(3, 3, [{ ...old, wallet: cy }])).eligibleCount, 2);
  assert.equal(lookupEligibility(db, 'regular', cy).eligible, false);
  assert.equal(applyWhitelist(db, observe(4, 4, [{ ...old, wallet: cy, level: 2 }])).eligibleCount, 3);
  assert.equal(lookupEligibility(db, 'regular', cy).eligible, true);
  assert.throws(() => applyWhitelist(db, observe(5, 5, [card, card])), /stale/);
  assert.equal(lookupEligibility(db, 'regular', ben).eligible, true);
  const last = applyWhitelist(db, observe(5, 5, [{ ...old, wallet: cy, level: 1 }]));
  assert.equal(last.eligibleCount, 2);
  assert.equal(lookupEligibility(db, 'regular', cy).eligible, false);
});

test('Cards take priority before the single static ranked holder snapshot, private reviews stay private', t => {
  const db = database(t);
  applyWhitelist(db, observe(0, 1));
  const snapshotMs = 20 * 86_400_000;
  const histories = [alice, ben, cy].map((wallet, index) => ({
    wallet, registeredAtMs: snapshotMs, throughMs: snapshotMs, meme: 'first', decimals: 0,
    complete: true, events: [{ atMs: 0, walletUnits: String(10_000 * 10 ** index), stakedUnits: '0' }],
  }));
  assert.equal(holderLeaderboard(db, 'regular').snapshotMs, null);
  const command = entry(1, { action: 'snapshot', snapshotMs, histories, evidence }, 'regular');
  const receipt = applyWhitelist(db, command);
  assert.equal(receipt.eligibleCount, 3);
  assert.equal(receipt.ranked, 3);
  assert.throws(() => applyWhitelist(db, { ...command, expectedVersion: 2, requestId: 'again' }), /static/);
  const page = holderLeaderboard(db, 'regular', 1, 1);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].rank, 2);
  assert.equal(page.items[0].score, 25);
  assert.equal(JSON.stringify(page).includes(ben), false);
  assert.deepEqual(ownHolderRank(db, 'regular', cy), { rank: 1, score: 30 });
  assert.equal(ownHolderRank(db, 'regular', key(15)), null);
  assert.deepEqual(auditWhitelist(db, 'regular'), receipt);
});

test('private CLI enforces preview digest, handles concurrent writers and audits a read-only DB', t => {
  const { directory, dbFile, file } = localFiles(t);
  const run = (...args) => runAccessCommand(args, directory);
  const first = batch(0, [row(alice)]);
  writeFileSync(file, JSON.stringify(first));
  const preview = run('preview', file);
  assert.equal(existsSync(dbFile), false);
  assert.throws(() => run('apply', file), /reviewed-digest/);
  writeFileSync(file, JSON.stringify(batch(0, [row(ben)])));
  assert.throws(() => run('apply', file, preview.digest), /digest changed/);
  writeFileSync(file, JSON.stringify(first));
  assert.deepEqual(run('apply', file, preview.digest), preview);
  assert.deepEqual(run('audit', 'founding'), preview);
  const reader = new DatabaseSync(dbFile, { readOnly: true });
  try {
    initWhitelist(reader);
    assert.equal(lookupEligibility(reader, 'founding', alice).eligible, true);
    const later = batch(1, [row(cy)]);
    writeFileSync(file, JSON.stringify(later));
    const next = run('preview', file);
    assert.equal(lookupEligibility(reader, 'founding', cy).eligible, false);
    run('apply', file, next.digest);
    assert.equal(lookupEligibility(reader, 'founding', cy).eligible, true);
    assert.throws(() => applyWhitelist(reader, batch(2, [row(ben)])), /readonly/);
    writeFileSync(file, JSON.stringify(entry(2, { action: 'screen', wallets: [ben, cy, cy],
      evidence, flags: ['direct-transfer'], hold: [cy] })));
    const screened = run('preview', file);
    assert.equal(screened.screened, 2);
    assert.equal(lookupEligibility(reader, 'founding', cy).eligible, true);
    assert.throws(() => run('apply', file, next.digest), /digest changed/);
    run('apply', file, screened.digest);
    assert.equal(lookupEligibility(reader, 'founding', ben).eligible, false);
    assert.equal(lookupEligibility(reader, 'founding', cy).eligible, false);
    assert.deepEqual(run('audit', 'founding'), screened);
  } finally { reader.close(); }
});

test('the HTTP reader never waits for a writer or attempts schema repairs', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initWhitelist(db);
  applyWhitelist(db,batch(0,[row(alice)]));
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout,3000);
  assert.equal(initWhitelistReader(db),true);
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout,0);
  assert.equal(db.prepare('PRAGMA query_only').get().query_only,1);
  assert.equal(lookupEligibility(db,'founding',alice).eligible,true);
  assert.throws(()=>applyWhitelist(db,batch(1,[row(ben)])),/readonly/);
});

test('read-only empty DB is unknown and unrelated DBs are never initialized', t => {
  const { dbFile } = localFiles(t);
  new DatabaseSync(dbFile).close();
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    initWhitelist(db);
    assert.equal(lookupEligibility(db, 'founding', alice).eligible, null);
    assert.equal(ownHolderRank(db, 'regular', alice), null);
  } finally { db.close(); }
  const unrelated = new DatabaseSync(':memory:');
  try {
    unrelated.exec('CREATE TABLE keep(id INTEGER)');
    assert.throws(() => initWhitelist(unrelated), /dedicated/);
    assert.equal(unrelated.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table'").get().n, 1);
  } finally { unrelated.close(); }
});
