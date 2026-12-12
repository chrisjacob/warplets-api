// Synthetic evidence only. The caller supplies trusted, timestamped snapshots of
// a single active, full-range pool. This file cannot approve, sign or send a swap.
import {previewBuy, schedules} from './quote.mjs';

function check(ok, reason) {
  if (!ok) throw RangeError(reason);
}
const time = ms => Number.isSafeInteger(ms) && ms >= 0 && ms < 8_640_000_000_000_000;
const height = n => Number.isSafeInteger(n) && n > 0;

function snapshot(market, nowMs) {
  check(market && typeof market.poolId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(market.poolId),
    'missing-pool');
  const {poolId, activationMs, observedMs, contextSlot, blockHeight, schedule,
    tokenReserveUnits, quoteReserveLamports} = market;
  check(height(contextSlot) && height(blockHeight) && time(activationMs) && activationMs % 1000 === 0 &&
    time(observedMs) && time(nowMs) && observedMs <= nowMs, 'invalid-observation');
  check(observedMs >= activationMs, 'preactivation');
  check(market.active === true && market.dynamicFee === false && market.compoundingFeeBps === 5000 &&
    schedules.includes(schedule) && typeof tokenReserveUnits === 'bigint', 'unsupported-pool');
  return Object.freeze({poolId, activationMs, observedMs, contextSlot, blockHeight, schedule,
    quoteReserveLamports, tokenReserveUnits});
}

function price(pool, spendLamports, slippageBps, maxFeeBps) {
  const elapsedSeconds = Math.floor((pool.observedMs - pool.activationMs) / 1000);
  const quote = previewBuy({...pool, spendLamports, elapsedSeconds, slippageBps});
  // Bound both the nominal rate and the actual rounded-up debit.
  check(quote.feeNumerator * 10_000n <= BigInt(maxFeeBps) * quote.feeDenominator &&
    quote.feeLamports * 10_000n <= BigInt(maxFeeBps) * spendLamports, 'fee-ceiling');
  return quote;
}

// Quotes expire at the next fee step, then after 15s during ordinary trading.
// This intentionally mirrors the conservative validity policy in quotes/verification.mjs.
// The launch duration and full-range SOL economics differ from that legacy product.
export function reviewBuy(market, {
  spendLamports, slippageBps = 100, maxFeeBps = 100, acknowledged = false, lastValidBlockHeight,
}, nowMs) {
  const source = snapshot(market, nowMs);
  check(Number.isInteger(maxFeeBps) && maxFeeBps >= 100 && maxFeeBps <= 9000, 'invalid-fee-ceiling');
  check(Number.isInteger(slippageBps) && slippageBps >= 0 && slippageBps <= 500, 'invalid-slippage');
  check(typeof acknowledged === 'boolean' && (maxFeeBps === 100 || acknowledged), 'acknowledgement-required');
  check(height(lastValidBlockHeight) && source.blockHeight <= lastValidBlockHeight, 'expired-blockhash');
  const quote = price(source, spendLamports, slippageBps, maxFeeBps);
  const expiresMs = quote.nextStepSeconds!==null
    ? source.activationMs + 1000 * (quote.elapsedSeconds + quote.nextStepSeconds)
    : source.observedMs + 15_000;
  check(nowMs < expiresMs, 'stale-quote');
  const limits = Object.freeze({source, spendLamports, slippageBps, maxFeeBps, acknowledged,
    minimumUnits:quote.minimumUnits, lastValidBlockHeight, expiresMs});
  let previous = source;
  let previousTime = nowMs;
  let closed = false;
  return Object.freeze({
    executable:false, quote, limits,
    // Reprice against fresh evidence after the mock wallet and again at
    // hypothetical inclusion. Prior consent never authorizes weaker terms.
    recheck(current, atMs, simulatedConsent) {
      check(!closed, 'review-closed');
      // Any exception invalidates the review. A later good snapshot cannot
      // revive stale consent, a rejected prompt or a breached limit.
      closed = true;
      check(simulatedConsent === true, 'no-wallet-consent');
      const next = snapshot(current, atMs);
      check(next.poolId === source.poolId && next.activationMs === source.activationMs &&
        next.schedule === source.schedule, 'changed-pool');
      check(atMs >= previousTime && next.observedMs >= previous.observedMs &&
        next.contextSlot >= previous.contextSlot && next.blockHeight >= previous.blockHeight,
        'regressed-observation');
      if (next.contextSlot === previous.contextSlot) {
        check(next.quoteReserveLamports === previous.quoteReserveLamports &&
          next.tokenReserveUnits === previous.tokenReserveUnits &&
          next.blockHeight === previous.blockHeight, 'conflicting-slot');
      }
      check(next.blockHeight <= lastValidBlockHeight, 'expired-blockhash');
      check(atMs < expiresMs, 'stale-quote');
      // atMs is the instant of this simulated read. A valid quote lifetime
      // cannot establish current reserves or block height. Require a new
      // observation at the checkpoint, even when the slot has not advanced.
      // Same-millisecond snapshots must come from a later context slot.
      check(next.observedMs === atMs && (next.observedMs > previous.observedMs ||
        next.contextSlot > previous.contextSlot), 'stale-observation');
      const refreshed = price(next, spendLamports, slippageBps, maxFeeBps);
      check(refreshed.expectedUnits >= quote.minimumUnits, 'minimum-output');
      previous = next;
      previousTime = atMs;
      closed = false;
      return Object.freeze({executable:false, expectedUnits:refreshed.expectedUnits,
        feeLamports:refreshed.feeLamports, netLamports:refreshed.netLamports,
        minimumUnits:quote.minimumUnits, quoteAgeMs:atMs - source.observedMs,
        contextSlot:next.contextSlot});
    },
  });
}
