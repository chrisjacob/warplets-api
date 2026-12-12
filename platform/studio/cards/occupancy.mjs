// Synthetic sensitivity scenarios. No live wallets, trades or entropy.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { uniformCandidate } from '../../randomness/draw-protocol.mjs';
import { CardLedger, DEFAULT_MINT_DELAY, MINT_LIMIT, SUPPLY, upgradeFeeUsd } from './cards.mjs';

function sample(label, range) {
  for (let attempt = 0; attempt < 256; attempt++) {
    const proofId = createHash('sha256').update('studio-occupancy-v1:' + label + ':' + attempt).digest('hex');
    const ticket = uniformCandidate(proofId, range);
    if (ticket !== null) return { ticket, proofId };
  }
  throw Error('Synthetic sample exhausted');
}

// The same wallet cohort returns for all ten launches. Each holder uses
// disjoint, same-Level pairs once per collection immediately after mint.
export function simulateOccupancy({ wallets, mints, participatePct }) {
  if (!Number.isInteger(mints) || mints < 1 || mints > SUPPLY
    || !Number.isInteger(wallets) || wallets < 1 || wallets > mints || wallets * MINT_LIMIT < mints
    || !Number.isInteger(participatePct) || participatePct < 0 || participatePct > 100) {
    throw Error('Invalid occupancy scenario');
  }
  const ledger = new CardLedger();
  let pairs = 0, eligiblePairs = 0, fees = 0n;
  const paidLamports = 10_000_000n;
  for (let month = 1; month <= 10; month++) {
    const id = 'drop-' + month;
    const at = month * 30 * 86400 + DEFAULT_MINT_DELAY;
    ledger.open({ id, priceLamports: paidLamports });
    ledger.launch({ id, eventId: id, successful: true, at: at - DEFAULT_MINT_DELAY });
    const unpaired = new Map();
    for (let i = 0; i < mints; i++) {
      const owner = 'wallet-' + (i % wallets);
      const assetId = id + '-' + i;
      const draw = sample(assetId, SUPPLY - i);
      draw.attributes = { model: 'Fixture', backdrop: 'Fixture', symbol: 'Fixture' };
      const { level } = ledger.mint({ id, assetId, owner, eventId: assetId, at, paidLamports, draw });
      const key = owner + '-' + level;
      if (level === 10) continue;
      if (!unpaired.has(key)) {
        unpaired.set(key, assetId);
        continue;
      }
      const primary = unpaired.get(key);
      unpaired.delete(key);
      eligiblePairs++;
      if (sample('opt-' + primary, 100).ticket >= participatePct) continue;
      const eventId = 'pair-' + primary;
      const paidUsd = upgradeFeeUsd(level);
      ledger.upgrade({
        eventId, owner, primary, secondary: assetId, primaryVersion: 1, secondaryVersion: 1,
        at, paidUsd, draw: sample(eventId, SUPPLY),
      });
      fees += paidUsd;
      pairs++;
    }
  }
  const active = ledger.activeCards(301 * 86400);
  return {
    wallets, mints, participatePct, eligiblePairs, pairs, feesUsd: fees.toString(),
    active: active.length, activeOwners: new Set(active.map(c => c.owner)).size,
    totalWeight: active.reduce((sum, c) => sum + c.level, 0),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cases = [{ mints: 1000, wallets: 100 }, { mints: 1000, wallets: 250 }, { mints: 500, wallets: 250 }];
  console.table(cases.flatMap(params => [0, 50, 100].map(participatePct =>
    simulateOccupancy({ ...params, participatePct }))));
}
