import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY, TOKEN, RESERVES, sum } from '../economics.mjs';
import { scenario, start } from './scenario.mjs';

const keys = { founder: 'A', member: 'B', mint: 'example' };
const events = scenario(keys);
const total = (kind, wallet) => sum(events.filter(e => e.kind === kind && e.wallet === wallet).map(e => e.amount));

test('Stake rehearsal pays the independently calculated calendar shares and burns just idle intervals', () => {
  // Calendar boundaries, integer floors and allocation fractions computed
  // without the pool index, budget or emission functions under test.
  const accrued = d => RESERVES.stake * d / 304n;
  const first = accrued(5n) - accrued(1n), second = accrued(9n) - accrued(5n);
  const sole = RESERVES.stake - accrued(11n);
  const founder = (5n * first + 8n * second) / 20n; // 100 / 400 then 100 / 250
  const member = (15n * first + 12n * second) / 20n + sole;
  assert.equal(total('claimStake', 'A'), founder);
  assert.equal(total('claimStake', 'B'), member);
  assert.equal(total('burn'), accrued(1n) + accrued(11n) - accrued(9n));
  assert.equal(RESERVES.stake - founder - member - total('burn'), 1n);
  assert.equal(events.at(-1).at, start + 305 * DAY);
});

test('One atom can exit in the same second and both wallets redeem all principal', () => {
  const changes = events.filter(e => e.kind === 'stake' || e.kind === 'unstake');
  assert.deepEqual(changes.slice(0, 2).map(e => [e.kind, e.amount, e.at]),
    [['stake', 1n, start + DAY], ['unstake', 1n, start + DAY]]);
  assert.equal(total('unstake', 'A'), 100n * TOKEN);
  assert.equal(total('unstake', 'B'), 400n * TOKEN + 1n);
  for (const wallet of ['A', 'B']) assert.equal(total('stake', wallet), total('unstake', wallet));
});
