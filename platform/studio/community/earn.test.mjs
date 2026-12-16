import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, WEEK, dayStart, weekStart, releaseBudget, freezeCohort,
  scorePost, leaderboard, settle, verifySettlement
} from './earn.mjs';

const monday = Date.UTC(2026, 11, 7);
const finalAt = monday + WEEK + DAY;
const qa = { integrityChecked: true };
const users = n => Array.from({length: n}, (_, i) => 'reader-' + i);
const post = (id, patch) => ({
  id, creatorId: 'author-' + id, level: 1, submittedAt: monday, revision: 1,
  ai: { relevance: 20, originality: 30, value: 20 }, ...patch
});
const first = post('early', { creatorId: 'artist', level: 10,
  ai: { relevance: 18, originality: 25, value: 17 },
  views: users(35), likes: users(25), responses: users(3) });
const latest = post('later', { creatorId: 'artist', submittedAt: monday + 4 * DAY,
  ai: { relevance: 20, originality: 29, value: 19 },
  views: users(60), likes: users(49), responses: users(5) });
const score = item => scorePost(item, finalAt);

test('T12 · a Card affects points only, and a score under 20 AI points fails both selectors', () => {
  const poor = post('a', {
    level: 10, ai: { relevance: 7, originality: 6, value: 6 },
    views: users(110), likes: users(110), responses: users(10)
  });
  assert.equal(score(poor).raw, 49);
  assert.equal(score(poor).eligible, false);
  assert.equal(score(poor).points, 0);
  const barely = post('b', { ai: { relevance: 8, originality: 6, value: 6 } });
  const boosted = post('c', { ai: barely.ai, level: 10, externalClicks: 1e9, stake: 100000 });
  const rows = leaderboard([boosted, poor, barely], monday);
  assert.deepEqual(rows.map(r => [r.creatorId, r.rankScore, r.points, r.provisional]), [
    ['author-b', 20, 20, true], ['author-c', 20, 200, true]
  ]);
  assert.equal(score({ ...barely, level: undefined }).level, 1);
  assert.equal(score({ ...barely, ai: null }).reason, 'Awaiting assessment');
  assert.throws(() => score({ ...boosted, level: 11 }), /level/);
  assert.throws(() => score({ ...boosted, ai: { ...boosted.ai, originality: 31 } }), /content/);
  assert.throws(() => score({ ...boosted, ai: { ...boosted.ai, relevance: 1.1 } }), /content/);
});

test('T12 · exclusion, reversal and revision evidence apply before counting, regardless of source', () => {
  const event = (creatorId, patch) => ({ creatorId, at: monday, revision: 2, ...patch });
  const bad = [event('author-a'), event('banned'), event('ring', { manipulated: true }),
    event('unverified', { signedIn: false }), event('bot', { eligible: false }),
    event('early', { at: monday - 1 }), event('previous', { revision: 1 }),
    event('late', { at: monday + DAY })];
  const current = post('a', {
    revision: 2, excluded: ['banned'],
    views: [...bad, event('one'), event('one'), event('two')],
    likes: [...bad, event('one'), event('one'), event('two', { removedAt: monday + DAY - 1 }),
      event('after-sample', { removedAt: monday + DAY })],
    responses: [...bad.map(e => ({...e, meaningful: true})),
      event('one', { meaningful: false }), event('two', { meaningful: true }), event('two', { meaningful: true })]
  });
  const result = score(current);
  assert.equal(result.viewers, 2);
  assert.equal(result.eligibleLikes, 2);
  assert.equal(result.sampleLikes, 1);
  assert.equal(result.responses, 1);
  assert.equal(scorePost(current, monday).eligibleLikes, 3);
  assert.equal(scorePost(current, monday).provisional, true);
});

test('T13 · the sample stops at 100 eligible viewers and the rate protects small samples', () => {
  for (const [n, expected] of [[1, 0], [10, 5], [99, 10], [100, 10]]) {
    const result = score(post('a', { views: users(n), likes: users(n) }));
    assert.equal(result.viewers, n);
    assert.equal(result.rate, expected);
  }
  const views = ['author-a', 'reader-0', 'reader-0', 'excluded', ...users(101)];
  const observation = score(post('a', { views, excluded: ['excluded'], likes: ['reader-100'],
    responses: [...users(6), ...users(6)] }));
  assert.equal(observation.viewers, 100);
  assert.equal(observation.sampleLikes, 0);
  assert.equal(observation.eligibleLikes, 1);
  assert.equal(observation.responses, 5);
});

test('T13 · daily recognition and weekly competition keep a late Sunday window whole', () => {
  const at = monday + WEEK - 1;
  const sunday = post('a', { submittedAt: at,
    likes: [{ creatorId: 'b', at: at + DAY - 1 }, { creatorId: 'c', at: at + DAY }] });
  const next = post('b', { submittedAt: at + 1 });
  assert.equal(dayStart(at), monday + 6 * DAY);
  assert.equal(weekStart(at), monday);
  assert.equal(weekStart(at + 1), monday + WEEK);
  assert.equal(scorePost(sunday, at + DAY - 2).mature, false);
  assert.equal(scorePost(sunday, at + DAY - 2).eligibleLikes, 0);
  assert.equal(scorePost(sunday, at + DAY).mature, true);
  assert.equal(scorePost(sunday, at + DAY).eligibleLikes, 1);
  const items = [first, sunday, next];
  assert.deepEqual(leaderboard(items, finalAt, { day: dayStart(at) }).map(r => r.rankPostId), ['a']);
  assert.deepEqual(leaderboard(items, finalAt).map(r => r.rankPostId), ['b']);
  assert.throws(() => settle(items, monday, {}, finalAt - 1, qa), /window/);
  assert.throws(() => settle(items, monday, {}, finalAt), /Integrity/);
  const receipt = settle(items, monday, {}, finalAt, qa);
  assert.deepEqual(receipt.winners.map(r => r.rankPostId), ['early', 'a']);
  assert.equal(receipt.winners[0].provisional, false);
  assert.equal(receipt.awards.length, 0);
});

test('T14 · rank and weighting choose independently, and a removed contender is replaced', () => {
  const pick = items => leaderboard(items, finalAt, { week: monday }).map(r =>
    [r.rankScore, r.points, r.rankPostId, r.pointsPostId, r.pointsRaw, r.level]);
  assert.deepEqual(pick([first, latest]), [[95, 800, 'later', 'early', 80, 10]]);
  assert.deepEqual(pick([{ ...first, invalid: true }, latest]), [[95, 95, 'later', 'later', 95, 1]]);
  assert.deepEqual(pick([first, { ...latest, deleted: true }]), [[80, 800, 'early', 'early', 80, 10]]);
  const rivals = users(100).map(id => ({ ...first, id, creatorId: 'rival-' + id, level: 1, responses: users(5) }));
  const board = items => leaderboard([...rivals, ...items], finalAt, { week: monday });
  assert.equal(board([first, latest])[0].creatorId, 'artist');
  assert.equal(board([first]).at(-1).rank, 101);
  assert.equal(board([first]).at(-1).inTop, false);
  const backfill = board([first]).slice(0, 100);
  assert.ok(!backfill.some(r => r.creatorId === 'artist'));
  assert.ok(backfill.every(r => r.inTop));
});

test('T14 · revisions cannot coexist and assessment changes must cover the cohort', () => {
  const config = { rankingInfluence: 0.5, model: 'local.2' };
  const cohort = freezeCohort(monday, config);
  config.rankingInfluence = 1;
  assert.equal(cohort.rules.rankingInfluence, 0.5);
  assert.throws(() => { cohort.rules.weights[0] = 1; }, TypeError);
  assert.throws(() => freezeCohort(monday, {}, monday), /before Monday/);
  assert.throws(() => freezeCohort(monday, { rankingInfluence: -1 }), /influence/);
  assert.throws(() => freezeCohort(monday, { quality: 0 }), /Unsupported/);
  assert.throws(() => settle([first, { ...first, revision: 2 }], monday, {}, finalAt, qa), /revision/);
  assert.throws(() => settle([post('a', { ai: null })], monday, {}, finalAt, qa), /Unresolved/);
  assert.throws(() => settle([post('a', { model: 'other' })], monday, {}, finalAt, { ...qa, cohort }), /Mixed/);
  const experiment = settle([{ ...first, model: 'local.2' }], monday, {}, finalAt, { ...qa, cohort });
  assert.equal(experiment.winners[0].rankScore, 440);
  assert.equal(experiment.winners[0].points, 800);
  assert.equal(verifySettlement(experiment), true);
});

test('T15 · tie order uses quality, originality, earlier eligible time, then stable ID', () => {
  const strong = { relevance: 20, originality: 29, value: 20 };
  const entries = [
    post('z', { ai: strong, submittedAt: monday + 1 }),
    post('c', { ai: { relevance: 19, originality: 30, value: 20 }, submittedAt: monday + 3 }),
    post('b', { ai: strong, submittedAt: monday + 1 }),
    post('a', { ai: strong, submittedAt: monday + 2 }),
    post('impact', { ai: { ...strong, value: 18 }, responses: users(1) })
  ];
  const expected = ['c', 'b', 'z', 'a', 'impact'];
  assert.deepEqual(leaderboard(entries, monday + 5).map(r => r.rankPostId), expected);
  const forward = settle(entries, monday, { A: '13', B: '1000000000000000000' }, finalAt, qa);
  const reverse = settle(entries.reverse(), monday, { B: '1000000000000000000', A: '13' }, finalAt, qa);
  assert.deepEqual(reverse, forward);
  assert.equal(verifySettlement(forward), true);
});

test('T15 · Top 100 cutoffs and independent integer token budgets always conserve', () => {
  for (const count of [0, 1, 99, 100, 101]) {
    const entries = users(count).map(id => post(id));
    const receipt = settle(entries, monday, { A: '98765432100000000', B: '12345' }, finalAt, qa);
    assert.equal(receipt.winners.length, Math.min(count, 100));
    assert.equal(receipt.deadline, finalAt + 100 * DAY);
    assert.equal(new Set(receipt.winners.map(r => r.creatorId)).size, receipt.winners.length);
    for (const token of receipt.tokens) {
      const sum = receipt.awards.filter(r => r.token === token.token)
        .reduce((acc, row) => acc + BigInt(row.units), 0n);
      assert.equal(sum.toString(), token.awarded);
      assert.equal(sum + BigInt(token.burn), BigInt(token.budget));
      if (!count) assert.equal(token.burn, token.budget);
    }
    assert.equal(verifySettlement(JSON.parse(JSON.stringify(receipt))), true);
  }
  assert.throws(() => settle([], monday, { A: '1.5' }, finalAt, qa), /units/);
  assert.throws(() => settle([], monday, { A: 1 }, finalAt, qa), /units/);
});

test('T15 · denominator at 9,999 / 10,000 / 10,001 and separate burn of rounding dust', () => {
  // The last case is 98 × 100 + 99 + 51 × 2. Each of the 100 award
  // floors drops a unit against the 10,001-point total for a 10,000 budget.
  const perfect = id => post(id, { views: users(100), likes: users(100), responses: users(5) });
  const base = users(99).map(perfect);
  for (const [points, patch] of [
    [9999, { ...perfect('last'), responses: users(4) }],
    [10000, perfect('last')],
    [10001, post('last', { level: 2, ai: { relevance: 20, originality: 20, value: 11 } })]
  ]) {
    const entries = [...base, patch];
    if (points === 10001) entries[0] = { ...entries[0], responses: users(4) };
    const result = settle(entries, monday, { A: '10000', B: '10001' }, finalAt, qa);
    assert.equal(result.points, points);
    assert.equal(result.denominator, Math.max(10000, points));
    assert.equal(result.tokens[0].burn, points === 9999 ? '1' : points === 10000 ? '0' : '99');
    assert.equal(result.tokens[1].burn, points === 10001 ? '0' : points === 9999 ? '2' : '1');
  }
});

test('T15 · 8,000 points pays 80% and the two-post example has one 800-point share per mint', () => {
  const entries = [first, latest, ...users(9).map(key => ({...first, id: key, creatorId: 'other-' + key}))];
  const receipt = settle(entries, monday, { A: '100000', B: '25000' }, finalAt, qa);
  assert.equal(receipt.points, 8000);
  assert.deepEqual(receipt.tokens.map(t => t.burn), ['20000', '5000']);
  assert.deepEqual(receipt.awards.filter(a => a.creatorId === 'artist').map(a => a.units), ['8000', '2000']);
  assert.throws(() => { receipt.winners[0].points = 1; }, TypeError);
  entries[0] = { ...first, invalid: true };
  assert.equal(verifySettlement(receipt), true);
  const altered = JSON.parse(JSON.stringify(receipt));
  altered.tokens[0].burn = '0';
  assert.throws(() => verifySettlement(altered), /reconcile/);
});

test('T15 · first and last partial weeks preserve all accrued units exactly', () => {
  const interval = { reserve: '100000000000000001', from: monday + DAY, to: monday + 2 * WEEK + DAY };
  const budgets = [-1, 0, 1, 2, 3].map(i => releaseBudget(monday + i * WEEK, interval));
  assert.equal(budgets[0], '0');
  assert.equal(budgets.at(-1), '0');
  assert.equal(budgets[1], (BigInt(interval.reserve) * 6n / 14n).toString());
  assert.equal(budgets.reduce((sum, value) => sum + BigInt(value), 0n), BigInt(interval.reserve));
});
