import test from 'node:test';
import assert from 'node:assert/strict';
import { EarnLedger } from '../cohort.mjs';
import { evaluation, fixtureWeek, qaAt, reviewPlan, settleAt, stake, start, submission } from '../fixtures.mjs';
import { imageTablePin, screenCohort } from './screen.mjs';

const original = 'SYNTHETIC volunteer teams helped twenty new builders explore the launch calendar at breakfast';
const similar = 'ＳＹＮＴＨＥＴＩＣ! Volunteer teams helped twenty new arti\u200dsts explore the launch CALENDAR at breakfast.';
const image = (letter, mask = 0n) => ({ sha256: letter.repeat(64),
  hash64: (0x0123456789abcdefn ^ mask).toString(16).padStart(16, '0') });
const table = [image('a'), image('b', 0x0001000100010000n)];
const mediaPin = imageTablePin(table);

function fixture(entries) {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const posts = entries.map(([text, images = []], i) => {
    const row = submission(i + 1, { platform: i % 2 === 0 ? 'x' : 'farcaster' });
    row.post.text = text;
    row.post.images = images;
    return row;
  });
  const plan = reviewPlan(posts.map(p => ledger.submit(p)));
  const captures = posts.map(({ id, link: { platform }, post: { postId, authorId, text, images } }) =>
    ({ id, platform, postId, authorId, text, images }));
  const { at, signals, round } = plan;
  return { ledger, plan, posts, batch: { source: 'synthetic', start, round, at, signals, captures } };
}

const decide = screen => ({ reviewer: 'private-reviewer', pin: screen.pin,
  decisions: screen.flags.map(flag => ({ id: flag.id, integrity: 'clear', evidence: 'private-license' })) });

test('cross-platform near matches require explicit decisions before the blinded review and local settlement', () => {
  const { ledger, plan, posts, batch } = fixture([[original], [similar],
    ['SYNTHETIC sunrise', [table[0].sha256]], ['SYNTHETIC shared template', [table[1].sha256]],
    ['SYNTHETIC independent entry'], ['SYNTHETIC removed']]);
  batch.signals.at(-1).integrity = 'removed';
  const before = ledger.checkpoint();
  const screen = screenCohort(batch, table, mediaPin);
  assert.deepEqual(screen.flags.map(f => f.id), ['post-1', 'post-2', 'post-3', 'post-4']);
  assert.equal(screen.flags[0].text.peer, 'post-2');
  assert.equal(screen.flags[1].text.peer, 'post-1');
  assert.deepEqual(screen.flags[2].image, { peer: 'post-4', distance: 3 });
  assert.deepEqual(ledger.checkpoint(), before);
  assert.ok(plan.signals.slice(0, 5).every(s => s.integrity === 'clear'));
  const review = decide(screen);
  // Only the synthetic human decision rejects one text entry. Both image
  // matches are explicitly cleared as approved shared artwork.
  review.decisions[1] = { id: 'post-2', integrity: 'plagiarism', evidence: 'private-confirmed-copy' };
  const receipt = screen.resolve(review);
  assert.equal(screen.resolve({ ...review, decisions: review.decisions.toReversed() }), receipt);
  assert.equal(receipt.signals.at(-1).integrity, 'removed');
  assert.throws(() => screen.resolve(decide(screen)), /Conflicting/);
  const command = { ...plan, signals: receipt.signals };
  const jobs = ledger.jobs(command);
  assert.deepEqual(jobs.map(j => j.untrusted.text), [0, 2, 3, 4].map(i => posts[i].post.text));
  const { reviewDigest, scores } = ledger.review({ ...command, results: jobs.map(j => evaluation(j)) });
  assert.deepEqual(scores.map(s => s.valid), [true, false, true, true, true, false]);
  ledger.approve({ at: qaAt, start, operator: 'qa', id: 'qa', reviewDigest });
  ledger.settle({ at: settleAt, start, reviewDigest, proofs: [0, 2, 3, 4].map(i => stake(settleAt, posts[i].wallet)) });
  assert.equal(ledger.report(start).winners, 4);
  const exposed = JSON.stringify([jobs, ledger.report(start), ledger.explainedReport(start), ledger.draftRequest(start)]);
  assert.doesNotMatch(exposed, /private-|crowded|hash64|peer|post-|decisionDigest|authorId/);
  for (const privateValue of [screen.pin, receipt.decisionDigest, ...table.map(row => row.hash64)])
    assert.ok(!exposed.includes(privateValue));
});

test('bounded image comparisons distinguish equal prints, a four-bit difference, and same-post media', () => {
  const far = image('c', 15n);
  const prints = [table[0], far];
  const { batch } = fixture([
    ['SYNTHETIC picture A', prints.map(row => row.sha256)], ['SYNTHETIC picture B', [table[0].sha256]],
  ]);
  const match = screenCohort(batch, prints, imageTablePin(prints));
  assert.equal(match.imageChecks, 1);
  assert.equal(match.flags.length, 2);
  assert.deepEqual(match.flags[0].image, { peer: 'post-2', distance: 0 });
  const different = fixture([['First', [far.sha256]], ['Second', [table[0].sha256]]]);
  const result = screenCohort(different.batch, prints, imageTablePin(prints));
  assert.equal(result.imageChecks, 1);
  assert.deepEqual(result.flags, []);
  assert.deepEqual(result.resolve(decide(result)).signals, different.batch.signals);
});

test('decisions are pinned to exact evidence, cannot revise unflagged exclusions or carry scores', () => {
  const { batch } = fixture([[original], [similar], ['SYNTHETIC manually removed']]);
  batch.signals[2].integrity = 'removed';
  const screen = screenCohort(batch);
  const reversed = { ...batch, captures: batch.captures.toReversed(), signals: batch.signals.toReversed() };
  assert.equal(screenCohort(reversed).pin, screen.pin);
  const revised = screenCohort({ ...batch, round: 2 });
  assert.throws(() => revised.resolve(decide(screen)), /another screen/);
  for (const mutate of [
    r => r.decisions.pop(), r => r.decisions[1].id = 'post-1', r => r.decisions[1].id = 'post-3',
    r => r.decisions[0].integrity = 'ban', r => r.decisions[0].raw = 99,
    r => r.decisions[0].evidence = '', r => r.reviewer = '',
  ]) {
    const review = decide(screen);
    mutate(review);
    assert.throws(() => screen.resolve(review));
  }
  assert.deepEqual(screen.resolve(decide(screen)).signals, batch.signals);
});

test('mismatched snippets, forged or missing fingerprint tables and extra source fields fail closed', () => {
  const { batch } = fixture([[original, [table[0].sha256]], [similar, [table[1].sha256]]]);
  for (const mutate of [
    b => b.source = 'external', b => b.signals.pop(), b => b.captures[0].text += ' changed',
    b => b.captures[1].postId = 'fake', b => b.captures[1].images = [],
    b => b.captures[0].url = 'https://invalid.invalid', b => b.captures[0].text = '\ud800',
    b => b.signals[0].at = b.at + 1, b => b.signals[1].id = b.signals[0].id,
    b => b.captures[1].id = b.captures[0].id,
  ]) {
    const altered = structuredClone(batch);
    mutate(altered);
    assert.throws(() => screenCohort(altered, table, mediaPin));
  }
  assert.throws(() => screenCohort(batch, table), /approval/);
  assert.throws(() => screenCohort(batch, [table[0], image('b', 15n)], mediaPin), /approval/);
  assert.throws(() => screenCohort(batch, [table[0]], imageTablePin([table[0]])), /Missing/);
  assert.throws(() => imageTablePin([table[0], table[0]]), /Duplicate/);
  assert.throws(() => imageTablePin([{ ...table[0], hash64: 'xyz' }]), /fingerprint/);
  assert.throws(() => imageTablePin([{ ...table[0], bytes: new Uint8Array() }]), /fields/);
  const over = [...table, image('c')];
  assert.throws(() => screenCohort(batch, over, imageTablePin(over)), /unused/);
  const reversed = screenCohort(batch, table.toReversed(), mediaPin);
  assert.equal(reversed.pin, screenCohort(batch, table, mediaPin).pin);
});

test('saturated templates hold for private review with bounded output and no all-pairs expansion', () => {
  const group = count => {
    const { batch } = fixture(Array.from({ length: count }, (_, i) =>
      [original + ' ' + i, [table[0].sha256]]));
    return screenCohort(batch, [table[0]], imageTablePin([table[0]]));
  };
  const small = group(8);
  assert.equal(small.textChecks, 28);
  assert.equal(small.imageChecks, 28);
  assert.equal(small.flags.length, 8);
  assert.ok(small.flags.every(f => f.text && f.image));
  const crowded = group(512);
  assert.equal(crowded.flags.length, 512);
  assert.equal(crowded.textChecks, 0);
  assert.equal(crowded.imageChecks, 0);
  assert.ok(crowded.flags.every(f => !f.text && !f.image && f.crowdedText && f.crowdedImage));
  assert.equal(crowded.resolve(decide(crowded)).signals.filter(s => s.integrity === 'clear').length, 512);
});

test('local workload bounds never silently truncate snippets or short generic phrases', () => {
  assert.throws(() => screenCohort(fixture([['a'.repeat(1025)]]).batch), /snippet/);
  assert.throws(() => screenCohort(fixture([['word '.repeat(65)]]).batch), /word bound/);
  const { batch } = fixture([['SYNTHETIC thank you'], ['SYNTHETIC thank you!']]);
  assert.deepEqual(screenCohort(batch).flags, []);
  assert.throws(() => screenCohort({ ...batch, signals: Array(4097).fill(batch.signals[0]) }), /batch size/);
});
