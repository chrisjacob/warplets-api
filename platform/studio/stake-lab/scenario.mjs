// One synthetic 304-day campaign. The verifier independently reconstructs this
// plan using the public keys and checks each transfer against actual VM state.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RewardBook } from '../rewards/book.mjs';
import { DAY, TOKEN, emissionEnd } from '../economics.mjs';

export const start = Date.parse('2027-01-01T00:00:00Z') / 1000;
export function scenario({ mint, founder, member }) {
  const book = new RewardBook({ founder }), events = [];
  const day = n => start + n * DAY;
  const balance = (wallet, at) => book.stakeBalance(mint, wallet, at);
  const next = (kind, at, fields) => {
    const slot = events.length + 1;
    return { kind, at, slot, order: 0, eventId: 'step-' + slot, ...fields };
  };
  function append(event) {
    if (event.kind !== 'burn') book.apply(event);
    events.push(event);
  }
  const action = (kind, at, wallet, amount, fields) => append(next(kind, at, { meme: mint, wallet, amount, ...fields }));
  const settle = (at, wallet) => action('claimStake', at, wallet, balance(wallet, at).claimable);
  let burned = 0n;
  function burn(at) {
    const due = book.audit(mint, at).stake.toBurn;
    assert(due > burned);
    append(next('burn', at, { amount: due - burned }));
    burned = due;
  }

  const priceLamports = 10_000_000n;
  append(next('open', start - 1, { id: mint, founding: true, opensAt: start - 1, priceLamports }));
  append(next('mint', start - 1, { id: mint, assetId: 'card', owner: member, paidLamports: priceLamports,
    draw: { proofId: 'a'.repeat(64), ticket: 500, attributes: { model: 'A', backdrop: 'B', symbol: 'C' } } }));
  append(next('launch', start, { id: mint, successful: true }));
  assert.equal(book.card('card').level, 2);

  burn(day(1));
  for (const [wallet, units] of [[founder, 100n], [member, 300n]]) {
    action('credit', day(1), wallet, units * TOKEN, { evidence: 'credit-' + wallet, source: 'claimed-presale' });
  }
  action('stake', day(1), member, 1n);
  action('unstake', day(1), member, 1n);
  action('stake', day(1), founder, 100n * TOKEN);
  action('stake', day(1), member, 300n * TOKEN);
  // A Card and founder status have no effect on these pro-rata weights.
  const gap = balance(member, day(5)).earned - 3n * balance(founder, day(5)).earned;
  assert(gap >= 0n && gap < 3n);
  // Vault balances are sufficient for these invalid actions. Entitlements are not.
  const rejected = (kind, at, amount, error) => assert.throws(() =>
    book.apply(next(kind, at, { meme: mint, wallet: founder, amount })), error);
  rejected('unstake', day(5), 100n * TOKEN + 1n, /Insufficient stake/);
  action('unstake', day(5), member, 150n * TOKEN);
  action('claimStake', day(5), member, balance(member, day(5)).claimable / 2n);
  action('unstake', day(9), member, 150n * TOKEN);
  action('unstake', day(9), founder, 100n * TOKEN);
  settle(day(9), founder);
  rejected('claimStake', day(9), events.at(-1).amount, /Insufficient claimable/);
  const owed = balance(member, day(9)).claimable;
  burn(day(11));
  assert.equal(balance(member, day(11)).claimable, owed);
  settle(day(11), member);
  action('stake', day(11), member, 100n * TOKEN);
  action('claimStake', day(11) + 1, member, 1n);
  const end = emissionEnd(start);
  rejected('stake', end, 1n, /campaign complete/);
  action('unstake', end + DAY, member, 100n * TOKEN);
  settle(end + DAY, member);
  return events;
}

export const stringify = data => JSON.stringify(data, (_, v) => typeof v === 'bigint' ? String(v) : v);
if (import.meta.main) {
  const keys = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(stringify(scenario(keys).filter(e => e.amount !== undefined)));
}
