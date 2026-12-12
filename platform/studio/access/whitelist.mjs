import { readFileSync } from 'node:fs';
import { decode58 } from '../../server/base58.mjs';
import { canonicalJson } from '../../security/canonical.mjs';
import { transaction } from '../../storage/database.mjs';
import { cardWeight } from '../cards/cards.mjs';
import { rankHolders } from './holders.mjs';
import { digest, fields, id, integer, list, requireInput, walletKey } from './validation.mjs';

const target = 10_000;
const required = ['launchId', 'kind', 'operator', 'expectedVersion', 'requestId', 'action'];
const local = { source: 'local-preview', executable: false };
const lookupSql = `
  SELECT status, funded,
    EXISTS (SELECT 1 FROM studio_access_cards c WHERE c.launch_id = w.launch_id
      AND c.wallet = w.wallet AND active = 1 AND spent_by IS NULL) AS card,
    (curated OR holder) AS static_route
  FROM studio_access_wallets w WHERE launch_id = ? AND wallet = ?`;

export function initWhitelist(db) {
  const names = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
  requireInput(names.every(row => row.name.startsWith('studio_access_')),
    'Use a dedicated studio access database.');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
  try {
    db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  } catch (error) {
    // SQLITE_READONLY on a brand-new empty file means no cohort exists yet.
    if (error.errcode !== 8 || names.length) throw error;
  }
}

// The HTTP reader must never run schema DDL or wait on the CLI writer.
// A new, empty file can precede the first import. Reopen it on the next check.
export function initWhitelistReader(db) {
  db.exec('PRAGMA busy_timeout=0; PRAGMA query_only=ON; PRAGMA trusted_schema=OFF');
  const schema=db.prepare(`SELECT type,name FROM sqlite_schema
    WHERE type IN ('table','view','trigger') OR name='studio_access_by_owner' LIMIT 6`).all();
  if (!schema.length) return false;
  const required=new Set(['table studio_access_batches','table studio_access_wallets',
    'table studio_access_cards','table studio_access_ranks','index studio_access_by_owner']);
  requireInput(schema.length===required.size && schema.every(row=>required.has(row.type+' '+row.name)),
    'Expected a complete studio access database.');
  return true;
}

function latest(db, launchId) {
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'studio_access_batches'").get()) return null;
  const row = db.prepare(`SELECT receipt FROM studio_access_batches
    WHERE launch_id=? ORDER BY version DESC LIMIT 1`).get(launchId);
  return row ? JSON.parse(row.receipt) : null;
}

// Counts protect a participant's place after first funding. A public result
// or a Sale increase also needs a continuing route at the current cut.
function admitted(row) {
  return Boolean(row && row.status === 'clear' && (row.card || row.static_route || row.funded));
}

// Operator only. Never return admission history or a funding flag to the public.
export function admissionState(db, launchId, wallet) {
  id(launchId);
  walletKey(wallet);
  // Version and admission must refer to a single read snapshot, including when
  // another local process appends a cohort between HTTP requests.
  if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'studio_access_batches'").get()) {
    return { version: 0, admitted: null, funded: false, eligible: null, executable: false };
  }
  const row = db.prepare(`WITH member AS (${lookupSql})
    SELECT (SELECT MAX(version) FROM studio_access_batches WHERE launch_id = ?) AS version,
      status, funded, card, static_route,
      EXISTS (SELECT 1 FROM studio_access_cards
        WHERE launch_id=? AND wallet=? AND active=1 AND spent_by=wallet) AS bound_card
    FROM (SELECT 1) LEFT JOIN member ON 1`).get(launchId, wallet, launchId, launchId, wallet);
  const protectedPlace = row.version ? admitted(row) : null;
  const continuing = row.static_route || (row.funded ? row.bound_card : row.card);
  return { version: row.version ?? 0, admitted: protectedPlace, funded: Boolean(row.funded),
    eligible: protectedPlace && Boolean(continuing), executable: false };
}

export function lookupEligibility(db, launchId, wallet) {
  const { version, eligible } = admissionState(db, launchId, wallet);
  return { ...local, launchId, version, eligible };
}

export function holderLeaderboard(db, launchId, afterRank = 0, limit = 50) {
  id(launchId);
  integer(afterRank);
  integer(limit, 1, 100);
  const head = latest(db, launchId);
  if (!head?.snapshotMs) return { ...local, snapshotMs: null, items: [] };
  const rows = db.prepare(`SELECT rank,wallet,score_quarters FROM studio_access_ranks
    WHERE launch_id=? AND rank>? ORDER BY rank LIMIT ?`).all(launchId, afterRank, limit);
  return { ...local, snapshotMs: head.snapshotMs, items: rows.map(row => ({
    rank: row.rank, addressLabel: row.wallet.slice(0, 5) + '…' + row.wallet.slice(-5),
    score: row.score_quarters / 4,
  })) };
}

export function ownHolderRank(db, launchId, wallet) {
  if (!latest(db, id(launchId))?.snapshotMs) return null;
  const row = db.prepare(`SELECT rank,score_quarters FROM studio_access_ranks
    WHERE launch_id=? AND wallet=?`).get(id(launchId), walletKey(wallet));
  return row ? { rank: row.rank, score: row.score_quarters / 4 } : null;
}

function importCohort(db, c, context) {
  fields(c, [...required, 'entries'], ['overflowEvidence']);
  const save = db.prepare(`INSERT INTO studio_access_wallets(launch_id,wallet,curated,status)
    VALUES (?, ?, 1, ?) ON CONFLICT(launch_id,wallet) DO UPDATE SET
    curated=1, status=CASE WHEN status='excluded' THEN status
      WHEN excluded.status='held' THEN 'held' ELSE status END`);
  // Keep the complete set of cohort labels and risk evidence in the private
  // version journal. Duplicate clean rows cannot erase an earlier flag.
  const unique = new Map();
  for (const entry of list(c.entries)) {
    fields(entry, ['wallet', 'cohort'], ['flags']);
    const wallet = walletKey(entry.wallet);
    id(entry.cohort);
    if (Object.hasOwn(entry, 'flags')) list(entry.flags, 16).forEach(id);
    unique.set(wallet, Boolean(unique.get(wallet) || entry.flags?.length));
  }
  for (const [wallet, flagged] of unique) {
    context.change(wallet, before => {
      requireInput(!flagged || !before?.funded, 'Funded wallet requires separate investigation.');
      save.run(c.launchId, wallet, flagged ? 'held' : 'clear');
    });
  }
  context.receipt.duplicateRows = c.entries.length - unique.size;
}

// Operator-supplied associations are evidence for review, never identity proof.
// A placeholder has no route. Clearing a decision cannot confer curated access.
const signals = new Set(['shared-funding', 'exchange-withdrawal', 'direct-transfer',
  'timing-pattern', 'repeated-source', 'verified-social']);

function screen(db, c, context) {
  fields(c, [...required, 'wallets', 'flags', 'evidence'], ['hold']);
  id(c.evidence);
  const wallets = new Set(list(c.wallets, 20_000, 2).map(walletKey));
  requireInput(wallets.size >= 2, 'An association requires two distinct wallets.');
  const flags = list(c.flags, signals.size);
  requireInput(flags.every(flag => signals.has(flag)), 'Unknown association signal.');
  const hold = new Set(Object.hasOwn(c, 'hold') ? list(c.hold).map(walletKey) : []);
  requireInput(!hold.size || flags.some(flag => !['shared-funding', 'exchange-withdrawal'].includes(flag)),
    'Common funding alone is informational.');
  for (const wallet of hold) requireInput(wallets.has(wallet), 'Review hold outside the screened group.');
  const remember = db.prepare(`INSERT INTO studio_access_wallets(launch_id,wallet,status)
    VALUES (?,?,?) ON CONFLICT(launch_id,wallet) DO UPDATE SET status='held'
    WHERE excluded.status='held' AND studio_access_wallets.status='clear'`);
  for (const wallet of wallets) {
    context.change(wallet, before => {
      requireInput(!hold.has(wallet) || !before?.funded, 'Funded wallet requires separate investigation.');
      remember.run(c.launchId, wallet, hold.has(wallet) ? 'held' : 'clear');
    });
  }
  context.receipt.screened = wallets.size;
  context.receipt.duplicateRows = c.wallets.length - wallets.size;
}

function review(db, c, context) {
  fields(c, [...required, 'wallet', 'decision', 'evidence'], ['overflowEvidence']);
  walletKey(c.wallet);
  id(c.evidence);
  requireInput(['clear', 'held', 'excluded'].includes(c.decision), 'Invalid review decision.');
  // A review cannot create a route or revoke an existing funded participant.
  context.change(c.wallet, before => {
    requireInput(before && !before.funded, 'Review requires a known, unfunded wallet.');
    db.prepare('UPDATE studio_access_wallets SET status=? WHERE launch_id=? AND wallet=?')
      .run(c.decision, c.launchId, c.wallet);
  });
}

// An empty inventory is a positive statement from the fixture operator.
// Preserve existing nonempty transcript formats and their receipt hashes.
function attestedEmpty(c, rows) {
  requireInput(Array.isArray(rows), 'Missing evidence rows.');
  if (rows.length) {
    requireInput(!Object.hasOwn(c, 'emptyAttested') && !Object.hasOwn(c, 'complete'),
      'Empty attestation requires an empty array.');
    return false;
  }
  requireInput(c.complete === true && c.emptyAttested === true, 'Require an explicit, complete empty attestation.');
  return true;
}

function snapshot(db, c, context) {
  fields(c, [...required, 'snapshotMs', 'histories', 'evidence'], ['complete', 'emptyAttested']);
  id(c.evidence);
  integer(c.snapshotMs, 1);
  requireInput(c.kind === 'regular' && context.receipt.snapshotMs === null,
    'Holder snapshot is static and regular-launch only.');
  const ranks = attestedEmpty(c, c.histories) ? [] : rankHolders(c.histories, c.snapshotMs);
  const save = db.prepare('INSERT INTO studio_access_ranks VALUES(?,?,?,?,?,?)');
  const select = db.prepare(`INSERT INTO studio_access_wallets(launch_id,wallet,holder)
    VALUES(?,?,1) ON CONFLICT(launch_id,wallet) DO UPDATE SET holder=1`);
  for (const row of ranks) {
    save.run(c.launchId, row.wallet, row.rank, row.meme, row.scoreQuarters, row.qualifiedAtMs);
    if (context.receipt.eligibleCount < target) {
      context.change(row.wallet, before => {
        if (!before || before.status === 'clear') select.run(c.launchId, row.wallet);
      });
    }
  }
  context.receipt.snapshotMs = c.snapshotMs;
  context.receipt.ranked = ranks.length;
}

function observe(db, c, context) {
  fields(c, [...required, 'latestIndex', 'slot', 'at', 'cards', 'evidence'],
    ['overflowEvidence', 'complete', 'emptyAttested']);
  id(c.evidence);
  integer(c.at, 1);
  integer(c.latestIndex, 1);
  integer(c.slot, Math.max(context.receipt.lastSlot, 1));
  requireInput(c.kind === 'regular' &&
    (context.receipt.latestIndex === null || context.receipt.latestIndex === c.latestIndex),
    'Only already activated collections at the fixed prior launch index can qualify.');
  const empty = attestedEmpty(c, c.cards);
  if (empty) {
    requireInput(c.slot > context.receipt.lastSlot, 'Stale empty Card observation.');
    requireInput(!db.prepare('SELECT 1 FROM studio_access_cards WHERE launch_id=? LIMIT 1').get(c.launchId),
      'Missing previously observed Card.');
  }
  const get = db.prepare('SELECT * FROM studio_access_cards WHERE launch_id=? AND asset=?');
  const touch = db.prepare(`INSERT INTO studio_access_wallets(launch_id,wallet)
    VALUES(?,?) ON CONFLICT(launch_id,wallet) DO NOTHING`);
  const save = db.prepare(`INSERT INTO studio_access_cards
    (launch_id,asset,wallet,anchor,minted_at,observed_at,slot,active)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(launch_id,asset) DO UPDATE SET
    wallet=excluded.wallet, observed_at=excluded.observed_at, slot=excluded.slot, active=excluded.active`);
  for (const card of list(c.cards, target, 0)) {
    fields(card, ['asset', 'wallet', 'level', 'launchIndex', 'mintedAt']);
    decode58(card.asset, 32);
    walletKey(card.wallet);
    integer(card.launchIndex, 1, c.latestIndex);
    integer(card.mintedAt, 1, c.at);
    integer(card.level, 1, 10);
    const prior = get.get(c.launchId, card.asset);
    requireInput(!prior || (prior.anchor === card.launchIndex && prior.minted_at === card.mintedAt &&
      prior.slot < c.slot && prior.observed_at <= c.at), 'Card anchor changed or evidence is stale.');
    const active = Number(cardWeight(card, c.latestIndex, c.at) > 0);
    const write = () => {
      touch.run(c.launchId, card.wallet);
      save.run(c.launchId, card.asset, card.wallet, card.launchIndex, card.mintedAt, c.at, c.slot, active);
    };
    context.change(card.wallet, () => {
      if (prior && prior.wallet !== card.wallet) context.change(prior.wallet, write);
      else write();
    });
  }
  context.receipt.latestIndex = c.latestIndex;
  context.receipt.lastSlot = c.slot;
}

// This is a local receipt simulation only. Funding must eventually be bound to
// the same atomic on-chain check as the escrow, owner and per-wallet amount.
function recordFunding(db, c, context) {
  fields(c, [...required, 'wallet', 'slot', 'evidence'], ['asset']);
  walletKey(c.wallet);
  id(c.evidence);
  integer(c.slot, Math.max(context.receipt.lastSlot, 1));
  context.change(c.wallet, before => {
    requireInput(admitted(before) && !before.funded, 'Wallet already funded or not currently eligible.');
    if (before.card) {
      decode58(c.asset, 32);
      const used = db.prepare(`UPDATE studio_access_cards SET spent_by=?
        WHERE launch_id=? AND asset=? AND wallet=? AND active=1 AND spent_by IS NULL AND slot=?`)
        .run(c.wallet, c.launchId, c.asset, c.wallet, c.slot);
      requireInput(used.changes === 1, 'Require an unused active Card observed at the funding slot.');
    } else {
      requireInput(!Object.hasOwn(c, 'asset'), 'No usable Card route.');
    }
    db.prepare('UPDATE studio_access_wallets SET funded=1 WHERE launch_id=? AND wallet=?')
      .run(c.launchId, c.wallet);
  });
  context.receipt.lastSlot = c.slot;
}

const actions = new Map([
  ['import', importCohort], ['screen', screen], ['review', review], ['snapshot', snapshot],
  ['observe', observe], ['fund', recordFunding],
]);

function execute(db, command) {
  const c = structuredClone(command);
  const action = actions.get(c?.action);
  requireInput(action && ['founding', 'regular'].includes(c.kind), 'Invalid action or launch kind.');
  id(c.launchId);
  id(c.requestId);
  id(c.operator);
  integer(c.expectedVersion, 0, Number.MAX_SAFE_INTEGER - 1);
  if (Object.hasOwn(c, 'overflowEvidence')) id(c.overflowEvidence);
  const hash = digest(['10x.studio.access.v1', c]);
  const prior = db.prepare(`SELECT digest,receipt FROM studio_access_batches
    WHERE launch_id=? AND request_id=?`).get(c.launchId, c.requestId);
  if (prior) {
    requireInput(hash === prior.digest, 'Request ID reused with changed contents.');
    return JSON.parse(prior.receipt);
  }
  const head = latest(db, c.launchId);
  requireInput((head?.version ?? 0) === c.expectedVersion && (!head || head.kind === c.kind),
    'Whitelist version or launch kind changed.');
  const receipt = { ...local, launchId: c.launchId, kind: c.kind, action: c.action,
    version: c.expectedVersion + 1,
    eligibleCount: head?.eligibleCount ?? 0, latestIndex: head?.latestIndex ?? null,
    snapshotMs: head?.snapshotMs ?? null, lastSlot: head?.lastSlot ?? 0 };
  const get = db.prepare(lookupSql);
  function change(wallet, write) {
    const before = get.get(c.launchId, wallet);
    write(before);
    receipt.eligibleCount += Number(admitted(get.get(c.launchId, wallet))) - Number(admitted(before));
  }
  action(db, c, { change, receipt });
  if (c.kind === 'regular' && receipt.eligibleCount > Math.max(target, head?.eligibleCount ?? 0)) {
    requireInput(c.overflowEvidence, 'Regular launch expansion above 10K needs an evidence reference.');
  }
  receipt.digest = digest(['10x.studio.access.receipt.v1', head?.digest ?? null, hash, receipt]);
  db.prepare('INSERT INTO studio_access_batches VALUES(?,?,?,?,?,?,?)')
    .run(c.launchId, receipt.version, c.requestId, hash, canonicalJson(c), canonicalJson(receipt), Date.now());
  return receipt;
}

export function applyWhitelist(db, command, reviewedDigest) {
  return transaction(db, () => {
    const receipt = execute(db, command);
    requireInput(reviewedDigest === undefined || reviewedDigest === receipt.digest, 'Review digest changed.');
    return receipt;
  });
}

export function previewWhitelist(db, command) {
  const rollback = new Error('Preview complete.');
  let receipt;
  try {
    transaction(db, () => {
      receipt = execute(db, command);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  return receipt;
}
