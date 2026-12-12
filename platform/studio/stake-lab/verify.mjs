// Test harness for the private VM pipe. State snapshots and timestamps are
// trusted inputs from that process. This is not a network receipt parser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createNodeCrypto } from '../../security/node-crypto.mjs';
import { encode58 } from '../../server/base58.mjs';
import { decodeMessage, messageBytes } from '../../transactions/packets.mjs';
import { RESERVES, SUPPLY, sum } from '../economics.mjs';
import { BurnJournal } from '../burn/verify.mjs';
import { openJournal } from '../rewards/journal.mjs';
import { scenario, stringify } from './scenario.mjs';

const tokenProgram = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const { keys, records } = JSON.parse(readFileSync(0, 'utf8'));
const { mint, founder, member, issuer, custodian, distributor } = keys;
const owners = { principal: custodian, rewards: distributor, founder, member, presale: issuer, other: issuer };
const initial = records[0].before;
const names = ['mint', ...Object.keys(owners)];
assert.equal(initial.mint.address, mint);
const identities = [...Object.values(keys), ...Object.keys(owners).map(k => initial[k].address), tokenProgram];
assert.equal(new Set(identities).size, identities.length);

function amounts(snapshot) {
  const balances = {};
  for (const role of names) {
    const { address, program, data } = snapshot[role];
    assert.equal(address, initial[role].address);
    assert.equal(program, tokenProgram);
    const raw = Buffer.from(data, 'base64'), baseline = Buffer.from(initial[role].data, 'base64');
    const offset = role === 'mint' ? 36 : 64;
    assert.equal(raw.length, role === 'mint' ? 82 : 165);
    assert.equal(raw.toString('base64'), data);
    if (role === 'mint') {
      assert.equal(raw.readUInt32LE(0) | raw.readUInt32LE(46), 0);
      assert.deepEqual([...raw.subarray(44, 46)], [9, 1]);
    } else {
      assert.equal(encode58(raw.subarray(0, 32)), mint);
      assert.equal(encode58(raw.subarray(32, 64)), owners[role]);
      assert.equal(raw[108], 1);
      assert.equal(raw.readUInt32LE(72) | raw.readUInt32LE(109) | raw.readUInt32LE(129), 0);
      assert.equal(raw.readBigUInt64LE(121), 0n);
    }
    balances[role] = raw.readBigUInt64LE(offset);
    baseline.writeBigUInt64LE(balances[role], offset);
    assert(raw.equals(baseline), 'Unexpected non-balance change');
  }
  assert.equal(sum(Object.keys(owners).map(role => balances[role])), balances.mint, 'Supply mismatch');
  return balances;
}

async function transfer(e, record) {
  const wallet = e.wallet === member ? 'member' : 'founder';
  const [from, to] = { credit: ['presale', wallet], stake: [wallet, 'principal'],
    unstake: ['principal', wallet], claimStake: ['rewards', wallet] }[e.kind];
  const authority = owners[from];
  const bytes = messageBytes(record.transaction), message = bytes.subarray(65);
  assert.equal(bytes[0], 1);
  assert(await createNodeCrypto().verifyEd25519({ publicKey: authority,
    signature: encode58(bytes.subarray(1, 65)), message }), 'Invalid transfer signature');
  const decoded = decodeMessage(message);
  assert.equal(decoded.version, 'legacy');
  assert.deepEqual(decoded.signers, [authority]);
  assert.equal(decoded.accounts.length, 5);
  assert.equal(decoded.instructions.length, 1);
  const [ix] = decoded.instructions;
  assert.equal(ix.program, tokenProgram);
  assert(!decoded.accounts.find(a => a.address === tokenProgram).writable);
  assert.deepEqual(ix.accounts.map(a => [a.address, a.writable]), [
    [initial[from].address, true], [mint, false], [initial[to].address, true], [authority, true],
  ]);
  const data = Buffer.from(ix.data, 'hex');
  assert.deepEqual([data.length, data[0], data[9]], [10, 12, 9]);
  assert.equal(data.readBigUInt64LE(1), e.amount, 'Amount mismatch');
  const expected = amounts(record.before);
  expected[from] -= e.amount;
  expected[to] += e.amount;
  assert.deepEqual(amounts(record.after), expected, 'Transfer delta mismatch');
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
    await transfer(e, record);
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
const bad = Buffer.from(receipt.transaction, 'base64');
bad[1] ^= 1;
await assert.rejects(transfer(sample, { ...receipt, transaction: bad.toString('base64') }), /Invalid transfer signature/);
await assert.rejects(transfer({ ...sample, amount: sample.amount + 1n }, receipt), /Amount mismatch/);
await assert.rejects(transfer(sample, { ...receipt, after: receipt.before }), /Transfer delta mismatch/);
console.log(stringify({ observed, recovered, paid: stake.paid, burned: stake.toBurn,
  retained: stake.roundingReserve, final: amounts(previous) }));
