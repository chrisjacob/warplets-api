import {compare, min, requireAmount, requireTime, RESERVES, SOL, sum, SUPPLY} from './economics.mjs';

const MIN_WALLETS = 40;
const DIVISOR = 40n; // one percent of original supply = 1/40 of the sale
export const TOKEN_CAP = SUPPLY / 100n;

// Boundary accepts a previously validated SOL reference. No live feed or oracle confidence implied.
export function openingTerms(usdMicrosPerSol, observedAt, reference={}) {
  requireTime(observedAt);
  requireAmount(usdMicrosPerSol, true);
  // The original fixtures provide exact microdollars. When a Pyth mantissa is
  // available preserve it through settlement. Round only the lamport limits.
  const {mantissa,exponent,rounded}=reference;
  const exact=mantissa!==undefined || exponent!==undefined;
  let rate=usdMicrosPerSol, scale=1_000_000n;
  if (exact) {
    requireAmount(mantissa,true);
    if (!Number.isInteger(exponent) || exponent < -18 || exponent > 18 || mantissa>=1n<<63n)
      throw RangeError('Invalid source precision');
    rate=mantissa*10n**BigInt(Math.max(0,exponent));
    scale=10n**BigInt(Math.max(0,-exponent));
    if ((rate*1_000_000n+scale/2n)/scale!==usdMicrosPerSol)
      throw RangeError('Source price conflicts with displayed reference');
  } else if (rounded) throw RangeError('Missing original price precision');
  const usd = dollars => dollars * scale * SOL;
  const lower = dollars => (usd(dollars) + rate - 1n) / rate;
  const upper = dollars => usd(dollars) / rate;
  const terms = {usdMicrosPerSol, observedAt,...(exact?{mantissa,exponent}:{}),
    minCommit: lower(10n), maxCommit: upper(10_000n),
    minRaise: lower(4_000n), maxRaise: upper(40_000n)};
  if (terms.maxCommit < terms.minCommit || terms.maxRaise < terms.minRaise || terms.maxRaise >= 2n**64n) throw RangeError('Unrepresentable price');
  return Object.freeze(terms);
}

// Write R = 40q + r, 0 <= r < 40. Every wallet may accept at most q whole
// lamports. sum(min(c_i,q)) - 40q is concave from zero, hence feasible q form
// a prefix. Searching R directly would be wrong when a remainder is infeasible.
export function maximumRaise(commitments, ceiling) {
  requireAmount(ceiling);
  for (const c of commitments) requireAmount(c);
  if (commitments.length < MIN_WALLETS) return 0n;
  const covered = q => commitments.reduce((s,c) => s + min(q,c), 0n);
  let low = 0n, high = ceiling / DIVISOR;
  while (low < high) {
    const q = (low + high + 1n) / 2n;
    if (covered(q) >= DIVISOR*q) low = q;
    else high = q-1n;
  }
  return min(ceiling, min(covered(low), DIVISOR*low + DIVISOR-1n));
}

// Largest remainders with stable ASCII wallet tie-breaks. Each uncapped quota
// is either its floor or ceiling. A saturated quota has zero remainder.
function apportion(rows, total, weight, cap) {
  const denom = sum(rows.map(weight));
  const parts = rows.map(row => {
    const product = weight(row) * total;
    return {row, units:product / denom, rem:product % denom};
  });
  parts.sort((a,b) => compare(b.rem,a.rem) || compare(a.row.wallet,b.row.wallet));
  let left = total - sum(parts.map(p => p.units));
  const result = new Map();
  for (const {row,units,rem} of parts) {
    const amount = units + (left > 0n && rem ? 1n : 0n);
    left -= amount - units;
    if (amount > cap) throw Error('Apportionment exceeds cap');
    result.set(row.wallet, amount);
  }
  if (left !== 0n) throw Error('Could not conserve units');
  return result;
}

function proportional(rows, total) {
  const cap = total / DIVISOR;
  const ordered = [...rows].sort((a,b) => compare(b.committed,a.committed) || compare(a.wallet,b.wallet));
  let left = total, weight = sum(rows.map(r => r.committed)), i = 0;
  const accepted = new Map();
  while (i < ordered.length && left * ordered[i].committed > cap * weight) {
    accepted.set(ordered[i].wallet, cap);
    left -= cap;
    weight -= ordered[i++].committed;
  }
  for (const [wallet, amount] of apportion(ordered.slice(i), left, r => r.committed, cap)) {
    accepted.set(wallet, amount);
  }
  return accepted;
}

// One finalized aggregate per wallet. Missing eligibility blocks settlement.
// An explicit ineligible entry is fully refundable in this model.
export function settle(entries, reference) {
  const terms = openingTerms(reference.usdMicrosPerSol, reference.observedAt, reference);
  const seen = new Set();
  const rows = entries.map(({wallet, committed, eligible}) => {
    if (typeof wallet !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(wallet) || seen.has(wallet))
      throw Error('Invalid or duplicate wallet');
    seen.add(wallet);
    if (typeof eligible !== 'boolean') throw Error('Missing eligibility');
    requireAmount(committed);
    if (committed > terms.maxCommit || (committed && committed < terms.minCommit)) throw RangeError('Commitment outside terms');
    return {wallet, committed, eligible};
  }).sort((a,b) => compare(a.wallet,b.wallet));
  const valid = rows.filter(row => row.eligible && row.committed > 0n);
  const feasible = maximumRaise(valid.map(row => row.committed), terms.maxRaise);
  const success = valid.length >= MIN_WALLETS && feasible >= terms.minRaise;
  const accepted = success ? feasible : 0n;
  const quote = success ? proportional(valid,accepted) : new Map();
  const tokens = success ? apportion(valid, RESERVES.presale, r => quote.get(r.wallet), TOKEN_CAP) : new Map();
  const allocations = rows.map(({wallet,committed}) => {
    const amount = quote.get(wallet) ?? 0n;
    if (amount > committed || amount*DIVISOR > accepted) throw Error('Quote invariant');
    return {wallet, committed, accepted:amount, refund:committed-amount, tokens:tokens.get(wallet) ?? 0n};
  });
  const funded = sum(rows.map(r => r.committed));
  if (sum(allocations.map(r => r.accepted)) !== accepted ||
      sum(allocations.map(r => r.tokens)) !== (success ? RESERVES.presale : 0n)) throw Error('Conservation invariant');
  return {success, funded, qualifying:valid.length, feasible, accepted, refund:funded-accepted,
    lpQuote:accepted, lpTokens:success ? RESERVES.liquidity : 0n, allocations,
    markedPool:accepted*2n, fdvNumerator:accepted*5n, fdvDenominator:2n, executable:false};
}
