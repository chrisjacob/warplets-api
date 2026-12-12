import test from 'node:test';
import assert from 'node:assert/strict';
import { SOL } from '../economics.mjs';
import { previewBuy } from './quote.mjs';
import { rehearseBuy } from './rehearse.mjs';

const q=(elapsedSeconds=90,schedule='target',spendLamports=SOL)=>previewBuy({
  quoteReserveLamports:120n*SOL,spendLamports,elapsedSeconds,schedule,
});

test('approval, blockhash, age, changed price and unknown execution are independent',()=>{
  const quote=q();
  assert.deepEqual(rehearseBuy(quote,'short'),{simulation:true,executable:false,delayMs:500,
    expiryMs:15000,status:'within-limits',expectedUnits:quote.expectedUnits});
  const expected={competition:'minimum-output',decline:'no-wallet-consent',unknown:'unconfirmed',
    expired:'expired-blockhash',congestion:'stale-quote'};
  for (const [scenario,reason] of Object.entries(expected)) {
    const result=rehearseBuy(quote,scenario);
    assert.equal(result.status,reason);
    assert.equal(result.executable,false);
    assert.equal(result.expectedUnits,null);
  }
  assert.throws(()=>rehearseBuy(quote,'send'));
});

test('a late response after simulated send cannot become a stopped trade at expiry',()=>{
  for (const second of [0,1,48,89,90]) {
    const quote=q(second);
    assert.equal(rehearseBuy(quote,'congestion',true).status,'stale-quote');
    const pending=rehearseBuy(quote,'pending',true);
    assert.equal(pending.status,'unconfirmed-after-expiry');
    assert.equal(pending.delayMs,16000);
    assert.ok(pending.expiryMs<pending.delayMs);
    assert.equal(pending.expectedUnits,null);
    assert.equal(pending.executable,false);
  }
  assert.equal(rehearseBuy(q(0),'pending').status,'acknowledgement-required');
  assert.equal(rehearseBuy(q(90,'sdk'),'pending').status,'fee-ceiling');
});

test('only acknowledged high fees use the early ceiling and the permanent 1% cap is exact',()=>{
  assert.equal(rehearseBuy(q(89),'short').status,'acknowledgement-required');
  assert.equal(rehearseBuy(q(89),'short',true).status,'within-limits');
  assert.equal(rehearseBuy(q(89),'wallet',true).status,'stale-quote');
  assert.equal(rehearseBuy(q(90,'sdk'),'short',true).status,'fee-ceiling');
  assert.equal(rehearseBuy(q(90,'target',2n),'short',true).status,'fee-ceiling');
  assert.equal(rehearseBuy(q(90,'exact-finish'),'short').status,'within-limits');
});

test('review expires at the next native step or at 15s in normal trading',()=>{
  for (let t=0;t<=90;t++) {
    const quote=q(t,'nine-second');
    const ms=t===90?15000:(9-t%9)*1000;
    const result=rehearseBuy(quote,'wallet',true);
    assert.equal(result.expiryMs,ms);
    assert.equal(result.status,ms<=3000?'stale-quote':'within-limits');
    assert.equal(quote.feeLamports,900_000_000n-89_000_000n*BigInt(Math.floor(t/9)));
    assert.equal(q(t,'exact-finish').feeLamports,899_999_920n-9_888_888n*BigInt(t));
  }
});
