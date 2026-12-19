import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encode58 } from '../../server/base58.mjs';
import { DAY, RESERVES, SOL, TOKEN, sum } from '../economics.mjs';
import { RegularRehearsal } from './regular.mjs';

const opensAt = Date.parse('2028-03-01T15:00:00Z') / 1000;
export const terms = { saleId: 'regular', latestIndex: 5, opensAt, observedAt: opensAt, usdMicrosPerSol: 100_000_000n };

export function label(i) {
  const bytes = Buffer.alloc(32, 7);
  bytes.writeUInt32LE(i);
  return encode58(bytes);
}

export const card = { asset: label(1001), wallet: label(1), level: 1, launchIndex: 5, mintedAt: opensAt - 20 * DAY };
export const cut = (slot, cards) => ({ slot, evidence: 'cut-' + slot, complete: true, cards });
export const entry = wallet => ({ wallet, cohort: 'reviewed-fixture' });
export const history = wallet => ({
  wallet, meme: 'first', decimals: 9, registeredAtMs: (opensAt - DAY) * 1000, throughMs: opensAt * 1000,
  complete: true, events: [{ atMs: (opensAt - 20 * DAY) * 1000,
    walletUnits: String(6_000n * TOKEN), stakedUnits: String(4_000n * TOKEN) }],
});

export function rehearse(outcome) {
  assert.ok(['launch', 'fail', 'recover'].includes(outcome));
  const run = new RegularRehearsal(terms);
  const replay = new RegularRehearsal(terms);
  const transcript = [];
  const record = (kind, at, data) => {
    const event = { saleId: terms.saleId, eventId: 'op' + transcript.length, expectedVersion: run.version, kind, at, ...data };
    const receipt = run.observe(event);
    transcript.push({ event, receipt });
  };
  try {
    const holders = Array.from({ length: 39 }, (_, i) => label(100 + i));
    const firstBuyer = label(2), nextBuyer = label(3), addition = label(4);
    const participants = [...holders, firstBuyer];
    const { deadline } = run.terms;

    record('observe', opensAt, cut(10, [card]));
    record('snapshot', opensAt, { slot: 10, histories: holders.map(history), evidence: 'backfill' });
    for (const wallet of holders) record('deposit', opensAt, { slot: 10, wallet, amount: SOL });

    record('observe', opensAt + 1, cut(11, [{ ...card, wallet: firstBuyer }]));
    record('deposit', opensAt + 1, { slot: 11, wallet: firstBuyer, asset: card.asset, amount: 2n * SOL });
    assert.equal(run.demand().qualifying, 40);
    const moved = { ...card, wallet: nextBuyer };
    record('observe', opensAt + 2, cut(12, [moved]));
    assert.equal(run.admission(firstBuyer).eligible, false);
    assert.equal(run.admission(nextBuyer).eligible, false);
    record('withdraw', opensAt + 2, { wallet: firstBuyer, amount: SOL });
    assert.equal(run.demand().qualifying, 39);

    record('import', opensAt + DAY, { entries: [entry(addition), entry(holders[0])] });
    record('observe', opensAt + DAY, cut(13, [moved]));
    if (outcome !== 'fail') {
      participants.push(addition);
      record('deposit', opensAt + DAY, { slot: 13, wallet: addition, amount: SOL });
    }
    record('observe', deadline, cut(14, [moved]));
    record('close', deadline, { slot: 14 });
    const at = deadline + (outcome==='launch'?14:DAY);
    if (outcome === 'launch') {
      record('activate', at, { lpQuote: 40n * SOL, lpTokens: RESERVES.liquidity,
        permanentlyLocked: true, authoritiesRevoked: true, finalized: true });
    } else if (outcome === 'recover') {
      record('recover', at, { recovered: 40n * SOL, finalized: true, noPool: true });
    }
    for (const wallet of participants) {
      const amount = run.balance(wallet, at).refundable;
      if (amount) record('refund', at, { wallet, amount });
    }
    const end = at + 30 * DAY;
    for (const wallet of participants) {
      const amount = run.balance(wallet, end).claimable;
      if (amount) record('claim', end, { wallet, amount });
    }
    for (const { event, receipt } of transcript) {
      assert.equal(run.observe(event), receipt);
      assert.deepEqual(replay.observe(event), receipt);
    }
    const audit = run.audit();
    assert.deepEqual(replay.audit(), audit);
    assert.deepEqual(replay.demand(), run.demand());
    const balances = participants.map(wallet => {
      const balance = run.balance(wallet, end);
      assert.deepEqual(replay.balance(wallet, end), balance);
      return balance;
    });
    const { status, qualifying, current, accepted, recovered } = run.demand();
    const returned = sum(balances.map(row => row.returned));
    const claimed = sum(balances.map(row => row.claimed));
    assert.equal(accepted + returned, current);
    assert.equal(claimed, outcome === 'launch' ? RESERVES.presale : 0n);
    return { outcome, status, qualifying, accepted, recovered, returned, claimed,
      version: audit.version, eventsReplayed: transcript.length, executable: false };
  } finally {
    run.dispose();
    replay.dispose();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = ['launch', 'fail', 'recover'].map(rehearse);
  console.log(JSON.stringify(results, (_, value) => typeof value === 'bigint' ? String(value) : value, 2));
}
