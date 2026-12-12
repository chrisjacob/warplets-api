import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson } from '../../../security/canonical.mjs';
import { sha256Sync } from '../../../security/node-crypto.mjs';
import { EarnLedger } from '../cohort.mjs';
import { fixturePng } from '../image.mjs';
import { MINI, BENCHMARK, responsesRequest } from '../review.mjs';
import { bundleDigest } from '../captures.mjs';
import { fixtureWeek, submission, reviewPlan, qaAt } from '../fixtures.mjs';
import { syntheticRow } from '../qa.mjs';
import { openDispatchRehearsal } from './rehearsal.mjs';

// Fabricated units for integer boundary tests only. No currency or provider rate.
const options = () => ({
  limits: { requests: 2, bytes: 100_000, tokens: 5000, attempts: 2 },
  rates: {
    [MINI]: { inputTokens: 120, inputUnits: 2n, outputUnits: 3n },
    [BENCHMARK]: { inputTokens: 220, inputUnits: 7n, outputUnits: 6n },
  },
  rerunModel: BENCHMARK, allowance: 1_000_000n,
});
function fixture(count = 3, { exclude = false, image = false } = {}) {
  const ledger = new EarnLedger(), blobs = new Map();
  ledger.open(fixtureWeek());
  const receipts = Array.from({ length: count }, (_, i) => {
    const post = submission(i + 1);
    post.post.text += ' 🐸';
    if (image && i === count - 1) {
      const bytes = fixturePng(20, 16, Buffer.alloc(20 * 16 * 3, 7));
      const hash = sha256Sync(bytes);
      post.post.images.push(hash);
      blobs.set(hash, bytes);
    }
    return ledger.submit(post);
  });
  const plan = reviewPlan(receipts);
  if (exclude) plan.signals.at(-1).integrity = 'removed';
  const jobs = ledger.jobs(plan);
  const rows = jobs.map(job => syntheticRow(job, 50, blobs));
  const open = (policy = options()) => openDispatchRehearsal(ledger, plan, policy, blobs);
  return { ledger, plan, jobs, rows, open, blobs };
}
function edited(row, alter) {
  const value = JSON.parse(row.recording);
  alter(value);
  return { ...row, recording: canonicalJson(value) };
}
const send = (run, id, rows) => run.accept(id, rows, bundleDigest(rows));
function complete(run, rows) {
  const sizes = [];
  for (let batch = run.next(); batch; batch = run.next()) {
    sizes.push(batch.count);
    send(run, batch.attemptId, rows.slice(batch.offset, batch.offset + batch.count));
  }
  return { sizes, ...run.finish(bundleDigest(rows)) };
}

test('default zero allowance and a one-unit shortfall stop all work before a subset is selected', () => {
  const { ledger, plan, open } = fixture(3, { exclude: true });
  const before = ledger.checkpoint();
  const config = options();
  delete config.allowance;
  assert.throws(() => open(config), /allowance/);
  // Two current assessments and three possible corrected entries, two attempts each.
  const full = 2n * 2n * (120n * 2n + 600n * 3n) + 3n * 2n * (220n * 7n + 600n * 6n);
  assert.throws(() => open({ ...config, allowance: full - 1n }), /whole cohort/);
  const exact = open({ ...config, allowance: full });
  assert.equal(exact.summary.roundUnits, '8160');
  assert.equal(exact.summary.rerunUnits, '30840');
  assert.equal(exact.summary.requests, 2);
  assert.equal(exact.summary.admissions, 3);
  for (const mutate of [
    c => delete c.rates[BENCHMARK], c => c.rates[MINI].inputUnits = 1.1,
    c => c.rates[BENCHMARK].outputUnits = 0n, c => c.limits.requests = 0,
    c => c.limits.attempts = 1.5, c => c.limits.tokens = 819,
    c => c.allowance = -1n, c => c.provider = 'live',
  ]) {
    const invalid = options();
    mutate(invalid);
    assert.throws(() => open(invalid));
  }
  plan.signals.pop();
  assert.throws(() => open(), /whole cohort/);
  assert.deepEqual(ledger.checkpoint(), before);
});

test('ordered boundaries account for full UTF-8 lines, image expansion, token caps and request counts', () => {
  const { open, jobs, rows, blobs } = fixture(5, { image: true });
  const bytes = jobs.map(job => Buffer.byteLength(canonicalJson({
    jobId: job.jobId, request: responsesRequest(job, blobs),
  })) + 1);
  const limited = patch => {
    const cfg = options();
    Object.assign(cfg.limits, { requests: 5 }, patch);
    return open(cfg);
  };
  assert.deepEqual(complete(limited({ requests: 2 }), rows).sizes, [2, 2, 1]);
  assert.deepEqual(complete(limited({ tokens: 3 * 720 }), rows).sizes, [3, 2]);
  assert.deepEqual(complete(limited({ tokens: 3 * 720 - 1 }), rows).sizes, [2, 2, 1]);
  const run = limited({ bytes: bytes[0] + bytes[1] });
  assert.equal(run.next().bytes, bytes[0] + bytes[1]);
  assert.equal(run.next().tokens, 1440);
  assert.deepEqual(complete(run, rows).sizes, [2, 2, 1]);
  assert.deepEqual(complete(limited({ bytes: bytes[0] + bytes[1] - 1 }), rows).sizes, [1, 1, 1, 1, 1]);
  assert.throws(() => limited({ bytes: bytes.at(-1) - 1 }), /byte capacity/);
  blobs.clear();
  assert.throws(() => open(), /image/);
});

test('a broken projection cannot omit, duplicate or add private fields to blinded jobs', () => {
  const { jobs, plan } = fixture(2);
  const check = rows => openDispatchRehearsal({ jobs: () => rows }, plan, options());
  assert.throws(() => check([jobs[0]]), /Missing/);
  assert.throws(() => check([jobs[0], jobs[0]]), /Duplicate/);
  const leaking = structuredClone(jobs);
  leaking[1].untrusted.wallet = 'private';
  assert.throws(() => check(leaking), /fields/);
});

test('a signature-only final image holds the entire plan even when its hash and allowance match', () => {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const post = submission(2);
  const raw = Buffer.from('89504e470d0a1a0a', 'hex');
  const hash = sha256Sync(raw);
  post.post.images = [hash];
  const plan = reviewPlan([ledger.submit(submission(1)), ledger.submit(post)]);
  const before = ledger.checkpoint();
  const config = options();
  config.limits.requests = 1;
  const review = () => openDispatchRehearsal(ledger, plan, config, new Map([[hash, raw]]));
  assert.throws(review, /Truncated image/);
  delete config.allowance;
  assert.throws(review, /allowance/);
  assert.deepEqual(ledger.checkpoint(), before);
});

test('even an initially empty evaluation reserves coverage for every corrected admission', () => {
  const { open } = fixture(1, { exclude: true });
  assert.throws(() => open({ ...options(), allowance: 0n }), /allowance/);
  const run = open({ ...options(), allowance: 10_280n });
  assert.equal(run.summary.roundUnits, '0');
  assert.equal(run.summary.rerunUnits, '10280');
  assert.equal(run.next(), null);
  assert.deepEqual(run.finish(bundleDigest([])).results, []);
});

test('unsent retries have stable IDs, unknown outcomes hold and completed captures cannot be replaced', () => {
  const { open, rows } = fixture();
  const run = open(), copy = open();
  const first = run.next();
  assert.equal(run.next(), first);
  assert.deepEqual(first, copy.next());
  assert.doesNotMatch(JSON.stringify([run.summary, first]), /post-|wallet|level|quote|jobId|https:|SYNTHETIC/);
  assert.equal(first.providerCalled, false);
  assert.equal(first.executable, false);
  run.unsent(first.attemptId);
  run.unsent(first.attemptId);
  copy.unsent(first.attemptId);
  const retry = run.next();
  assert.notEqual(retry.attemptId, first.attemptId);
  assert.deepEqual(copy.next(), retry);
  copy.unsent(retry.attemptId);
  assert.throws(() => copy.next(), /limit/);
  const batch = rows.slice(0, 2);
  assert.throws(() => send(run, first.attemptId, batch), /superseded/);
  run.unknown(retry.attemptId);
  assert.throws(() => run.next(), /unknown/);
  assert.throws(() => run.unsent(retry.attemptId), /uncertain/);
  assert.throws(() => run.accept(retry.attemptId, batch, '0'.repeat(64)), /pin/);
  send(run, retry.attemptId, batch);
  send(run, retry.attemptId, batch);
  assert.throws(() => send(run, retry.attemptId, batch.toReversed()), /Conflicting/);
  assert.throws(() => run.finish(bundleDigest(batch)), /Incomplete/);
  send(run, run.next().attemptId, [rows[2]]);
  assert.throws(() => run.finish(bundleDigest(batch)), /pin/);
  const finished = run.finish(bundleDigest(rows));
  assert.deepEqual(run.finish(bundleDigest(rows)), finished);
  assert.equal(finished.recordedUnits, '1320');
  assert.equal(finished.results.length, 3);
});

test('per-request ceilings and unique response IDs hold across batches with no partial score release', () => {
  const { open, rows } = fixture();
  const run = open(), id = run.next().attemptId;
  const high = edited(rows[0], r => { r.usage.input_tokens = 121; r.usage.total_tokens = 201; });
  assert.throws(() => send(run, id, rows), /complete batch/);
  assert.throws(() => send(run, id, [high, rows[1]]), /assumption/);
  assert.throws(() => run.unsent(id), /uncertain/);
  assert.throws(() => send(run, id, [rows[1], rows[0]]), /request/);
  send(run, id, rows.slice(0, 2));
  const last = run.next().attemptId;
  const reuse = edited(rows[2], r => r.id = JSON.parse(rows[0].recording).id);
  assert.throws(() => send(run, last, [reuse]), /already used/);
  assert.throws(() => run.finish(bundleDigest(rows)), /Incomplete/);
  send(run, last, [rows[2]]);
  assert.equal(run.finish(bundleDigest(rows)).recordedUnits, '1320');
});

test('one separately recorded full review unlocks its reserved rerun, including a corrected exclusion', () => {
  const { ledger, plan, rows, open } = fixture(3, { exclude: true });
  const config = options();
  config.allowance = 39_000n;
  const run = open(config);
  const next = structuredClone({ ...plan, round: 2, at: qaAt, model: BENCHMARK, reason: 'corrected' });
  next.signals.at(-1).integrity = 'clear';
  assert.throws(() => run.rerun(next), /available/);
  const first = complete(run, rows);
  assert.equal(first.recordedUnits, '880');
  assert.throws(() => run.rerun(next), /next full/);
  const review = (plan, { results, captureDigest }) => ledger.review({ ...plan, results, captureDigest });
  assert.equal(review(plan, first).scores.at(-1).valid, false);
  assert.throws(() => run.rerun({ ...next, model: MINI }), /reserved/);
  assert.throws(() => run.rerun({ ...next, signals: next.signals.slice(1) }), /cohort/);
  const second = run.rerun(next);
  assert.equal(run.rerun(next), second);
  assert.throws(() => run.rerun({ ...next, promptVersion: 'v2' }), /another plan/);
  assert.equal(second.summary.roundUnits, run.summary.rerunUnits);
  assert.equal(second.summary.rerunUnits, '0');
  const updated = ledger.jobs(next).map(job => syntheticRow(job, 55));
  const reuse = edited(updated[0], r => r.id = JSON.parse(rows[0].recording).id);
  const attempt = second.next();
  assert.throws(() => send(second, attempt.attemptId, [reuse, updated[1]]), /already used/);
  assert.throws(() => second.next(), /unknown/);
  send(second, attempt.attemptId, updated.slice(0, attempt.count));
  const rerun = complete(second, updated);
  assert.equal(rerun.recordedUnits, '3540');
  assert.equal(review(next, rerun).scores.at(-1).valid, true);
  assert.throws(() => second.rerun(next), /available/);
});
