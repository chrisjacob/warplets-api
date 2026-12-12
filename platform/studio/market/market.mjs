// Pure display adapter. No requests, credentials, transaction data or user input.
// The local operator supplies the trusted issue register separately from index data.
import { decode58 } from '../../server/base58.mjs';
import { checkLevel } from '../../domain/collections/policy.mjs';
import { SOL, requireTime } from '../economics.mjs';

const venues = new Map([
  ['opensea', ['OpenSea', 'https://opensea.io/collection/']],
  ['tensor', ['Tensor', 'https://tensor.trade/trade/']],
  ['magiceden', ['Magic Eden', 'https://magiceden.io/marketplace/']],
]);
const lifetime = 600; // seconds, a display assumption inherited from SearchApp
const valid = ok => { if (!ok) throw new TypeError('Invalid market observation'); };
const id = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(value);

function address(value) {
  valid(typeof value === 'string' && decode58(value, 32).some(byte => byte !== 0));
  return value;
}

function current(row, at) {
  try {
    return requireTime(row.reviewedAt) > 0 && row.reviewedAt <= at && at < requireTime(row.expiresAt);
  } catch {
    return false;
  }
}

// Never construct a link from a provider's URL, metadata, symbol or slug.
// A private review must pin the complete destination as well as the collection.
function approved(review, at) {
  const links = new Map();
  if (review.mode === 'fixture' || !Array.isArray(review.links) || review.links.length > venues.size) return links;
  const seen = new Set();
  for (const row of review.links) {
    const venue = venues.get(row?.venue);
    if (!venue) continue;
    if (seen.has(row.venue)) {
      links.delete(row.venue);
      continue;
    }
    seen.add(row.venue);
    const [label, prefix] = venue;
    if (row.collection !== review.collection || !id(row.evidence) || !id(row.slug) ||
      !current(row, at) || row.href !== prefix + row.slug) continue;
    links.set(row.venue, { label, href: row.href });
  }
  return links;
}

function inventory(review, observation) {
  valid(Array.isArray(review.issued) && review.issued.length <= 1000 &&
    Array.isArray(observation.assets) && review.issued.length === observation.assets.length);
  const levels = new Map();
  for (const item of review.issued) {
    valid(item.asset !== review.collection && !levels.has(item.asset));
    levels.set(address(item.asset), checkLevel(item.level));
  }
  const assets = new Map();
  for (const row of observation.assets) {
    valid(levels.has(row.id) && !assets.has(row.id) &&
      (row.interface === 'MplCoreAsset' || row.interface === 'MplCore') &&
      row.burnt === false && row.compression?.compressed === false &&
      row.ownership?.ownership_model === 'single' && typeof row.ownership.frozen === 'boolean' &&
      Array.isArray(row.grouping) && row.grouping.length <= 16);
    const groups = row.grouping.filter(group => group.group_key === 'collection');
    valid(groups.length === 1 && groups[0].group_value === review.collection);
    assets.set(row.id, { owner: address(row.ownership.owner), level: levels.get(row.id), frozen: row.ownership.frozen });
  }
  return assets;
}

function sol(amount) {
  if (amount == null) return null;
  const remainder = String(amount % SOL).padStart(9, '0').replace(/0+$/, '');
  return String(amount / SOL) + (remainder ? '.' + remainder : '');
}

// The order format is a local projection, independent of any venue wire schema.
// Treat malformed or partial coverage as unknown. Multiple listings count once.
function prices(observation, assets, sources, at, selected) {
  try {
    const { listings, observedAt, slot } = observation;
    valid(sources.size && listings?.complete === true && listings.slot === slot &&
      listings.observedAt === observedAt && Array.isArray(listings.orders) &&
      listings.orders.length <= 3000 && Array.isArray(listings.venues) &&
      listings.venues.length === sources.size && new Set(listings.venues).size === sources.size &&
      listings.venues.every(name => sources.has(name)));
    const best = new Map(), seen = new Set();
    let floor = null;
    for (const row of listings.orders) {
      valid(sources.has(row.venue) && id(row.orderId) && row.currency === 'SOL' && assets.has(row.asset) &&
        typeof row.public === 'boolean' && typeof row.active === 'boolean' &&
        typeof row.lamports === 'string' && /^[1-9][0-9]{0,19}$/.test(row.lamports));
      const key = row.venue + '/' + row.orderId;
      const amount = BigInt(row.lamports);
      valid(!seen.has(key) && amount < 2n ** 64n);
      seen.add(key);
      const { owner, frozen } = assets.get(row.asset);
      if (!row.public || !row.active || address(row.seller) !== owner || frozen || requireTime(row.expiresAt) <= at) continue;
      if (!best.has(row.asset) || amount < best.get(row.asset)) best.set(row.asset, amount);
      if (floor === null || amount < floor) floor = amount;
    }
    return { listed: best.size, floorSol: sol(floor), askSol: sol(best.get(selected)) };
  } catch {
    return null;
  }
}

export function marketView(input) {
  try {
    const { review, observation, asset = null, now } = input;
    const at = requireTime(now);
    const observedAt = requireTime(observation.observedAt);
    valid(observedAt > 0 && observedAt <= at && observation.complete === true &&
      review.chain === 'solana' && observation.chain === review.chain &&
      (review.mode === 'fixture' || review.mode === 'reviewed') && id(review.evidence) &&
      address(review.collection) === observation.collection &&
      Number.isSafeInteger(review.slot) && review.slot > 0 && review.slot === observation.slot);
    const assets = inventory(review, observation);
    valid(asset === null || assets.has(asset));
    const selected = assets.get(asset);
    const fresh = at - observedAt < lifetime;
    const links = fresh ? approved(review, at) : new Map();
    const sources = review.mode === 'fixture' ? new Set(['fixture']) : new Set(links.keys());
    const quote = fresh ? prices(observation, assets, sources, at, asset) : null;
    return {
      status: fresh ? 'fresh' : 'stale', observedAt, minted: assets.size, listed: quote?.listed ?? null,
      floorSol: quote?.floorSol ?? null, links: [...links.values()],
      asset: selected ? { level: selected.level, ownerLabel: selected.owner.slice(0, 5) + '…' + selected.owner.slice(-5),
        askSol: quote?.askSol ?? null } : null,
      executable: false,
    };
  } catch {
    return { status: 'unavailable', observedAt: null, minted: null, listed: null, floorSol: null,
      links: [], asset: null, executable: false };
  }
}
