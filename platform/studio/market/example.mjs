import { encode58 } from '../../server/base58.mjs';
import { marketView } from './market.mjs';

// A fixed synthetic collection, never a known marketplace, owner or launch.
export function marketExample(status) {
  const label = i => encode58(new Uint8Array(32).fill(i));
  const collection = label(19);
  const observedAt = Date.parse('2028-03-03T15:00:00Z') / 1000;
  const shared = { chain: 'solana', collection, slot: 23 };
  const issued = [1, 2, 4, 1, 1, 3, 1, 2].map((level, i) => ({ asset: label(30 + i), level }));
  const review = { ...shared, mode: 'fixture', evidence: 'synthetic', issued, links: [] };
  const assets = issued.map(({ asset }, i) => ({
    id: asset, interface: 'MplCoreAsset', burnt: false, compression: { compressed: false },
    ownership: { owner: label(40 + i), ownership_model: 'single', frozen: false },
    grouping: [{ group_key: 'collection', group_value: collection }],
  }));
  const order = (i, lamports) => ({ venue: 'fixture', orderId: 'demo-' + i, public: true, active: true,
    currency: 'SOL', asset: assets[i].id, seller: assets[i].ownership.owner, lamports, expiresAt: observedAt + 3600 });
  const listings = { complete: true, slot: shared.slot, observedAt, venues: ['fixture'],
    orders: [order(0, '20000000'), order(2, '35000000')] };
  const observation = { ...shared, assets, listings, observedAt, complete: status === 'fresh' || status === 'stale' };
  return marketView({ review, observation, asset: assets[2].id, now: observedAt + (status === 'stale' ? 660 : 60) });
}
