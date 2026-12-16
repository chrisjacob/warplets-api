// Offline Earn arithmetic. Times are UTC milliseconds, amounts are decimal strings
// in each mint's own base units. No wallet, post content or price enters quality.
import cfg from '../community-v2.json' with { type: 'json' };

export const DAY = 86_400_000;
export const WEEK = 7 * DAY;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const ordered = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function time(ms) {
  check(Number.isSafeInteger(ms) && ms >= 0 && ms <= 253402300799999, 'Invalid UTC timestamp');
  return ms;
}

function id(key) {
  check(typeof key === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(key), 'Invalid stable ID');
  return key;
}

function units(value) {
  check(typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value)
    && BigInt(value) <= 18446744073709551615n, 'Invalid token units');
  return BigInt(value);
}

export const dayStart = at => Math.floor(time(at) / DAY) * DAY;
export const weekStart = at => Math.floor((time(at) - 4 * DAY) / WEEK) * WEEK + 4 * DAY;

// The activation and expiry interval must be supplied explicitly. Taking the
// difference of cumulative floors preserves every unit over partial weeks.
export function releaseBudget(week, { reserve, from, to }) {
  check(weekStart(week) === week && time(from) < time(to), 'Invalid emission interval');
  const total = units(reserve);
  const accrued = at => total * BigInt(Math.max(0, Math.min(at, to) - from)) / BigInt(to - from);
  return (accrued(week + WEEK) - accrued(week)).toString();
}

function seal(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(seal);
    Object.freeze(value);
  }
  return value;
}

// Trial parameters needing calibration have names so a changed curve cannot
// silently replace the one used for a previous settlement.
const defaults = seal({
  ...cfg.earn,
  weights: [...cfg.earn.weights],
  version: 'community.earn.1',
  model: 'offline-rubric.1',
  likesCurve: 'floor-sqrt-4n.1',
  rateSampleFloor: 20,
  tie: 'quality-originality-time-id.1',
  rounding: 'floor-units-burn-residual.1'
});

function policy(input = defaults) {
  if (input === defaults) return input;
  const rules = { ...defaults, ...input };
  for (const key of Object.keys(rules)) {
    if (key !== 'rankingInfluence' && key !== 'weights' && key !== 'model') {
      check(rules[key] === defaults[key], 'Unsupported rule ' + key);
    }
  }
  id(rules.model);
  check(JSON.stringify(rules.weights) === JSON.stringify(defaults.weights), 'Unexpected rubric');
  check(Number.isFinite(rules.rankingInfluence) && rules.rankingInfluence >= 0
    && rules.rankingInfluence <= 1 && Math.round(rules.rankingInfluence * 10000) / 10000 === rules.rankingInfluence,
    'Ranking influence requires whole basis points');
  return seal({ ...rules, weights: [...rules.weights] });
}

export function freezeCohort(week, rules, frozenAt = week - 1) {
  check(weekStart(week) === week && time(frozenAt) < week, 'Freeze before Monday UTC');
  return seal({ week, frozenAt, rules: policy(rules) });
}

// An ID string is an already screened, in-window membership for this revision.
// Alternatively, pass ordered observations (including reversible Like events).
function engagement(post, now, closesAt, rules) {
  const excluded = new Set([post.creatorId, ...(post.excluded ?? [])]);
  function members(kind, limit = Infinity) {
    const result = new Set();
    const events = post[kind] ?? [];
    check(Array.isArray(events), 'Invalid engagement list');
    for (const item of events) {
      if (result.size === limit) break;
      const creator = typeof item === 'string' ? item : item.creatorId;
      if (!creator || excluded.has(creator)) continue;
      if (typeof item !== 'string') {
        if (item.signedIn === false || item.eligible === false || item.manipulated
          || (kind === 'responses' && item.meaningful !== true)
          || (item.revision != null && item.revision !== (post.revision ?? 1))) continue;
        if (time(item.at) < post.submittedAt || item.at > now || item.at >= closesAt) continue;
        if (item.removedAt != null && time(item.removedAt) <= now && item.removedAt < closesAt) continue;
      }
      result.add(id(creator));
    }
    return result;
  }
  const audience = members('views', rules.viewers);
  const likes = members('likes');
  const responses = members('responses', rules.weights[5]);
  let sampleLikes = 0;
  for (const viewer of audience) if (likes.has(viewer)) sampleLikes++;
  return { viewers: audience.size, sampleLikes, eligibleLikes: likes.size, responses: responses.size };
}

export function scorePost(post, now, rules) {
  time(now);
  return score(post, now, policy(rules), engagement);
}

function score(post, now, settings, count) {
  const { quality, rankingInfluence, weights, rateSampleFloor, hours } = settings;
  const closesAt = time(post.submittedAt) + hours * 3_600_000;
  const mature = now >= closesAt;
  const level = post.level ?? 1;
  check(Number.isInteger(level) && level >= 1 && level <= 10, 'Invalid frozen Card level');
  const { relevance, originality, value } = post.ai ?? { relevance: 0, originality: 0, value: 0 };
  check([relevance, originality, value].every((n, i) =>
    Number.isInteger(n) && n >= 0 && n <= weights[i]), 'Invalid content points');
  const ai = relevance + originality + value;
  const counts = count(post, now, closesAt, settings);
  const likes = Math.min(weights[3], Math.floor(Math.sqrt(4 * counts.eligibleLikes)));
  const rate = Math.floor(weights[4] * counts.sampleLikes / Math.max(rateSampleFloor, counts.viewers));
  const raw = ai + likes + rate + counts.responses;
  const reason = post.invalid || post.deleted ? 'Removed'
    : post.submittedAt > now ? 'Not published'
    : !post.ai ? 'Awaiting assessment'
    : ai < quality ? 'Below the quality floor' : '';
  const eligible = !reason;
  const bps = Math.round(rankingInfluence * 10000);
  return {
    ...counts, relevance, originality, value, ai, likes, rate, raw, level,
    rankScore: eligible ? raw * (10000 + bps * (level - 1)) / 10000 : 0,
    points: eligible ? raw * level : 0, eligible, reason, mature, provisional: !mature, closesAt
  };
}

function compareRank(a, b) {
  return b.rankScore - a.rankScore || b.ai - a.ai || b.originality - a.originality
    || a.submittedAt - b.submittedAt || ordered(a.id, b.id);
}

function evaluate(posts, now, { week, day, rules }, final, count = engagement) {
  const settings = policy(rules);
  const daily = day !== undefined;
  const start = day ?? week ?? weekStart(now);
  check((daily ? dayStart : weekStart)(start) === start && !(daily && week !== undefined),
    'Choose one UTC day or week');
  const end = start + (daily ? DAY : WEEK);
  const seen = new Set();
  const best = new Map();
  const audit = [];
  for (const post of posts) {
    if (time(post.submittedAt) < start || post.submittedAt >= end || post.submittedAt > now) continue;
    const key = id(post.id);
    const creatorId = id(post.creatorId);
    check(!seen.has(key), 'Supply exactly one current revision per post');
    seen.add(key);
    const revision = post.revision ?? 1;
    check(Number.isSafeInteger(revision) && revision >= 1, 'Invalid revision');
    const result = score(post, now, settings, count);
    const row = { id: key, creatorId, revision, submittedAt: post.submittedAt, ...result };
    if (final) {
      check(result.mature && (post.ai || post.invalid || post.deleted), 'Unresolved assessment');
      if (post.ai) check((post.model ?? defaults.model) === settings.model, 'Mixed model versions');
      audit.push(row);
    }
    if (!result.eligible) continue;
    const current = best.get(creatorId) ?? { rank: row, points: row };
    if (compareRank(row, current.rank) < 0) current.rank = row;
    if (row.points > current.points.points
      || (row.points === current.points.points && compareRank(row, current.points) < 0)) current.points = row;
    best.set(creatorId, current);
  }
  const provisional = !final;
  const rows = [...best.values()].sort((a, b) => compareRank(a.rank, b.rank))
    .map(({ rank, points }, i) => ({
      creatorId: rank.creatorId, rank: i + 1, rankScore: rank.rankScore, raw: rank.raw,
      rankPostId: rank.id, pointsPostId: points.id, points: points.points,
      pointsRaw: points.raw, level: points.level, provisional,
      inTop: i < settings.winners
    }));
  return { rows, audit: audit.sort((a, b) => ordered(a.id, b.id)) };
}

// Both selectors run on the same eligible revision set. Pass the requested
// slice from the local index. Reserves follow the first 100 in cutoff order.
export function leaderboard(posts, now, options = {}) {
  return evaluate(posts, time(now), options, false).rows;
}

function allocate(rows, budgets, settings) {
  const winners = rows.slice(0, settings.winners);
  const points = winners.reduce((sum, row) => sum + row.points, 0);
  const denominator = Math.max(points, settings.pointsFloor);
  const tokens = [];
  const awards = [];
  for (const token of Object.keys(budgets).sort()) {
    id(token);
    const budget = units(budgets[token]);
    let paid = 0n;
    for (const row of winners) {
      const amount = budget * BigInt(row.points) / BigInt(denominator);
      if (amount > 0n) awards.push({ creatorId: row.creatorId, token, units: amount.toString() });
      paid += amount;
    }
    tokens.push({ token, budget: budget.toString(), awarded: paid.toString(), burn: (budget - paid).toString() });
  }
  return { points, denominator, winners, tokens, awards };
}

// Only the fixture adapter supplies a QA decision and actual accrued budgets.
// The rule identity, normalized scores, selections and disposition are a receipt
// for replay. This is deliberately separate from the historical Studio journal.
export function settle(posts, week, budgets, now, { integrityChecked, cohort, rules } = {}) {
  return reconcile(posts, week, budgets, now, { integrityChecked, cohort, rules }, engagement);
}

function reconcile(posts, week, budgets, now, { integrityChecked, cohort, rules }, count) {
  check(integrityChecked === true, 'Integrity review required');
  check(!cohort || !rules, 'Choose the frozen rules only');
  const snapshot = freezeCohort(week, cohort?.rules ?? rules, cohort?.frozenAt);
  if (cohort) check(cohort.week === week, 'Wrong cohort');
  check(time(now) >= week + WEEK + snapshot.rules.hours * 3_600_000, 'Wait for the last assessment window');
  const { rows, audit } = evaluate(posts, now, snapshot, true, count);
  const result = allocate(rows, budgets, snapshot.rules);
  const deadline = time(now + snapshot.rules.expiryDays * DAY);
  return seal({
    id: snapshot.rules.version + ':' + week, week, cohort: snapshot, settledAt: now, deadline,
    integrityChecked, audit, ...result
  });
}

export function verifySettlement(receipt) {
  const { cohort, week, settledAt, audit, tokens, integrityChecked } = receipt;
  // No private identity graph is required to recheck the approved arithmetic.
  // Authenticity and source completeness remain separate review obligations.
  const posts = audit.map(({ id, creatorId, revision, submittedAt, level, relevance, originality, value,
    viewers, eligibleLikes, sampleLikes, responses, reason }) => {
    check([viewers, eligibleLikes, sampleLikes, responses].every(n => Number.isSafeInteger(n) && n >= 0)
      && viewers <= defaults.viewers && sampleLikes <= Math.min(viewers, eligibleLikes)
      && responses <= defaults.weights[5], 'Invalid replay counts');
    return { id, creatorId, revision, submittedAt, level, model: cohort.rules.model, ai: { relevance, originality, value },
      invalid: reason === 'Removed', counts: { viewers, sampleLikes, eligibleLikes, responses } };
  });
  const budgets = Object.fromEntries(tokens.map(row => [row.token, row.budget]));
  const replay = reconcile(posts, week, budgets, settledAt, { integrityChecked, cohort }, post => post.counts);
  check(JSON.stringify(replay) === JSON.stringify(receipt), 'Settlement does not reconcile');
  return true;
}
