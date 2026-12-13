import {supportedPost, type SupportedPost} from '../../earn/supported-post.mjs';
import rules from '../../studio/standard-v1.json';

export type Pool = {
  ticker: string;
  totalStaked: string;
  remainingRewards: string;
  founderStake?: string;
  asOf: number;
  endsAt: number;
};

export type Post = {
  ticker: string;
  author: string;
  excerpt: string;
  url: string;
  rank: number;
  score: number;
  week: string;
  settled: boolean;
};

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

const scale = 1_000_000_000n;
const supply = BigInt(rules.supply) * scale;
const reserve = supply * BigInt(rules.allocation.stake) / 100n;
const ticker = (s: unknown) => typeof s === 'string' && /^[A-Z0-9]{1,12}$/.test(s);
const millis = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 253402300799999;
const amount = (s: unknown) => typeof s === 'string' && /^(0|[1-9]\d{0,9})(\.\d{1,9})?$/.test(s);

function units(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(9, '0'));
}

export function isPool(input: unknown): input is Pool {
  const p = input as Pool;
  return !!p && ticker(p.ticker) && amount(p.totalStaked) && units(p.totalStaked) <= supply &&
    amount(p.remainingRewards) && units(p.remainingRewards) <= reserve &&
    (p.founderStake === undefined || (amount(p.founderStake) && units(p.founderStake) <= units(p.totalStaked))) &&
    millis(p.asOf) && millis(p.endsAt) && (p.endsAt > p.asOf || units(p.remainingRewards) === 0n);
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

// A position preview may use only the balance on the selected side. A
// positive exact amount must fit the nine-decimal Studio token convention.
export function amountError(value: string, available: string) {
  if (!amount(value) || units(value) === 0n) return 'Enter a positive amount with up to nine decimals.';
  if (!amount(available) || units(value) > units(available)) return 'That exceeds the available balance.';
  return '';
}

function percent(numerator: bigint, denominator: bigint) {
  if (!denominator) return 'Unavailable';
  const bps = numerator * 10_000n / denominator;
  if (numerator > 0n && bps === 0n) return '<0.01%';
  return (bps / 100n).toLocaleString('en-US') + '.' + String(bps % 100n).padStart(2, '0') + '%';
}

export function poolStats(pool: Pool) {
  const total = units(pool.totalStaked);
  const remaining = units(pool.remainingRewards);
  const duration = Math.max(0, pool.endsAt - pool.asOf);
  const day = 86_400_000;
  const days = Math.floor(duration / day);
  const hours = Math.floor(duration % day / 3_600_000);
  return {
    apr: percent(remaining * 365n * BigInt(day), total * BigInt(duration)),
    throughEnd: percent(remaining, total),
    supplyShare: percent(total, supply),
    timeLeft: duration === 0 ? 'Complete' : days ? days + 'd ' + hours + 'h' : hours ? hours + 'h' : '<1h',
  };
}
