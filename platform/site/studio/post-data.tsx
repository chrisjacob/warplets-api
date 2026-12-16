import {supportedPost, type SupportedPost} from '../../earn/supported-post.mjs';
import rules from '../../studio/standard-v1.json';

import {ticker,type Post} from './participate-data';

// Use the ledger's URL normalizer. Recognition is not identity, consent or
// authorship verification. No third-party HTML, embeds or visits on paste.
const platforms: Record<SupportedPost['source'], string> = {x: 'X', farcaster: 'Farcaster'};
export function parseLink(value: string) {
  if (!/^https:\/\/[a-z.]+\//i.test(value) || value.split(/[?#]/)[0].includes('%')) return null;
  try {
    const post = supportedPost(value);
    return {platform: platforms[post.source], href: post.canonicalUrl};
  } catch {
    return null;
  }
}

function text(value: unknown, max: number) {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0 &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value);
}

export function isPost(input: unknown): input is Post {
  const post = input as Post;
  return !!post && ticker(post.ticker) && text(post.author, 64) && text(post.excerpt, 500) &&
    text(post.url, 2048) && !!parseLink(post.url) &&
    Number.isInteger(post.rank) && post.rank >= 1 && post.rank <= rules.earn.winners &&
    Number.isInteger(post.score) && post.score >= 0 && post.score <= 100 &&
    typeof post.settled === 'boolean' && typeof post.week === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(post.week) && Number.isFinite(Date.parse(post.week)) &&
    new Date(post.week).toISOString().startsWith(post.week);
}
