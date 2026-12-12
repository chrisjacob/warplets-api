// Test-only bridge to the existing local intent and recovery ledger. Never
// creates a key, signs a packet, or calls a network.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {SOL, RESERVES} from '../economics.mjs';
import {reviewBuy} from './protection.mjs';
import {openDatabase} from '../../storage/database.mjs';
import {createNodeAtomicDriver} from '../../storage/node/atomic-driver.mjs';
import {createNodeCrypto} from '../../security/node-crypto.mjs';
import {decode58, encode58} from '../../server/base58.mjs';
import {bytesHash} from '../../transactions/packets.mjs';
import {
  createIntent, prepareAttempt, expireAttempt, localGenesis, recordReceipt,
} from '../../transactions/intents.mjs';
import {
  recoveryReadOwner, recoveryReadOther, recoveryReadFixture,
} from '../../transactions/recovery-read.fixtures.mjs';
import {createActionRecoveryReadRepository} from '../../transactions/recovery-reads.mjs';

const owner = recoveryReadOwner;
function recovery(db, intent, nowMs) {
  const repo = createActionRecoveryReadRepository(createNodeAtomicDriver(db), {
    crypto:createNodeCrypto(), clock:{nowMs:() => nowMs},
  });
  return wallet => repo.readRecovery({kind:'wallet', wallet}, {intentId:intent.id});
}

test('The same studio review creates one immutable lab intent and unsigned attempt across retries', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const now = 1_800_000_000_000;
  const pool = {poolId:'example', activationMs:now - 90_000, observedMs:now,
    contextSlot:170, blockHeight:100, active:true, schedule:'target', dynamicFee:false,
    compoundingFeeBps:5000, tokenReserveUnits:RESERVES.liquidity, quoteReserveLamports:120n * SOL};
  const review = reviewBuy(pool, {spendLamports:SOL, lastValidBlockHeight:110}, now);
  // Bind the complete simulated limits in one inert digest instead of a real
  // program instruction. The lab wire format is from recovery-read.fixtures.
  const marker = createHash('sha256').update(JSON.stringify(review.limits,
    (_key, value) => typeof value === 'bigint' ? value.toString() : value)).digest();
  const program = Buffer.alloc(32, 2);
  const plan = {
    network:'solana-local', action:'swap', subject:'studio-quote-fixture',
    expiresMs:review.limits.expiresMs, maximumFeeUnits:'5000', // network fee, separate from pool fee
    minimumOutputUnits:String(review.limits.minimumUnits), signers:[owner],
    instructions:[{program:encode58(program), accounts:[], data:marker.toString('hex')}],
  };
  const intent = createIntent(db, {owner, requestKey:'a', plan}, now);
  assert.equal(createIntent(db, {owner, requestKey:'b', plan}, now).id, intent.id);
  assert.throws(() => createIntent(db, {owner, requestKey:'a', plan:{...plan, minimumOutputUnits:'1'}}, now),
    /conflict/);
  const block = Buffer.alloc(32, 3);
  const wire = Buffer.concat([Buffer.from([1,0,1,2]), decode58(owner,32), program, block,
    Buffer.from([1,1,0,32]), marker]);
  const messageHash = await bytesHash(wire);
  const lifetime = {kind:'recent-blockhash', blockhash:encode58(block),
    lastValidBlockHeight:review.limits.lastValidBlockHeight, contextSlot:pool.contextSlot, observedAt:now};
  const packet = {version:1, network:plan.network, attemptId:'test-studio-swap',
    planHash:intent.planHash, genesisHash:localGenesis, messageBase64:wire.toString('base64'),
    messageHash, lookupTables:[], lifetime};
  const observation = {genesisHash:localGenesis, ok:true, messageHash, blockhash:lifetime.blockhash,
    height:pool.blockHeight, contextSlot:pool.contextSlot, observedAt:now, lookupTables:[], feeUnits:'5000',
    outputUnits:String(review.quote.expectedUnits), ref:'simulated'};
  const attempt = {intentId:intent.id, packet, observation};
  for (const patch of [{feeUnits:'5001'}, {outputUnits:String(review.limits.minimumUnits - 1n)}]) {
    await assert.rejects(prepareAttempt(db, {...attempt, observation:{...observation, ...patch}}, now),
      /bounds/);
  }
  const retries = await Promise.all(Array.from({length:20}, () => prepareAttempt(db, attempt, now)));
  assert.equal(retries.filter(result => !result.replayed).length, 1);
  const read = recovery(db, intent, now);
  assert.equal((await read(owner)).value.attemptCount, 1);
  assert.equal((await read(recoveryReadOther)).kind, 'not-found');
  assert.throws(() => expireAttempt(db, {intentId:intent.id, currentBlockHeight:110}));
  expireAttempt(db, {intentId:intent.id, currentBlockHeight:111});
  assert.equal((await read(owner)).value.nextLocalTransition, 'replace-expired-unsubmitted');
  await assert.rejects(prepareAttempt(db, attempt, now), /fresh blockhash/);
  await assert.rejects(prepareAttempt(db, attempt, plan.expiresMs), /unavailable/);
  assert.equal((await recovery(db, intent, plan.expiresMs)(owner)).value.replacementEligible, false);
});

test('Existing synthetic receipt recovery reconciles ambiguous outcomes without replacement or double finality', async t => {
  for (const state of ['failed', 'finalized']) {
    const db = openDatabase(':memory:');
    t.after(() => db.close());
    // Generic retained receipt fixture. No signature is generated or trusted.
    const f = await recoveryReadFixture(db, {state:'unknown'});
    const read = recovery(db, f.intent, f.plan.expiresMs + 1);
    const pending = (await read(owner)).value;
    assert.equal(pending.nextLocalTransition, 'reconcile-existing-attempt');
    assert.equal(pending.replacementEligible, false);
    assert.throws(() => expireAttempt(db, {intentId:f.intent.id, currentBlockHeight:111}));
    const {attemptId, messageHash} = f.packets[0];
    const event = {attemptId, messageHash, signature:f.signature,
      eventId:'recorded-final-result', genesisHash:localGenesis, state};
    assert.throws(() => recordReceipt(db, {...event, messageHash:'0'.repeat(64)}), /mismatch/);
    assert.equal(recordReceipt(db, event).replayed, false);
    assert.equal(recordReceipt(db, event).replayed, true);
    assert.throws(() => recordReceipt(db, {...event, state:'confirmed'}), /conflict/);
    const complete = (await read(owner)).value;
    assert.equal(complete.state, state);
    assert.equal(complete.executable, false);
    assert.equal(complete.nextLocalTransition, 'none');
    assert.equal(complete.receiptObservations.length, 2);
  }
});
