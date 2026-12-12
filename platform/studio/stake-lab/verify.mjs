// Test harness for the private VM pipe. State snapshots and timestamps are
// trusted inputs from that process. This is not a network receipt parser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { encode58 } from '../../server/base58.mjs';
import { messageBytes } from '../../transactions/packets.mjs';
import { RESERVES, SUPPLY, sum } from '../economics.mjs';
import { BurnJournal } from '../burn/verify.mjs';
import { openJournal } from '../rewards/journal.mjs';
import { scenario, stringify } from './scenario.mjs';
import { readClassicAccount, tokenProgram, verifyRecipientPaidTransfer, verifyTransfer } from './movement.mjs';

const { keys, records } = JSON.parse(readFileSync(0, 'utf8'));
const { mint, founder, member, issuer, custodian, distributor } = keys;
const owners = { principal: custodian, rewards: distributor, founder, member, presale: issuer, other: issuer };
const initial = records[0].before;
const names = ['mint', ...Object.keys(owners)];
assert.equal(initial.mint.address, mint);
const identities = [...Object.values(keys), ...Object.keys(owners).map(k => initial[k].address), tokenProgram];
assert.equal(new Set(identities).size, identities.length);

const account = (snapshot, role) => readClassicAccount(snapshot[role], initial[role].address, mint, owners[role]);
const baseline = Object.fromEntries(names.map(role => [role, account(initial, role).bytes]));
function amounts(snapshot) {
  const balances = {};
  for (const role of names) {
    const { amount, bytes } = account(snapshot, role);
    balances[role] = amount;
    assert(bytes.equals(baseline[role]), 'Unexpected non-balance change');
  }
  assert.equal(sum(Object.keys(owners).map(role => balances[role])), balances.mint, 'Supply mismatch');
  return balances;
}

async function transfer(e, record) {
  const wallet = e.wallet === member ? 'member' : 'founder';
  const [from, to] = { credit: ['presale', wallet], stake: [wallet, 'principal'],
    unstake: ['principal', wallet], claimStake: ['rewards', wallet] }[e.kind];
  const plan = { mint, authority: owners[from], recipient: owners[to], amount: e.amount,
    source: initial[from].address, destination: initial[to].address };
  const cut = snapshot => ({ mint: snapshot.mint, source: snapshot[from], destination: snapshot[to] });
  const verify = ['unstake', 'claimStake'].includes(e.kind) ? verifyRecipientPaidTransfer : verifyTransfer;
  const signature = verify(plan, { transaction: record.transaction,
    before: cut(record.before), after: cut(record.after) });
  const expected = amounts(record.before);
  expected[from] -= e.amount;
  expected[to] += e.amount;
  assert.deepEqual(amounts(record.after), expected, 'Transfer delta mismatch');
  return signature;
}

const db = new DatabaseSync(':memory:'), burns = new BurnJournal();
let journal = openJournal(db, { founder }), recovered = false;
function apply(e) {
  if (!recovered && e.kind === 'claimStake') {
    // The VM already paid. Interrupt the journal write, reopen at the prior
    // checkpoint, then project that same receipt without another VM transfer.
    const { head } = journal.checkpoint();
    db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON studio_rewards BEGIN SELECT RAISE(ABORT,'interrupted'); END");
    assert.throws(() => journal.append([e]), /interrupted/);
    assert.throws(() => journal.checkpoint(), /Reopen/);
    db.exec('DROP TRIGGER interrupt');
    journal = openJournal(db, { founder, expectedHead: head });
    recovered = true;
  }
  const result = journal.append([e]);
  assert.deepEqual(journal.append([e]), result);
}

function burn(e, record) {
  const { slot, transaction } = record;
  const plan = { id: e.eventId, category: 'stake', amount: e.amount, minSlot: e.slot,
    authority: distributor, source: initial.rewards.address, mint, decimals: 9 };
  const cut = snapshot => ({ source: snapshot.rewards, mint: snapshot.mint });
  const evidence = { slot, transaction, network: 'local-litesvm', simulatedFinality: 'finalized', err: null,
    before: cut(record.before), after: cut(record.after) };
  const receipt = burns.record(plan, evidence);
  assert.equal(burns.record(plan, evidence), receipt);
  assert.throws(() => burns.record({ ...plan, id: 'duplicate' }, evidence), /signature already credited/);
  const expected = amounts(record.before);
  expected.rewards -= e.amount;
  expected.mint -= e.amount;
  assert.deepEqual(amounts(record.after), expected);
}

let previous = initial, observed = 0, credits = 0n;
const signatures = new Set();
const events = scenario(keys);
function reconcile(snapshot, at) {
  const { stake } = journal.audit(mint, at), burned = burns.total('stake', mint);
  assert(burned <= stake.toBurn);
  assert.deepEqual(amounts(snapshot), {
    mint: SUPPLY - burned, principal: stake.weight,
    rewards: stake.future + stake.claimable + stake.roundingReserve + stake.toBurn - burned,
    founder: journal.stakeBalance(mint, founder, at).liquid, member: journal.stakeBalance(mint, member, at).liquid,
    presale: RESERVES.presale - credits, other: RESERVES.cards + RESERVES.earn + RESERVES.liquidity,
  });
}

for (const e of events) {
  if (e.amount === undefined) {
    apply(e);
    continue;
  }
  const record = records[observed++];
  assert.deepEqual([record.slot, record.at], [e.slot, e.at]);
  assert.deepEqual(record.before, previous);
  reconcile(record.before, e.at);
  const sig = encode58(messageBytes(record.transaction).subarray(1, 65));
  assert(!signatures.has(sig));
  signatures.add(sig);
  if (e.kind === 'burn') {
    burn(e, record);
  } else {
    assert.equal(await transfer(e, record), sig);
    if (e.kind === 'credit') credits += e.amount;
    apply(e);
  }
  previous = record.after;
  reconcile(previous, e.at);
}
assert.equal(observed, records.length);
assert(recovered);
const { stake } = journal.audit(mint, events.at(-1).at);
assert.equal(stake.paid + stake.toBurn + stake.roundingReserve, RESERVES.stake);
assert.equal(stake.weight + stake.future + stake.claimable, 0n);
assert.equal(stake.toBurn, burns.total('stake', mint));
db.close();

// Recheck a signed transfer against a corrupted packet, a different payout
// obligation, and a second observation reporting no movement.
const sample = events.find(e => e.kind === 'claimStake');
const receipt = records.find(r => r.slot === sample.slot);
for (const index of [1,65]) {
  const bad = Buffer.from(receipt.transaction, 'base64');
  bad[index] ^= 1;
  await assert.rejects(transfer(sample, { ...receipt, transaction: bad.toString('base64') }), /Invalid transfer signature/);
}
await assert.rejects(transfer({ ...sample, amount: sample.amount + 1n }, receipt), /Amount mismatch/);
await assert.rejects(transfer(sample, { ...receipt, after: receipt.before }), /Transfer delta mismatch/);
console.log(stringify({ observed, recovered, paid: stake.paid, burned: stake.toBurn,
  retained: stake.roundingReserve, final: amounts(previous) }));
