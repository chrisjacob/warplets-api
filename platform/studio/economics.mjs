// Pure local reference model. Lamports and SPL base units are never JS floats.
export const SOL = 1_000_000_000n;
export const DAY = 86_400;
export const TOKEN = 1_000_000_000n; // preview precision only, verify final mint
export const SUPPLY = 1_000_000_000n * TOKEN;
export const RESERVES = Object.freeze({
  presale: SUPPLY * 40n / 100n, liquidity: SUPPLY * 40n / 100n,
  cards: SUPPLY / 10n, stake: SUPPLY / 20n, earn: SUPPLY / 20n,
});
export const min = (a, b) => a < b ? a : b;
export const sum = amounts => amounts.reduce((a,b) => a+b, 0n);
export const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;

export function requireAmount(value, positive = false) {
  if (typeof value !== 'bigint' || value < (positive ? 1n : 0n)) throw RangeError('Invalid integer amount');
  return value;
}

export function requireTime(seconds) {
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 253370764799) throw RangeError('Invalid UTC second');
  return seconds;
}

// Preserve UTC time of day. Clamp, e.g. April 30 + ten months to Feb 28/29.
export function emissionEnd(launch) {
  const d = new Date(requireTime(launch) * 1000);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 11, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return requireTime(d.getTime()/1000);
}

export function linear(total, start, end, at) {
  requireAmount(total);
  requireTime(start);
  requireTime(end);
  requireTime(at);
  if (end <= start) throw RangeError('Invalid interval');
  if (at <= start) return 0n;
  if (at >= end) return total;
  return total * BigInt(at - start) / BigInt(end - start);
}

export function vested(allocation, actualLaunch, at) {
  return linear(allocation, actualLaunch, requireTime(actualLaunch) + 30*DAY, at);
}

export function emitted(category, launch, at) {
  if (!['cards', 'stake', 'earn'].includes(category)) throw RangeError('Unknown reserve');
  return linear(RESERVES[category], launch, emissionEnd(launch), at);
}

// Rounding once cumulatively avoids minting extra dust when reports split a week.
export function budget(category, launch, start, end) {
  if (end < start) throw RangeError('Reversed budget');
  return emitted(category, launch, end) - emitted(category, launch, start);
}
