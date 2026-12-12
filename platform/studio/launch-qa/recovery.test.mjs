// Local action ledger only. Keep the same synthetic swap subject across tabs,
// RPC timeouts, expiry and reload. No wallet connector or validator.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SOL, RESERVES} from '../economics.mjs';
import {reviewBuy} from '../launch/protection.mjs';
import {decode58,encode58} from '../../server/base58.mjs';
import {createNodeCrypto} from '../../security/node-crypto.mjs';
import {openDatabase} from '../../storage/database.mjs';
import {createNodeAtomicDriver} from '../../storage/node/atomic-driver.mjs';
import {createIntent,expireAttempt,localGenesis,prepareAttempt,recordReceipt} from '../../transactions/intents.mjs';
import {recoveryReadOwner as owner,recoveryReadOther} from '../../transactions/recovery-read.fixtures.mjs';
import {createActionRecoveryReadRepository} from '../../transactions/recovery-reads.mjs';

async function setup(t) {
  const db = openDatabase(':memory:');
  t.after(()=>db.close());
  const activationMs = 1_800_000_000_000;
  const now = activationMs+89_900;
  const market = {poolId:'example',activationMs,observedMs:now,contextSlot:600,blockHeight:100,
    active:true,schedule:'target',dynamicFee:false,compoundingFeeBps:5000,
    tokenReserveUnits:RESERVES.liquidity,quoteReserveLamports:120n*SOL};
  const review = reviewBuy(market,{spendLamports:SOL,acknowledged:true,maxFeeBps:200,
    lastValidBlockHeight:101},now);
  const hash = data => createHash('sha256').update(data).digest();
  const limits = hash(JSON.stringify(review.limits,(_,v)=>typeof v==='bigint' ? v.toString() : v));
  const program = Buffer.alloc(32,2);
  const plan = {
    network:'solana-local',action:'swap',subject:'one-reviewed-buy',expiresMs:review.limits.expiresMs,
    maximumFeeUnits:'5000',minimumOutputUnits:String(review.limits.minimumUnits),signers:[owner],
    instructions:[{program:encode58(program),accounts:[],data:limits.toString('hex')}],
  };
  const open = (requestKey,changes={},at=now) => createIntent(db,{owner,requestKey,plan:{...plan,...changes}},at);
  const intent = open('tab-one');
  assert.equal(open('tab-two').id,intent.id);
  // An inert 32-byte digest replaces all chain instructions in this signed-out fixture.
  function attempt(index) {
    const block = Buffer.alloc(32,index+3);
    const message = Buffer.concat([Buffer.from([1,0,1,2]),decode58(owner,32),program,block,
      Buffer.from([1,1,0,32]),limits]);
    const messageHash = hash(message).toString('hex');
    const packet = {version:1,network:plan.network,attemptId:'local-swap-'+index,planHash:intent.planHash,
      genesisHash:localGenesis,messageBase64:message.toString('base64'),messageHash,lookupTables:[],
      lifetime:{kind:'recent-blockhash',blockhash:encode58(block),lastValidBlockHeight:101,
        contextSlot:market.contextSlot,observedAt:now}};
    const observation = {ok:true,genesisHash:localGenesis,messageHash,blockhash:packet.lifetime.blockhash,
      height:market.blockHeight,contextSlot:market.contextSlot,observedAt:now,lookupTables:[],
      feeUnits:'5000',outputUnits:String(review.quote.expectedUnits),ref:'swap-qa-'+index};
    return {intentId:intent.id,packet,observation};
  }
  const read = async (at,wallet=owner) => {
    // Rebuild the repository on every read as on a reload.
    const repo = createActionRecoveryReadRepository(createNodeAtomicDriver(db),{
      crypto:createNodeCrypto(),clock:{nowMs:()=>at},
    });
    return repo.readRecovery({kind:'wallet',wallet},{intentId:intent.id});
  };
  return {db,review,market,intent,now,open,attempt,read,deadline:plan.expiresMs};
}

test('different packets racing for the same swap cannot create two outstanding attempts',async t=>{
  const {db,attempt,now,read,deadline,review,market,intent} = await setup(t);
  const race = await Promise.allSettled(Array.from({length:16},(_,i)=>prepareAttempt(db,attempt(i),now)));
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await read(now)).value.attemptCount,1);
  assert.equal(deadline-now,100);
  assert.throws(()=>review.recheck(market,deadline,true),/stale-quote/);
  assert.throws(()=>expireAttempt(db,{intentId:intent.id,currentBlockHeight:101}));
  expireAttempt(db,{intentId:intent.id,currentBlockHeight:102});
  const expired = (await read(deadline)).value;
  assert.equal(expired.replacementEligible,false);
  assert.equal(expired.nextLocalTransition,'none');
  await assert.rejects(prepareAttempt(db,attempt(17),deadline),/unavailable/);
});

test('lost response to a reviewed swap reconciles after quote and blockhash expiry without replacement',async t=>{
  for (const outcome of ['finalized','failed']) {
    const {db,attempt,now,read,deadline,review,market,intent,open} = await setup(t);
    const request = attempt(0);
    const {attemptId,messageHash} = request.packet;
    await prepareAttempt(db,request,now);
    assert.equal(review.recheck({...market,observedMs:now+60},now+60,true).executable,false);

    // As in recovery-read.fixtures.mjs, seed recorded local "submitted" labels
    // with inert bytes. No signing or submission takes place.
    const signature = encode58(Buffer.alloc(64,7));
    db.prepare("UPDATE tx_attempts SET state='submitted',signature=? WHERE id=?").run(signature,attemptId);
    db.prepare("UPDATE tx_intents SET state='submitted',revision=revision+1 WHERE id=?").run(intent.id);
    const event = (eventId,state) => ({attemptId,messageHash,signature,genesisHash:localGenesis,eventId,state});
    const delayed = event('timeout','unknown');
    assert.equal(recordReceipt(db,delayed).replayed,false);

    const late = deadline+60_000;
    assert.equal(open('reload',{},late).id,intent.id);
    assert.throws(()=>open('other-tab',{expiresMs:late+15_000},late),/conflict/);
    assert.throws(()=>expireAttempt(db,{intentId:intent.id,currentBlockHeight:250}));
    await assert.rejects(prepareAttempt(db,attempt(1),late),/unavailable/);
    assert.deepEqual(await read(late,recoveryReadOther),{kind:'not-found'});
    const pending = (await read(late)).value;
    assert.equal(pending.action,'swap');
    assert.equal(pending.state,'unknown');
    assert.equal(pending.replacementEligible,false);
    assert.equal(pending.nextLocalTransition,'reconcile-existing-attempt');
    assert.equal(pending.currentAttempt.messageHash,messageHash);
    assert.equal(recordReceipt(db,event('tentative','confirmed')).replayed,false);
    assert.equal(recordReceipt(db,event('rpc-timeout-again','unknown')).replayed,false);
    const last = event('resolution',outcome);
    assert.equal(recordReceipt(db,last).replayed,false);
    assert.equal(recordReceipt(db,last).replayed,true);
    assert.equal(recordReceipt(db,delayed).replayed,true);
    assert.throws(()=>recordReceipt(db,event('conflict','confirmed')),/transition/);
    const final = (await read(late+100)).value;
    assert.equal(final.state,outcome);
    assert.equal(final.attemptCount,1);
    assert.equal(final.receiptObservations.length,4);
    assert.equal(final.nextLocalTransition,'none');
    assert.equal(final.executable,false);
    assert.equal(final.financialExecution,false);
  }
});
