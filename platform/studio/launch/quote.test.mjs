import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL, SUPPLY, RESERVES} from '../economics.mjs';
import {previewBuy} from './quote.mjs';
import {reviewBuy} from './protection.mjs';
import {stressLaunch} from './stress.mjs';

const spend = {spendLamports:SOL, quoteReserveLamports:120n * SOL};
const activationMs = 1_800_000_000_000;
function pool(second = 90) {
  return {
    poolId:'example', activationMs, observedMs:activationMs + second * 1000 + 50,
    contextSlot:1234, blockHeight:800, active:true, dynamicFee:false,
    schedule:'target', compoundingFeeBps:5000,
    quoteReserveLamports:spend.quoteReserveLamports, tokenReserveUnits:RESERVES.liquidity,
  };
}
const request = {spendLamports:SOL, lastValidBlockHeight:803};
const protection = {...request, acknowledged:true, maxFeeBps:9000};

test('Ordinary trading is the default. Entry FDV includes fees and impact', () => {
  const quote = previewBuy(spend);
  assert.ok(Object.isFrozen(quote));
  assert.equal(quote.executable, false);
  assert.equal(quote.remainingSeconds, 0);
  assert.equal(quote.feePercent, 1);
  assert.equal(quote.effectiveFeePercent,1);
  assert.equal(previewBuy({...spend,spendLamports:2n}).effectiveFeePercent,50);
  assert.equal(previewBuy({...spend,spendLamports:3n}).effectiveFeePercent,33.333334);
  assert.equal(previewBuy({...spend,spendLamports:SOL+1n}).effectiveFeePercent,1.000001);
  assert.equal(quote.feeLamports, 10_000_000n);
  assert.equal(quote.netLamports, 990_000_000n);
  assert.equal(quote.expectedUnits, 3_272_997_768_410_612n);
  assert.equal(quote.minimumUnits, 3_240_267_790_726_506n);
  assert.equal(quote.marketFdvLamports, 300n * SOL);
  assert.equal(quote.entryFdvLamports, 305_530_303_031n);
  assert.equal(quote.impactPercent, 0.81825);
  const opening = previewBuy({...spend, elapsedSeconds:0});
  assert.equal(opening.remainingSeconds, 90);
  assert.equal(opening.feePercent, 90);
  assert.equal(opening.feeLamports, 900_000_000n);
  assert.ok(opening.entryFdvLamports > 10n * opening.marketFdvLamports);
});

test('Every second conserves gross spend, rounds fee and minimum upward, and floors CPMM output', () => {
  for (const schedule of ['target','sdk']) {
    let lastOutput = 0n;
    for (let t = 0; t <= 92; t++) {
      const q = previewBuy({...spend, schedule, elapsedSeconds:t, slippageBps:37});
      const max = BigInt(Math.min(t,90));
      const charge = schedule === 'target' ? (8100n - 89n * max) * SOL : (900_000_000n - 9_888_888n * max) * SOL;
      const d = schedule === 'target' ? 9000n : 1_000_000_000n;
      assert.ok(q.feeLamports * d >= charge && (q.feeLamports - 1n) * d < charge);
      assert.equal(q.netLamports + q.feeLamports, SOL);
      const before = spend.quoteReserveLamports * RESERVES.liquidity;
      const newSol = spend.quoteReserveLamports + q.netLamports;
      const newTokens = RESERVES.liquidity - q.expectedUnits;
      assert.ok(newSol * newTokens >= before && newSol * (newTokens - 1n) < before);
      assert.ok(q.minimumUnits * 10_000n >= q.expectedUnits * 9963n);
      assert.ok((q.minimumUnits - 1n) * 10_000n < q.expectedUnits * 9963n);
      assert.ok(q.entryFdvLamports * q.expectedUnits >= SUPPLY * SOL);
      assert.ok(t <= 90 ? q.expectedUnits > lastOutput : q.expectedUnits === lastOutput);
      lastOutput = q.expectedUnits;
    }
  }
});

test('Invalid or unsafe inputs cannot produce an actionable value', () => {
  for (const patch of [
    {spendLamports:0n}, {spendLamports:1n}, {spendLamports:1.1}, {spendLamports:(1n<<64n)-1n},
    {quoteReserveLamports:0n}, {tokenReserveUnits:SUPPLY+1n}, {tokenReserveUnits:1n},
    {elapsedSeconds:-1}, {elapsedSeconds:0.1}, {elapsedSeconds:NaN},
    {slippageBps:-1}, {slippageBps:10_000}, {schedule:'other'},
  ]) assert.throws(() => previewBuy({...spend, ...patch}), RangeError);
});

test('An explicit ceiling, separate high-fee acknowledgement and mock wallet consent are mandatory', () => {
  const m = pool(0);
  const review = patch => reviewBuy(m, {...request, ...patch}, m.observedMs);
  assert.throws(() => review({}), /fee-ceiling/);
  assert.throws(() => review({maxFeeBps:9000}), /acknowledgement/);
  assert.throws(() => review({maxFeeBps:9000, acknowledged:1}), /acknowledgement/);
  assert.throws(() => review({...protection, maxFeeBps:8999}), /fee-ceiling/);
  assert.throws(() => review({...protection, maxFeeBps:9001}), /invalid-fee/);
  assert.throws(() => review({...protection, slippageBps:501}), /invalid-slippage/);
  const plan = review(protection);
  assert.throws(() => plan.recheck(m,m.observedMs,false), /consent/);
  assert.throws(() => plan.recheck(m,m.observedMs,true), /review-closed/);
  assert.equal(review(protection).recheck({...m,contextSlot:1235},m.observedMs,true).executable, false);
  const end = pool();
  assert.equal(previewBuy({...spend, schedule:'sdk'}).feePercent, 1.000008);
  assert.throws(() => reviewBuy({...end, schedule:'sdk'}, request, end.observedMs), /fee-ceiling/);
  assert.throws(() => reviewBuy(end, {...request, spendLamports:101n}, end.observedMs), /fee-ceiling/);
});

test('Stale inputs, quote changes and blockhash expiry fail without widening the approved limits', () => {
  const m = pool(89);
  const now = m.observedMs;
  const fresh = () => reviewBuy(m, protection, now);
  const intent = fresh();
  assert.equal(intent.limits.expiresMs, activationMs + 90_000);
  assert.throws(() => reviewBuy(m, protection, now - 1), /invalid-observation/);
  assert.throws(() => reviewBuy(pool(-1), protection, now), /preactivation/);
  assert.throws(() => reviewBuy(m, protection, now + 950), /stale/);
  assert.throws(() => fresh().recheck(m, now + 950, true), /stale/);
  assert.throws(() => fresh().recheck({...m, poolId:'substituted'}, now, true), /changed-pool/);
  assert.throws(() => fresh().recheck({...m, schedule:'sdk'}, now, true), /changed-pool/);
  assert.throws(() => fresh().recheck({...m, active:false}, now, true), /unsupported-pool/);
  assert.throws(() => fresh().recheck({...m, dynamicFee:true}, now, true), /unsupported-pool/);
  assert.throws(() => fresh().recheck({...m, tokenReserveUnits:1n}, now, true), /conflicting-slot/);
  const next = {...m, contextSlot:1235, blockHeight:803};
  assert.throws(() => fresh().recheck({...next, blockHeight:804}, now, true), /expired-blockhash/);
  assert.equal(intent.recheck({...next, observedMs:now+949}, now + 949, true).quoteAgeMs, 949);
  assert.throws(() => intent.recheck(m, now + 949, true), /regressed/);
  const normal = pool();
  assert.throws(() => reviewBuy(normal, request, normal.observedMs + 15_000), /stale/);
});

test('An unexpired quote cannot substitute for a fresh wallet, submission or inclusion observation', () => {
  const m = pool();
  const now = m.observedMs;
  const fresh = () => reviewBuy(m, {...request,lastValidBlockHeight:m.blockHeight}, now);
  const last = now + 14_999;
  for (const [current,at] of [
    [m,now], [m,last], [{...m,contextSlot:1235,observedMs:now+1},last],
  ]) {
    const review = fresh();
    assert.throws(() => review.recheck(current,at,true), /stale-observation/);
    assert.throws(() => review.recheck({...m,observedMs:last},last,true), /review-closed/);
  }
  const review = fresh();
  // A fresh read can report the same slot and an inclusive last-valid height.
  const wallet = {...m,observedMs:now+20};
  assert.equal(review.recheck(wallet,now+20,true).quoteAgeMs,20);
  assert.throws(() => review.recheck(wallet,now+21,true), /stale-observation/);
  const live = fresh();
  assert.equal(live.recheck({...m,observedMs:last},last,true).quoteAgeMs,14_999);
  assert.equal(live.recheck({...m,contextSlot:1235,observedMs:last},last,true).contextSlot,1235);
  assert.throws(() => live.recheck({...m,contextSlot:1235,observedMs:last+1},last+1,true), /stale-quote/);
});

test('Repricing honors the original minimum through competing buys, sells and caller mutation', () => {
  const m = pool();
  const now = m.observedMs;
  const input = {...request};
  const plan = reviewBuy(m, input, now);
  input.slippageBps = 500;
  m.quoteReserveLamports = 125n * SOL;
  assert.equal(plan.limits.source.quoteReserveLamports, 120n * SOL);
  assert.equal(plan.limits.slippageBps, 100);
  const next = {...m, contextSlot:1235, observedMs:now+50};
  assert.throws(() => plan.recheck(next, now + 50, true), /minimum-output/);
  assert.throws(() => plan.recheck({...next, quoteReserveLamports:120n * SOL}, now+60,true), /review-closed/);
  const fresh = reviewBuy(pool(), request, now);
  const tolerated = fresh.recheck({...next, quoteReserveLamports:121n * SOL}, now + 50, true);
  assert.ok(tolerated.expectedUnits < plan.quote.expectedUnits);
  assert.equal(tolerated.minimumUnits, plan.quote.minimumUnits);
  const favorable = fresh.recheck({...m, contextSlot:1236, observedMs:now+60,
    quoteReserveLamports:90n * SOL}, now + 60, true);
  assert.ok(favorable.expectedUnits > plan.quote.expectedUnits);
  assert.equal(favorable.minimumUnits, plan.quote.minimumUnits);
});

test('91 bursts of 100 overlapping attempts conserve reserves and reconcile once', t => {
  const run = stressLaunch();
  t.diagnostic(JSON.stringify(run));
  assert.equal(run.attempts, 9100);
  assert.equal(Object.values(run.results).reduce((sum,value) => sum + value, 0), run.attempts);
  for (const state of ['filled', 'no-wallet-consent', 'minimum-output', 'stale-quote',
    'expired-blockhash', 'rpc-unavailable', 'transaction-failed']) assert.ok(run.results[state] > 0);
  assert.ok(run.recovered > 0 && run.duplicateObservations > 0);
});
