import { budget, compare, DAY, requireTime, sum, SUPPLY } from '../economics.mjs';
import { digest, fields, integer, requireInput as check } from '../access/validation.mjs';
import { stakeEligible } from './eligibility.mjs';

export const WEEK = 7 * DAY;
export function mondayUtc(at) {
  return Math.floor((requireTime(at) - 4 * DAY) / WEEK) * WEEK + 4 * DAY;
}

export function schedule(start, delays = {}) {
  fields(delays, [], ['provisional', 'qa', 'settlement']);
  const { provisional = 2 * DAY, qa = 3 * DAY, settlement = 4 * DAY } = delays;
  check(requireTime(start) % DAY === 0, 'Weeks start at midnight UTC.');
  integer(provisional, 2 * DAY);
  integer(qa, provisional + 1);
  integer(settlement, qa + 1);
  const close = start + WEEK;
  return Object.freeze({ start, close, reviewAt: close + provisional,
    qaAt: close + qa, settleAt: requireTime(close + settlement) });
}

export const position = (wallet, meme) => wallet + '/' + meme;

// At settlement one stake observation covers all qualifying entries by the
// same wallet for the same meme. Missing evidence holds the entire settlement.
export function calculateAwards(week, memes, proofs, at) {
  const { scores } = week.review;
  const { start, close, threshold, influenceBps } = week.policy;
  const candidates = scores.filter(s => s.valid && s.raw >= threshold).map(score => {
    const { wallet, meme, level, tie } = week.entries.get(score.id);
    const { raw, id } = score;
    return { id, wallet, meme, raw, level, points: raw * level, tie,
      rankScaled: raw * (10_000 + influenceBps * (level - 1)) };
  });
  const needed = new Set(candidates.map(row => position(row.wallet, row.meme)));
  check(Array.isArray(proofs) && proofs.length === needed.size, 'Missing or extra settlement proofs.');
  const eligible = new Set(), prices = new Map(), totals = new Map();
  let slot;
  for (const proof of proofs) {
    const { wallet, meme } = proof;
    const key = position(wallet, meme);
    check(needed.delete(key), 'Unexpected or duplicate stake proof.');
    if (stakeEligible(proof, wallet, meme, at)) eligible.add(key);
    check(proof.slot > week.latestSubmissionSlot, 'Settlement slot must be later than every submission.');
    // Count the observed stake once per wallet/meme, including below-threshold
    // observations. Independent token supplies must never be pooled.
    const total = (totals.get(meme) ?? 0n) + proof.units;
    check(total <= SUPPLY, 'Aggregate stake exceeds token supply.');
    totals.set(meme, total);
    slot ??= proof.slot;
    const price = digest(proof.price);
    check(proof.slot === slot && (!prices.has(meme) || prices.get(meme) === price),
      'Inconsistent settlement snapshot.');
    prices.set(meme, price);
  }
  const winners = candidates.filter(row => eligible.has(position(row.wallet, row.meme)))
    .sort((a, b) => b.rankScaled - a.rankScaled || compare(a.tie, b.tie) || compare(a.id, b.id))
    .slice(0, 100).map(({ tie, ...row }) => row);
  const points = winners.reduce((s, w) => s + w.points, 0);
  const denominator = BigInt(Math.max(points, 10_000));
  const budgets = [];
  for (const [meme, launch] of [...memes].sort(([a], [b]) => compare(a, b))) {
    const accrued = budget('earn', launch, start, close);
    if (!accrued) continue;
    const awards = winners.map(row => ({
      id: row.id, wallet: row.wallet, units: accrued * BigInt(row.points) / denominator,
    }));
    const paid = sum(awards.map(row => row.units));
    check(paid <= accrued, 'Earn reserve exceeded.');
    budgets.push({ meme, accrued, paid, toBurn: accrued - paid, awards });
  }
  return { slot: slot ?? null, points, denominator, winners, budgets };
}
