// Private, synthetic cohort evidence only. No media decoding, retrieval,
// authorship inference, scoring, publication or settlement authority.
import { freeze } from '../../../ai-review/review-core.mjs';
import { digest, fields, id, integer, list, requireInput as check } from '../../access/validation.mjs';
import { DAY, compare, requireTime } from '../../economics.mjs';
import { WEEK } from '../awards.mjs';

const scope = 'studio.earn.similarity.fixture.v1';
const maxEntries = 4096, bucketLimit = 8;
const full = Symbol('crowded');
const byId = (a, b) => compare(a.id, b.id);
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integrity = ['clear', 'plagiarism', 'unsafe', 'spam', 'removed', 'changed', 'manipulation'];

export function imageTablePin(table) {
  const rows = list(table, maxEntries * 4, 0).map(row => {
    fields(row, ['sha256', 'hash64']);
    check(hex(row.sha256) && typeof row.hash64 === 'string' && /^[0-9a-f]{16}$/.test(row.hash64),
      'Invalid fixture image fingerprint');
    return [row.sha256, row.hash64];
  }).sort((a, b) => compare(a[0], b[0]));
  check(new Set(rows.map(r => r[0])).size === rows.length, 'Duplicate image fingerprint mapping');
  return digest([scope, 'synthetic-64-bit-v1', rows]);
}

function shingles(text) {
  const words = text.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  check(words.length <= 64, 'Snippet outside the local word bound');
  const keys = new Set();
  for (let i = 1; i < words.length; ++i) keys.add(words[i - 1] + ' ' + words[i]);
  return keys.size >= 6 ? keys : new Set();
}

function features(capture, signal, images, used) {
  fields(capture, ['id', 'platform', 'postId', 'authorId', 'text', 'images']);
  const { platform, postId, authorId, text } = capture;
  check(signal && ['x', 'farcaster'].includes(platform) && id(postId) && id(authorId) &&
    typeof text === 'string' && text.length <= 1024 && text.isWellFormed(), 'Invalid synthetic snippet');
  const hashes = list(capture.images, 4, 0);
  check(new Set(hashes).size === hashes.length && hashes.every(hex), 'Invalid captured image hashes');
  // Same preimage as capturePost. The ledger independently checks that
  // this content hash and 48-hour observation belong to the actual entry.
  check(signal.contentHash === digest(['studio.capture.v1', platform, postId, authorId, text, hashes]),
    'Snippet differs from observed capture');
  const bands = new Set(), prints = [];
  for (const hash of hashes) {
    check(images.has(hash), 'Missing approved image fingerprint');
    used.add(hash);
    const value = images.get(hash);
    prints.push(BigInt('0x' + value));
    for (let j = 0; j < 16; j += 4) bands.add(j + ':' + value.slice(j, j + 4));
  }
  const flag = { id: signal.id, text: null, image: null, crowdedText: false, crowdedImage: false };
  return { id: signal.id, terms: shingles(text), bands, prints, flag };
}

// Drop crowded postings before enumerating any candidates. Keep one vote
// per post per key, then compare a candidate pair only once per modality.
function scan(entries, key, evaluate, crowded) {
  const index = new Map();
  for (const [i, row] of entries.entries()) {
    for (const term of row[key]) {
      const bucket = index.get(term);
      if (!bucket) index.set(term, [i]);
      else if (bucket !== full) {
        if (bucket.length === bucketLimit) index.set(term, full);
        else bucket.push(i);
      }
    }
  }
  let checks = 0;
  for (const [i, row] of entries.entries()) {
    const peers = new Set();
    let skipped = 0;
    for (const term of row[key]) {
      const bucket = index.get(term);
      if (bucket === full) skipped++;
      else for (const j of bucket) if (j < i) peers.add(j);
    }
    if (skipped) crowded(row, skipped);
    for (const j of peers) evaluate(row, entries[j]);
    checks += peers.size;
  }
  return checks;
}

function textPair(a, b) {
  let common = 0;
  for (const term of a.terms) if (b.terms.has(term)) common++;
  const union = a.terms.size + b.terms.size - common;
  if (common * 5 < union * 3) return;
  for (const [row, peer] of [[a, b], [b, a]]) {
    const prev = row.flag.text;
    const delta = prev ? common * prev.union - prev.common * union : 1;
    if (delta > 0 || (delta === 0 && peer.id < prev.peer))
      row.flag.text = { peer: peer.id, common, union };
  }
}

function imagePair(a, b) {
  let distance = 4;
  for (const x of a.prints) for (const y of b.prints) {
    let bits = x ^ y, count = 0;
    while (bits && count < distance) { bits &= bits - 1n; count++; }
    if (count < distance) distance = count;
  }
  if (distance > 3) return;
  for (const [row, peer] of [[a, b], [b, a]]) {
    const prev = row.flag.image;
    if (!prev || distance < prev.distance || (distance === prev.distance && peer.id < prev.peer))
      row.flag.image = { peer: peer.id, distance };
  }
}

export function screenCohort(batch, table = [], approvedImagePin) {
  fields(batch, ['source', 'start', 'round', 'at', 'signals', 'captures']);
  const { source, start, round, at } = batch;
  check(source === 'synthetic' && requireTime(at) >= requireTime(start), 'Expected a local synthetic cohort');
  integer(round, 1);
  const mediaPin = imageTablePin(table);
  if (table.length || approvedImagePin !== undefined)
    check(approvedImagePin === mediaPin, 'Image approval pin mismatch');
  const images = new Map(table.map(row => [row.sha256, row.hash64])), used = new Set();
  const signals = list(batch.signals, maxEntries, 0).map(row => {
    fields(row, ['id', 'at', 'contentHash', 'integrity', 'organicBps']);
    const submitted = requireTime(row.at) - 2 * DAY;
    check(id(row.id) && hex(row.contentHash) && row.at <= at && submitted >= start &&
      submitted < start + WEEK && integrity.includes(row.integrity), 'Invalid observation');
    integer(row.organicBps, 0, 10_000);
    return { ...row };
  }).sort(byId);
  const pending = new Map(signals.map(s => [s.id, s]));
  check(pending.size === signals.length, 'Duplicate observation');
  const entries = list(batch.captures, signals.length, signals.length).map(capture => {
    const key = id(capture.id);
    const feature = features(capture, pending.get(key), images, used);
    pending.delete(key);
    return feature;
  }).sort(byId);
  check(!pending.size && used.size === images.size, 'Incomplete cohort or unused image evidence');

  // A missed 3/5 Jaccard match must share at least 3/5 of each item's keys
  // exclusively through crowded buckets. Three differing bits in a 64-bit
  // image print always leave at least one matching 16-bit band.
  const textChecks = scan(entries, 'terms', textPair, (row, n) => {
    row.flag.crowdedText = n * 5 >= row.terms.size * 3;
  });
  const imageChecks = scan(entries, 'bands', imagePair, row => { row.flag.crowdedImage = true; });
  const flags = entries.map(e => e.flag).filter((f, i) => signals[i].integrity === 'clear' &&
    (f.text || f.image || f.crowdedText || f.crowdedImage));
  const pin = digest([scope, start, round, at, signals, mediaPin, flags]);
  const flagged = new Set(flags.map(f => f.id));
  let receipt;

  return freeze({ simulation: true, executable: false, pin, flags, textChecks, imageChecks,
    resolve(review) {
      fields(review, ['pin', 'reviewer', 'decisions']);
      check(review.pin === pin, 'Review refers to another screen');
      const reviewer = id(review.reviewer);
      const decisions = list(review.decisions, flags.length, flags.length).map(d => {
        fields(d, ['id', 'integrity', 'evidence']);
        check(flagged.has(d.id) && ['clear', 'plagiarism'].includes(d.integrity) && id(d.evidence),
          'Invalid private decision');
        return { ...d };
      }).sort(byId);
      const resolved = new Map(decisions.map(d => [d.id, d.integrity]));
      check(resolved.size === flags.length, 'Duplicate or missing private decision');
      const decisionDigest = digest([scope, pin, reviewer, decisions]);
      check(!receipt || receipt.decisionDigest === decisionDigest, 'Conflicting private review');
      receipt ??= freeze({ simulation: true, executable: false, decisionDigest,
        signals: signals.map(s => ({ ...s, integrity: resolved.get(s.id) ?? s.integrity })) });
      return receipt;
    },
  });
}
