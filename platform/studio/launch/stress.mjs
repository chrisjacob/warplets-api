// Deterministic virtual arrivals. No network, signing, timers or shared database.
import {performance} from 'node:perf_hooks';
import {RESERVES, SOL} from '../economics.mjs';
import {reviewBuy} from './protection.mjs';

const percentiles = values => {
  const sorted = [...values].sort((a,b) => a-b);
  return Object.fromEntries([50,95,99].map(n => [
    'p' + n, Number(sorted[Math.ceil(sorted.length * n / 100) - 1].toFixed(3)),
  ]));
};

export function stressLaunch() {
  const results = {};
  const approval = [], rpc = [], landing = [], recheckMicros = [];
  let recovered = 0, duplicateObservations = 0;
  const start = performance.now();
  // Separate bursts at each second prevent incidental reserve exhaustion from
  // hiding a scheduling bug. Each burst competes for a single shared pool.
  for (let second = 0; second <= 90; second++) {
    const activationMs = 1_800_000_000_000;
    const observedMs = activationMs + second * 1000 + 50;
    const pool = {
      poolId:'example', activationMs, observedMs, contextSlot:100, blockHeight:90,
      schedule:'target', active:true, dynamicFee:false, compoundingFeeBps:5000,
      tokenReserveUnits:RESERVES.liquidity, quoteReserveLamports:120n * SOL,
    };
    const events = [];
    const attempts = new Map();
    const terminal = new Set();
    const landed = new Map();
    for (let i = 0; i < 100; i++) {
      const review = reviewBuy(pool, {
        spendLamports:SOL / 5n, lastValidBlockHeight:i % 19 ? 240 : 90,
        maxFeeBps:second < 90 ? 9000 : 100, acknowledged:second < 90,
      }, observedMs);
      attempts.set(i, review);
      const walletMs = 40 + (i * 53 + second * 13) % 610 + (i % 5 ? 0 : 1400);
      const rpcMs = 10 + (i * 47 + second) % 170 + (i % 11 ? 0 : 1100);
      const landingMs = walletMs + rpcMs + 50 + (i * 97 + second) % 400;
      approval.push(walletMs);
      rpc.push(rpcMs);
      landing.push(landingMs);
      events.push({id:i, phase:'wallet', delay:walletMs}, {id:i, phase:'submit', delay:walletMs + rpcMs},
        {id:i, phase:'land', delay:landingMs});
      if (i % 7 === 0) events.push({id:i, phase:'duplicate', delay:landingMs + 200});
      if (i % 17 === 0) events.push({id:i, phase:'reconcile', delay:landingMs + 60000});
    }
    events.sort((a,b) => a.delay - b.delay || a.id - b.id);
    const finish = (id, status) => {
      if (terminal.has(id)) throw Error('Duplicate outcome');
      terminal.add(id);
      results[status] = (results[status] ?? 0) + 1;
    };
    for (const {id, phase, delay} of events) {
      if (phase === 'reconcile') {
        if (landed.has(id)) {
          if (terminal.has(id)) throw Error('Unexpected recovery');
          finish(id, 'filled');
          recovered++;
        }
        continue;
      }
      if (phase === 'duplicate') {
        if (landed.has(id)) duplicateObservations++;
        continue;
      }
      if (terminal.has(id)) continue;
      const at = observedMs + delay;
      const review = attempts.get(id);
      // A synthetic strictly ordered slot per observed revision, independent
      // of the block-height expiry fixture. No estimate of Solana throughput.
      pool.contextSlot++;
      pool.observedMs = at;
      pool.blockHeight = 90 + Math.floor(delay / 400);
      if (phase === 'submit' && id % 23 === 0) {
        finish(id, 'rpc-unavailable');
        continue;
      }
      let fill;
      const before = performance.now();
      try {
        fill = review.recheck(pool, at, id % 31 !== 0);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        finish(id, error.message);
        continue;
      } finally {
        recheckMicros.push((performance.now() - before) * 1000);
      }
      if (phase !== 'land') continue;
      if (id % 13 === 0) {
        finish(id, 'transaction-failed');
        continue;
      }
      if (fill.expectedUnits < review.limits.minimumUnits || at >= review.limits.expiresMs ||
          pool.blockHeight > review.limits.lastValidBlockHeight) throw Error('Protection failure');
      // Atomic fill in this model. Compound half of the post-protocol fee.
      const oldProduct = pool.tokenReserveUnits * pool.quoteReserveLamports;
      const compound = (fill.feeLamports - fill.feeLamports / 5n) / 2n;
      pool.quoteReserveLamports += fill.netLamports + compound;
      pool.tokenReserveUnits -= fill.expectedUnits;
      if (pool.tokenReserveUnits * pool.quoteReserveLamports < oldProduct) throw Error('Reserve invariant');
      if (landed.has(id)) throw Error('Duplicate fill');
      landed.set(id, fill);
      if (id % 17 !== 0) finish(id, 'filled'); // other replies arrive via reconciliation
    }
    if (terminal.size !== attempts.size) throw Error('Missing outcome');
  }
  return {
    attempts:approval.length, results, recovered, duplicateObservations,
    syntheticMs:{wallet:percentiles(approval), rpc:percentiles(rpc), total:percentiles(landing)},
    checks:recheckMicros.length, localRecheckMicros:percentiles(recheckMicros),
    localTotalMs:Number((performance.now() - start).toFixed(2)),
  };
}
