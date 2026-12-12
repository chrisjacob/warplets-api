// Synthetic, offline observations. No identities or data obtained from a platform.
import { encode58 } from '../../server/base58.mjs';
import { DAY, TOKEN } from '../economics.mjs';
import { schedule } from './awards.mjs';

export const start = Date.parse('2026-12-07T00:00:00Z') / 1_000;
export const { close, reviewAt, qaAt, settleAt } = schedule(start);
export function address(index) {
  const key = Buffer.alloc(32, 14);
  key.writeUInt32BE(index);
  return encode58(key);
}

export function stake(at, wallet, meme = '10X', units = 100n * TOKEN) {
  return { at, wallet, meme, units, slot: at, finalized: true, price: {
    meme, source: 'jupiter-v3', status: 'current', quality: 'accepted',
    observedAt: at, blockId: at, usd: '0.10', crossCheck: { at, source: 'official-pool-twap', passed: true },
  } };
}

export function submission(index, { wallet = address(index), platform = 'farcaster',
  at = start, level = 1, meme = '10X' } = {}) {
  const authorId = String(index + 1);
  const x = platform === 'x';
  const postId = x ? authorId : '0x' + authorId.padStart(40, '0');
  const url = x ? 'https://x.com/i/status/' + postId : 'https://farcaster.xyz/fixture/' + postId;
  return { id: 'post-' + index, at, wallet, meme,
    link: { at, wallet, platform, authorId, verified: true, evidence: 'fixture-link', method: x ? 'oauth' : 'siwf' },
    post: { url, postId, authorId, text: 'SYNTHETIC local contribution ' + index,
      images: [], observedAt: at, complete: true, ...(x ? { editIds: [postId] } : {}) },
    cards: { at, slot: at, wallet, latestIndex: 1, complete: true,
      items: level === 1 ? [] : [{ level, launchIndex: 1, mintedAt: at }] },
    stake: stake(at, wallet, meme) };
}

export function observation(receipt, integrity = 'clear') {
  return { id: receipt.id, contentHash: receipt.contentHash, at: receipt.observeAt, integrity, organicBps: 7500 };
}

export function evaluation(job, raw = 80) {
  return { jobId: job.jobId, model: job.model, status: 'completed', assessment: {
    valid: true, reason: 'valid', quote: job.untrusted.text.slice(0, 16), image: job.untrusted.images[0] ?? '',
    relevance: Math.min(raw, 25), originality: Math.max(0, Math.min(raw - 25, 35)),
    community: Math.max(0, Math.min(raw - 60, 25)), impact: Math.max(0, raw - 85),
  } };
}

export function reviewPlan(receipts, overrides = {}) {
  return { start, at: reviewAt, operator: 'qa', reason: 'weekly', round: 1,
    signals: receipts.map(receipt => observation(receipt)), ...overrides };
}

export function fixtureWeek(overrides = {}) {
  return { start, at: start, memes: [{ id: '10X', launch: start - DAY }], ...overrides };
}
