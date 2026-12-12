import { decode58 } from '../../server/base58.mjs';
import { DAY, requireTime } from '../economics.mjs';
import { fields, integer, list, requireInput as check } from '../access/validation.mjs';

function magnitude(value, bits) {
  if (typeof value === 'number') integer(value);
  else check(typeof value === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(value), 'Invalid fixed-point input.');
  const result = BigInt(value);
  check(result < (1n << BigInt(bits)), 'Fixed-point input out of range.');
  return result;
}

// A parsed Pyth Pro spot payload is not a verified signed update. The caller
// must independently bind the SOL/USD feed ID, approved limits and signature.
export function decodePythSolUsd(update, policy) {
  fields(policy, ['feedId', 'at', 'maxAgeSeconds', 'maxConfidenceBps', 'minPublishers']);
  const { feedId, at, maxAgeSeconds, maxConfidenceBps, minPublishers } = policy;
  integer(feedId, 1, 0xffff_ffff);
  integer(maxAgeSeconds, 0, DAY);
  integer(maxConfidenceBps, 0, 10_000);
  integer(minPublishers, 1, 65_535);
  check(update?.type === 'streamUpdated' && update.parsed, 'Expected Pyth Pro update.');
  const matches = list(update.parsed.priceFeeds, 256).filter(p => p?.priceFeedId === feedId);
  check(matches.length === 1, 'Missing or ambiguous pinned feed.');
  const row = matches[0];
  check(row.marketSession === 'regular' && row.updateMarketSession === 'regular', 'Invalid market session.');
  integer(row.publisherCount, minPublishers, 65_535);
  const sent = magnitude(update.parsed.timestampUs, 64);
  const observed = magnitude(row.feedUpdateTimestamp, 64);
  const now = BigInt(requireTime(at)) * 1_000_000n;
  check(observed <= sent && sent <= now && now - observed <= BigInt(maxAgeSeconds) * 1_000_000n,
    'Future or stale Pyth observation.');
  const mantissa = magnitude(row.price, 63);
  const confidence = magnitude(row.confidence, 63);
  check(mantissa > 0n && confidence < mantissa && confidence * 10_000n <= mantissa * BigInt(maxConfidenceBps),
    'Price or confidence outside limits.');
  const exponent = integer(row.exponent, -18, 18);
  const numerator = mantissa * 10n ** BigInt(Math.max(0, exponent + 6));
  const divisor = 10n ** BigInt(Math.max(0, -exponent - 6));
  const usdMicrosPerSol = (numerator + divisor / 2n) / divisor;
  check(usdMicrosPerSol > 0n, 'Unrepresentable SOL reference.');
  return Object.freeze({ source: 'pyth-pro', feedId, observedAt: Number(observed / 1_000_000n),
    observedUs: observed, usdMicrosPerSol, mantissa, confidence, exponent,
    publisherCount: row.publisherCount, rounded: numerator % divisor !== 0n,
    signatureVerified: false, executable: false });
}

function exactUsd(lexeme) {
  const match = /^(\d{1,18})(?:\.(\d{1,36}))?(?:[eE]([+-]?\d{1,2}))?$/.exec(lexeme);
  check(match, 'Invalid token price.');
  const digits = match[1] + (match[2] ?? '');
  const point = match[1].length + Number(match[3] ?? 0);
  const whole = point <= 0 ? '0' : digits.padEnd(point, '0').slice(0, point);
  const fraction = ('0'.repeat(Math.max(-point, 0)) + digits.slice(Math.max(point, 0))).replace(/0+$/, '');
  check(fraction.length <= 18 && whole.length <= 18 && BigInt(whole + fraction) > 0n,
    'Unrepresentable token price.');
  return String(BigInt(whole)) + (fraction ? '.' + fraction : '');
}

// JSON.parse keeps only the last occurrence. Inspect the original keys
// after JSON syntax validation so even escaped duplicates remain visible.
function uniqueKeys(raw) {
  const levels=[];
  for (const [token,name] of raw.matchAll(/("(?:[^"\\]|\\.)*")\s*:?|[{}]/g)) {
    if (token==='{') levels.push(new Set());
    else if (token==='}') levels.pop();
    else if (token.endsWith(':')) {
      const key=JSON.parse(name), keys=levels.at(-1);
      check(!keys.has(key),'Ambiguous price response');
      keys.add(key);
    }
  }
}

// Extract the exact JSON decimal rather than re-serializing a binary float.
// A candidate still needs matching finalized stake, freshness, liquidity,
// integrity and corroboration checks in the trusted price adapter.
export function decodeJupiterPrice(raw, mint) {
  decode58(mint, 32);
  check(typeof raw === 'string' && Buffer.byteLength(raw) <= 1_048_576, 'Price response too large.');
  const data = JSON.parse(raw, (key, value, context) => {
    if (key === 'decimals' || key === 'blockId') {
      check(typeof value === 'number' && /^(0|[1-9][0-9]{0,15})$/.test(context?.source) &&
        Number.isSafeInteger(value), 'Expected exact integer price metadata.');
    }
    if (key !== 'usdPrice') return value;
    check(typeof value === 'number' && context?.source, 'Expected numeric price with its original precision.');
    return exactUsd(context.source);
  });
  uniqueKeys(raw);
  check(data && !Array.isArray(data) && Object.hasOwn(data, mint), 'Missing mint. Hold without cache fallback.');
  const row = data[mint];
  check(row?.decimals === 9 && typeof row.usdPrice === 'string', 'Missing price or mint precision mismatch.');
  return Object.freeze({ source: 'jupiter-v3', blockId: integer(row.blockId, 1), usd: row.usdPrice });
}
