// Measure only the local algorithm. No compute, rent or cluster estimate.
import {performance} from 'node:perf_hooks';
import assert from 'node:assert/strict';
import {RESERVES,DAY,SOL} from '../economics.mjs';
import {samplePolicy,certificate,poolFixture} from './exercise.mjs';
import {batchLimit,rehearseEscrow} from './model.mjs';

for(const count of [40,100,10_000,100_000]) {
  const lab=rehearseEscrow({...samplePolicy,founding:true,noticeAt:samplePolicy.opensAt+3*DAY});
  const book=lab.public;
  const mark=performance.now();
  const id=i=>'w'+String(i).padStart(6,'0');
  let expected=0n;
  for(let i=count-1;i>=0;i--) {
    const amount=i<10?100n*SOL:SOL+BigInt(i%89);
    const buyer=lab.admit(id(i));
    buyer.deposit(0,amount);
    // Include fully withdrawn positions without changing the 40-wallet control.
    if(i>=40&&i%29===0)buyer.withdraw(1,amount);
    else expected+=amount;
  }
  lab.advance(book.policy.noticeAt);
  const frozen=lab.earlyClose();
  assert.equal(frozen.principal,expected);
  assert.equal(frozen.positions,count);
  const close=performance.now();
  const offer=certificate(book);
  const checkpoint=performance.now();
  const cursor=book.proposeCheck(offer);
  let offset=0,pages=0;
  while(offset<count) {
    const step=cursor.step(offset,batchLimit);
    assert.equal(step.next,Math.min(count,offset+batchLimit));
    offset=step.next;
    pages++;
  }
  const checked=performance.now();
  assert.equal(book.summary().phase,'ready');
  assert.equal(book.summary().held,expected);
  lab.atomicOpen(poolFixture(book));
  lab.advance(book.policy.noticeAt+30*DAY);
  let quote=0n,tokens=0n;
  for(let i=0;i<count;i++) {
    const paid=book.collect(id(i));
    quote+=paid.quote;
    tokens+=paid.tokens;
  }
  const done=performance.now();
  const final=book.summary();
  assert.equal(final.held,0n);
  assert.equal(final.distributed,tokens);
  assert.equal(tokens,RESERVES.presale);
  assert.equal(final.paidToPool+quote,expected);
  assert.equal(final.returned,quote);
  const ms=value=>Number(value.toFixed(2));
  console.log(JSON.stringify({positions:count,qualified:frozen.qualified,pages,
    acceptedLamports:String(final.paidToPool),unpaidLamports:String(final.held),
    fundingAndCloseMs:ms(close-mark),proposeMs:ms(checkpoint-close),verifyMs:ms(checked-checkpoint),
    collectMs:ms(done-checked),executable:false}));
}
