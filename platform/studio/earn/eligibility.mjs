import { supportedPost } from '../../earn/supported-post.mjs';
import { cardWeight } from '../cards/cards.mjs';
import { DAY, SUPPLY, TOKEN, requireAmount, requireTime } from '../economics.mjs';
import { digest, fields, id, integer, list, requireInput as check, walletKey } from '../access/validation.mjs';

const numeric = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value) &&
  BigInt(value) <= (1n << 64n) - 1n;

// Trusted, normalized fixture captures only. Neither a URL nor a handle
// proves authorship. A connector must verify the link against a wallet session.
const adapters = {
  x(post, parsed, link) {
    check(['oauth', 'challenge'].includes(link.method), 'Missing X account verification.');
    const ids = list(post.editIds, 6);
    check(ids.every(numeric) && ids.at(-1) === parsed.id && parsed.id === post.postId &&
      new Set(ids).size === ids.length, 'Require the resolved X edit chain.');
    return ids.map(value => 'x:' + value);
  },
  farcaster(post, parsed, link) {
    check(['siwf', 'challenge'].includes(link.method), 'Missing Farcaster identity verification.');
    check(typeof post.postId === 'string' && /^0x[a-f0-9]{40}$/.test(post.postId) &&
      post.postId.startsWith(parsed.id) && !Object.hasOwn(post, 'editIds'),
    'Require the complete matching cast hash.');
    const aliases = ['farcaster:' + post.postId];
    // Keep the full hash first for the stable rank tie key. A shortened URL
    // must not resolve to two different casts even after a handle change.
    if (parsed.id !== post.postId) {
      aliases.push('farcaster-url:' + parsed.canonicalUrl, 'farcaster-prefix:' + post.authorId + '/' + parsed.id);
    }
    return aliases;
  },
};

export function imageHashes(input) {
  const images = list(input, 4, 0);
  check([...images].every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)) &&
    new Set(images).size === images.length, 'Expected unique captured image hashes.');
  return images;
}

export function capturePost(post, link, wallet, at) {
  fields(post, ['url', 'postId', 'authorId', 'text', 'images', 'complete', 'observedAt'], ['editIds']);
  fields(link, ['wallet', 'platform', 'authorId', 'method', 'verified', 'at', 'evidence']);
  const parsed = supportedPost(post.url);
  check(link.verified === true && link.wallet === walletKey(wallet) && link.platform === parsed.source &&
    link.at === at && numeric(link.authorId) && link.authorId === post.authorId,
  'A verified wallet and matching author are required.');
  id(link.evidence);
  check(post.complete === true && post.observedAt === at, 'Incomplete post capture.');
  const aliases = adapters[parsed.source](post, parsed, link);
  check(typeof post.text === 'string' && post.text.length <= 20_000 && post.text.isWellFormed(),
    'Invalid post text.');
  const images = imageHashes(post.images);
  const normalized = post.text.normalize('NFKC').replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase();
  check(normalized || images.length, 'Empty post.');
  const fingerprint = digest(['studio.content.v1', normalized, [...images].sort()]);
  const contentHash = digest(['studio.capture.v1', parsed.source, post.postId, post.authorId, post.text, images]);
  return { aliases, fingerprint, contentHash, platform: parsed.source, text: post.text, images };
}

export function highestLevel(cards, wallet, at, slot) {
  fields(cards, ['wallet', 'at', 'slot', 'latestIndex', 'complete', 'items']);
  check(cards.complete === true && cards.wallet === wallet && cards.at === at && cards.slot === slot,
    'Incomplete Card ownership cut.');
  integer(cards.latestIndex);
  let highest = 1;
  for (const item of list(cards.items, 10_000, 0)) {
    fields(item, ['level', 'mintedAt', 'launchIndex'], ['launchedAt']);
    integer(item.level, 1, 10);
    highest = Math.max(highest, cardWeight(item, cards.latestIndex, at));
  }
  return highest;
}

// Normalized Jupiter V3 price evidence. An omitted mint is a quality hold,
// never proof of a network outage. Only the latter permits corroborated cache.
export function stakeEligible(proof, wallet, meme, at) {
  fields(proof, ['wallet', 'meme', 'at', 'slot', 'finalized', 'units', 'price']);
  check(proof.wallet === walletKey(wallet) && proof.meme === id(meme) && proof.at === requireTime(at) &&
    proof.finalized === true, 'Incomplete finalized stake cut.');
  integer(proof.slot, 1);
  check(requireAmount(proof.units) <= SUPPLY, 'Stake exceeds supply.');
  const p = proof.price;
  fields(p, ['meme', 'source', 'blockId', 'status', 'quality', 'observedAt', 'usd', 'crossCheck']);
  fields(p.crossCheck, ['at', 'source', 'passed']);
  check(p.meme === meme && p.source === 'jupiter-v3' && p.quality === 'accepted' &&
    p.crossCheck.at === at && p.crossCheck.source === 'official-pool-twap' && p.crossCheck.passed === true,
  'Price quality or corroboration unavailable. Defer.');
  integer(p.blockId, 1, proof.slot);
  const age = at - requireTime(p.observedAt);
  check(age >= 0 && ((p.status === 'current' && age <= 60) ||
    (p.status === 'transient-outage' && age <= DAY)), 'Price unavailable or stale. Defer.');
  check(typeof p.usd === 'string' && /^(0|[1-9][0-9]{0,17})(?:\.[0-9]{1,18})?$/.test(p.usd),
    'Require exact decimal USD evidence.');
  const [whole, fraction = ''] = p.usd.split('.');
  const numerator = requireAmount(BigInt(whole + fraction), true);
  const denominator = 10n ** BigInt(fraction.length);
  return proof.units * numerator >= 10n * TOKEN * denominator;
}
