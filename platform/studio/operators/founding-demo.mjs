import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DAY, RESERVES, SOL, sum } from '../economics.mjs';
import { FoundingRehearsal } from './founding.mjs';
import { entry, label } from './demo.mjs';

const opensAt = Date.parse('2028-02-29T15:00:00Z') / 1000;
export const foundingTerms = Object.freeze({
  saleId: 'founding', opensAt, publishedAt: opensAt - DAY, noticeAt: opensAt + 3 * DAY,
  noticeEvidence: 'synthetic-notice-v1', observedAt: opensAt, usdMicrosPerSol: 100_000_000n,
});

export function rehearseFounding(outcome) {
  assert.ok(['launch', 'expiry', 'recover'].includes(outcome));
  const run = new FoundingRehearsal(foundingTerms);
  const { saleId, publishedAt, target, deadline } = run.terms;
  const cohort = Array.from({ length: 39 }, (_, i) => label(i + 10));
  const addition = label(100);
  const transcript = [];
  function record(kind, at, data) {
    const event = { saleId, eventId: 'f' + transcript.length, expectedVersion: run.version, kind, at, ...data };
    const receipt = run.observe(event);
    transcript.push({ event, receipt });
  }
  try {
    record('import', publishedAt, { entries: cohort.map(entry) });
    for (const wallet of cohort) {
      record('deposit', opensAt, { wallet, slot: 1, amount: wallet === cohort[0] ? 2n * SOL : SOL });
    }
    // The three-day target passes without enough participating wallets.
    assert.throws(() => record('close', target, { slot: 2 }), /success conditions/);
    const expansion = target + DAY;
    record('postpone', target, { priorDigest:run.terms.noticeDigest,noticeAt:expansion,noticeEvidence:'renewed' });
    record('import', expansion, { entries: [entry(cohort[0]), entry(addition), entry(addition)] });
    const closedAt = outcome === 'expiry' ? deadline : expansion;
    if (outcome !== 'expiry') record('deposit', expansion, { wallet: addition, slot: 3, amount: SOL });
    record('close', closedAt, { slot: 4 });
    const at = closedAt + (outcome==='launch'?14:DAY);
    if (outcome === 'recover') {
      record('recover', at, { recovered: 40n * SOL, noPool: true, finalized: true });
    } else if (outcome === 'launch') {
      record('activate', at, { lpQuote: 40n * SOL, lpTokens: RESERVES.liquidity,
        permanentlyLocked: true, authoritiesRevoked: true, finalized: true });
    }
    const wallets = [...cohort, addition];
    for (const wallet of wallets) {
      const amount = run.balance(wallet, at).refundable;
      if (amount) record('refund', at, { wallet, amount });
    }
    const end = at + 30 * DAY;
    for (const wallet of wallets) {
      const amount = run.balance(wallet, end).claimable;
      if (amount) record('claim', end, { wallet, amount });
    }
    for (const { event, receipt } of transcript) assert.equal(run.observe(event), receipt);
    const { status, current, accepted, qualifying, recovered } = run.demand();
    const balances = wallets.map(wallet => run.balance(wallet, end));
    const returned = sum(balances.map(row => row.returned));
    const claimed = sum(balances.map(row => row.claimed));
    assert.equal(accepted + returned, current);
    assert.equal(claimed, outcome === 'launch' ? RESERVES.presale : 0n);
    return { outcome, status, closedAt, deadline, admitted: run.audit().eligibleCount, qualifying,
      accepted, recovered, returned, claimed, eventsRetried: transcript.length, executable: false };
  } finally {
    run.dispose();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = ['launch', 'expiry', 'recover'].map(rehearseFounding);
  console.log(JSON.stringify(results, (_, value) => typeof value === 'bigint' ? String(value) : value, 2));
}
