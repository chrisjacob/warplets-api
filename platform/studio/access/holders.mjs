import { digest, fields, id, integer, list, requireInput, walletKey } from './validation.mjs';

const day = 86_400_000;
const windowMs = 10 * day;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function units(value) {
  requireInput(typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value),
    'Expected a canonical decimal token amount.');
  return BigInt(value);
}

function score(history, snapshotMs) {
  fields(history, ['wallet', 'meme', 'decimals', 'registeredAtMs', 'throughMs', 'complete', 'events']);
  const wallet = walletKey(history.wallet);
  const meme = id(history.meme);
  integer(history.registeredAtMs, 0, snapshotMs);
  requireInput(history.complete === true && history.throughMs === snapshotMs,
    'Holder history incomplete or stale.');
  const token = 10n ** BigInt(integer(history.decimals, 0, 10));
  const supply = 1_000_000_000n * token;
  const threshold = 10_000n * token;
  const boundary = snapshotMs - windowMs;
  let since = null;
  let previous = 0;
  let minimum = supply;
  // Each event is the post-transaction balance. A pre-window peak or dip is
  // immaterial to the booster, but still counts for the continuous clock.
  for (const event of list(history.events, 100_000)) {
    fields(event, ['atMs', 'walletUnits', 'stakedUnits'], ['unvestedUnits']);
    const priorEvent = previous;
    previous = integer(event.atMs, previous, snapshotMs);
    const balance = units(event.walletUnits) + units(event.stakedUnits);
    const unvested = Object.hasOwn(event, 'unvestedUnits') ? units(event.unvestedUnits) : 0n;
    requireInput(balance + unvested <= supply, 'Balance exceeds original supply.');
    if (balance < threshold) since = null;
    else since ??= event.atMs;
    if (event.atMs < boundary || (event.atMs === boundary && priorEvent < boundary) ||
      balance < minimum) minimum = balance;
  }
  if (since === null || since > boundary) return null;
  const days = Math.min(Math.floor((snapshotMs - since) / day), 1_000);
  const boosterQuarters = minimum >= threshold * 1_000n ? 7 :
    minimum >= threshold * 100n ? 6 : minimum >= threshold * 10n ? 5 : 4;
  return { wallet, meme, days, boosterQuarters, scoreQuarters: days * boosterQuarters,
    qualifiedAtMs: since + windowMs, tie: digest(['10x.holder.v1', wallet]) };
}

function order(a, b) {
  return b.scoreQuarters - a.scoreQuarters || a.qualifiedAtMs - b.qualifiedAtMs ||
    compare(a.tie, b.tie) || compare(a.wallet, b.wallet) || compare(a.meme, b.meme);
}

// Inputs are trusted local transcripts. The complete flag is an assertion by
// the importer. It cannot prove that an indexer caught every finalized event.
export function rankHolders(histories, snapshotMs) {
  integer(snapshotMs);
  const denominations = new Map();
  const registrations = new Map();
  const seen = new Set();
  const best = new Map();
  for (const history of list(histories, 100_000)) {
    const candidate = score(history, snapshotMs);
    const { wallet, meme, decimals } = history;
    const key = wallet + '/' + meme;
    requireInput(!seen.has(key), 'Duplicate wallet and meme history.');
    requireInput(!denominations.has(meme) || denominations.get(meme) === decimals,
      'Inconsistent token decimals.');
    requireInput(!registrations.has(wallet) || registrations.get(wallet) === history.registeredAtMs,
      'Inconsistent wallet registration.');
    seen.add(key);
    denominations.set(meme, decimals);
    registrations.set(wallet, history.registeredAtMs);
    if (candidate && (!best.has(wallet) || order(candidate, best.get(wallet)) < 0)) {
      best.set(wallet, candidate);
    }
  }
  return [...best.values()].sort(order).map(({ tie, ...row }, index) => ({ rank: index + 1, ...row }));
}
