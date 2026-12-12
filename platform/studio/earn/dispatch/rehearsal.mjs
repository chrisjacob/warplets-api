// Offline bookkeeping over trusted local ledger.jobs() and fixture captures.
// No provider, timer, credential, persistence, signing or settlement interface.
import { freeze } from '../../../ai-review/review-core.mjs';
import { canonicalJson } from '../../../security/canonical.mjs';
import { fields, digest, integer, requireInput as check } from '../../access/validation.mjs';
import { requireAmount } from '../../economics.mjs';
import { MINI, BENCHMARK, responsesRequest } from '../review.mjs';
import { inspectBatch, requestPin } from '../captures.mjs';

const scope = 'studio.earn.dispatch.v1';
const outputCap = 600; // Verify against the existing request builder below.
const simulation = { simulation: true, executable: false, providerCalled: false };
const roster = plan => digest(plan.signals.map(s => s.id).sort());
const modelOf = plan => plan.model ?? MINI;

// Synthetic units only. An assumed input ceiling covers the entire request,
// including schema and images. No conversion from bytes to tokens or dollars.
function cost(rate, inputs, outputs) {
  return rate.inputUnits * BigInt(inputs) + rate.outputUnits * BigInt(outputs);
}

function reserve(rate, count, attempts) {
  return BigInt(count) * BigInt(attempts) * cost(rate, rate.inputTokens, outputCap);
}

function validate(options, model) {
  fields(options, ['limits', 'rates', 'rerunModel'], ['allowance']);
  const { limits, rates, rerunModel, allowance = 0n } = options;
  fields(limits, ['requests', 'tokens', 'bytes', 'attempts']);
  for (const value of Object.values(limits)) integer(value, 1);
  check([MINI, BENCHMARK].includes(model) && [MINI, BENCHMARK].includes(rerunModel), 'Unsupported model');
  fields(rates, [model, rerunModel], [MINI, BENCHMARK]);
  for (const rate of Object.values(rates)) {
    fields(rate, ['inputTokens', 'inputUnits', 'outputUnits']);
    integer(rate.inputTokens, 1);
    requireAmount(rate.inputUnits, true);
    requireAmount(rate.outputUnits, true);
  }
  for (const key of [model, rerunModel])
    check(integer(rates[key].inputTokens + outputCap) <= limits.tokens, 'One request exceeds token capacity');
  return requireAmount(allowance);
}

function partition(jobs, model, rate, limits, blobs) {
  const parts = [], pins = [], ids = new Set();
  const tokens = rate.inputTokens + outputCap;
  for (const [i, job] of jobs.entries()) {
    fields(job, ['jobId', 'model', 'prompt', 'untrusted']);
    fields(job.untrusted, ['platform', 'meme', 'text', 'images', 'organicBps']);
    check(job.model === model && !ids.has(job.jobId), 'Duplicate or mismatched blinded job');
    ids.add(job.jobId);
    const request = responsesRequest(job, blobs);
    check(request.max_output_tokens === outputCap && !request.store && request.tools.length === 0 &&
      request.tool_choice === 'none', 'Request policy changed');
    // One canonical UTF-8 line per private request. Includes embedded image bytes.
    const bytes = Buffer.byteLength(canonicalJson({ jobId: job.jobId, request })) + 1;
    check(bytes <= limits.bytes, 'One request exceeds byte capacity');
    pins.push(requestPin(job, blobs));
    let part = parts.at(-1);
    if (!part || part.count === limits.requests || bytes > limits.bytes - part.bytes ||
      tokens > limits.tokens - part.tokens) {
      part = { offset: i, count: 0, bytes: 0, tokens: 0 };
      parts.push(part);
    }
    part.count++;
    part.bytes += bytes;
    part.tokens += tokens;
  }
  return { parts, pins };
}

export function openDispatchRehearsal(ledger, command, options, blobs = new Map()) {
  const config = structuredClone(options);
  const initial = structuredClone(command);
  const allowance = validate(config, modelOf(initial));
  const { limits, rates, rerunModel } = config;
  const responses = new Set();

  function round(plan, images, available, first) {
    // The ledger enforces cohort completeness, maturity, exclusions and the
    // revised-round rule. No caller-supplied list of selected jobs.
    const jobs = ledger.jobs(plan);
    check(Array.isArray(jobs) && jobs.length === plan.signals.filter(s => s.integrity === 'clear').length,
      'Missing or extra blinded jobs');
    const model = modelOf(plan), rate = rates[model];
    const primary = reserve(rate, jobs.length, limits.attempts);
    // A correction can reinstate a previously excluded admission.
    const held = first ? reserve(rates[rerunModel], plan.signals.length, limits.attempts) : 0n;
    check(primary + held <= available, 'Insufficient synthetic allowance for the whole cohort and rerun');
    const { parts, pins } = partition(jobs, model, rate, limits, images);
    const cohort = roster(plan);
    const run = digest([scope, plan.start, plan.round, cohort, model, pins, limits, parts]);
    const summary = freeze({ ...simulation, model, round: plan.round, admissions: plan.signals.length,
      requests: jobs.length, batches: parts.length, attemptsPerBatch: limits.attempts,
      roundUnits: String(primary), rerunUnits: String(held) });
    const outcomes = new Map(), accepted = [];
    let index = 0, attempt = 0, current, unknown = false, used = 0n, finished, child;

    function active(attemptId) {
      check(current && current.attemptId === attemptId, 'Stale or unknown attempt');
    }

    return Object.freeze({
      summary,
      next() {
        check(!unknown, 'Reconcile the unknown outcome before advancing');
        if (current) return current;
        if (index === parts.length) return null;
        check(attempt < limits.attempts, 'Attempt limit reached');
        const attemptId = digest([run, index, ++attempt]);
        current = freeze({ ...simulation, attemptId, attempt, batch: index, ...parts[index] });
        return current;
      },
      unsent(attemptId) {
        if (outcomes.get(attemptId) === 'unsent') return;
        active(attemptId);
        check(!unknown, 'Cannot retry an uncertain dispatch');
        outcomes.set(attemptId, 'unsent');
        current = undefined;
      },
      unknown(attemptId) {
        active(attemptId);
        unknown = true;
      },
      accept(attemptId, rows, expectedPin) {
        const prior = outcomes.get(attemptId);
        if (prior) {
          check(prior !== 'unsent' && prior.pin === expectedPin && prior.digest === digest(rows),
            'Conflicting or superseded result');
          return;
        }
        active(attemptId);
        unknown = true; // A malformed recording does not prove the attempt was unsent.
        const { offset, count } = current;
        check(Array.isArray(rows) && rows.length === count, 'Expected exactly one complete batch');
        const captures = structuredClone(rows);
        const batch = inspectBatch(jobs.slice(offset, offset + count), captures, expectedPin, images);
        const ids = captures.map((row, i) => {
          const response = JSON.parse(row.recording);
          check(row.requestDigest === pins[offset + i], 'Request changed after planning');
          check(response.usage.input_tokens <= rate.inputTokens, 'Input token assumption exceeded');
          check(!responses.has(response.id), 'Response already used');
          return response.id;
        });
        const charge = cost(rate, batch.inputTokens, batch.outputTokens);
        check(used + charge <= primary, 'Synthetic round allowance exceeded');
        outcomes.set(attemptId, { pin: expectedPin, digest: digest(captures) });
        for (const id of ids) responses.add(id);
        for (const row of captures) accepted.push(row);
        used += charge;
        index++;
        current = undefined;
        unknown = false;
        attempt = 0;
      },
      finish(expectedPin) {
        check(index === parts.length, 'Incomplete cohort');
        const { captureDigest, results } = inspectBatch(jobs, accepted, expectedPin, images);
        finished = true;
        return freeze({ ...simulation, results, captureDigest, recordedUnits: String(used) });
      },
      rerun(revised, nextImages = images) {
        check(first && finished, 'No full rerun available');
        const next = structuredClone(revised);
        check(next.start === plan.start && next.round === plan.round + 1 &&
          modelOf(next) === rerunModel && roster(next) === cohort, 'Rerun must cover the same cohort and reserved model');
        const key = digest(next);
        if (child) {
          check(key === child.key, 'Rerun already reserved for another plan');
          return child.session;
        }
        // The caller must separately record the complete first review. The
        // ledger checks revised evidence or guidance before returning jobs.
        child = { key, session: round(next, nextImages, held, false) };
        return child.session;
      },
    });
  }
  return round(initial, blobs, allowance, true);
}
