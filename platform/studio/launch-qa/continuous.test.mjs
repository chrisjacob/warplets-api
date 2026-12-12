// Independent local QA. Persist reserves across every fee step and check both
// buying and selling pressure. All clocks and consent outcomes are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL, RESERVES, SUPPLY} from '../economics.mjs';
import {reviewBuy} from '../launch/protection.mjs';
import {previewBuy} from '../launch/quote.mjs';

const activationMs = 1_800_000_000_000;
const pool = (schedule,second) => ({
  activationMs, observedMs:activationMs + 1000*second, active:true, contextSlot:1400,
  blockHeight:200, poolId:'continuous', dynamicFee:false, compoundingFeeBps:5000,
  tokenReserveUnits:RESERVES.liquidity, quoteReserveLamports:120n*SOL, schedule,
});
const order = (second,schedule) => ({
  spendLamports:SOL, lastValidBlockHeight:2000,
  maxFeeBps:second < 90 ? 9000 : schedule === 'sdk' ? 101 : 100,
  acknowledged:second < 90 || schedule === 'sdk',
});
const ceil = (a,b) => (a+b-1n)/b;

// An independent integer calculation. The quote reserve excludes protocol and
// unclaimed fees. A competing seller pays on gross SOL output, buyers on input.
function fill(state,input,buy) {
  const t = BigInt(Math.min(90,Math.floor((state.observedMs-activationMs)/1000)));
  const a = state.tokenReserveUnits, b = state.quoteReserveLamports;
  const gross = buy ? input : b*input/(a+input);
  const fee = state.schedule === 'sdk' ? ceil(gross*(900_000_000n-t*9_888_888n),SOL)
    : ceil(gross*((90n-t)*90n+t),9000n);
  const net = gross-fee;
  const out = buy ? a*net/(b+net) : net;
  const compound = (fee-fee/5n)/2n;
  const nextA = a+(buy ? -out : input), nextB = b+(buy ? net : -gross)+compound;
  assert.ok(out > 0n && nextA <= SUPPLY && nextA*nextB >= a*b);
  return {out,fee,tokenReserveUnits:nextA,quoteReserveLamports:nextB};
}

test('two continuous 91-second markets survive alternating buy and sell pressure', t => {
  for (const schedule of ['target','sdk']) {
    const state = pool(schedule,0);
    let executions = 0, adverse = 0, stale = 0, favorable = 0;
    const advance = (observedMs,trade) => {
      assert.ok(observedMs >= state.observedMs);
      state.observedMs = observedMs;
      state.contextSlot++;
      if (trade) {
        state.tokenReserveUnits = trade.tokenReserveUnits;
        state.quoteReserveLamports = trade.quoteReserveLamports;
      }
    };
    const land = review => {
      const actual = fill(state,SOL,true);
      const checked = review.recheck(state,state.observedMs,true);
      assert.equal(checked.executable,false);
      assert.equal(checked.feeLamports,actual.fee);
      assert.equal(checked.expectedUnits,actual.out);
      assert.ok(checked.expectedUnits >= review.limits.minimumUnits);
      assert.equal(checked.minimumUnits,review.limits.minimumUnits);
      advance(state.observedMs,actual);
      executions++;
    };
    for (let second=0;second<=90;second++) {
      const start = activationMs+second*1000;
      advance(start);
      state.blockHeight++;
      const request = order(second,schedule);
      const bid = () => reviewBuy(state,request,state.observedMs);
      const early = bid(), delayed = bid();
      advance(start+20);
      early.recheck(state,state.observedMs,true);
      delayed.recheck(state,state.observedMs,true);
      advance(start+40);
      land(early);
      // A third buyer trades before the delayed request. The original minimum
      // must stand, even if the new spot price is attractive after a later sale.
      advance(start+120,fill(state,state.quoteReserveLamports/25n,true));
      const before = {...state};
      assert.ok(fill(state,SOL,true).out < delayed.limits.minimumUnits);
      assert.throws(()=>delayed.recheck(state,state.observedMs,true),/minimum-output/);
      assert.deepEqual(state,before);
      adverse++;
      const fresh = bid();
      advance(start+350,fill(state,state.tokenReserveUnits/50n,false));
      assert.throws(()=>delayed.recheck(state,state.observedMs,true),/review-closed/);
      assert.ok(fill(state,SOL,true).out > fresh.quote.expectedUnits);
      favorable++;
      advance(start+550);
      land(fresh);
      advance(start+980);
      const slow = bid();
      // The wallet completes at the exact fee boundary, or at the 15s TTL
      // of the last quote. The fee may improve. Consent still expires.
      advance(second === 90 ? start+15_980 : start+1000);
      assert.throws(()=>slow.recheck(state,state.observedMs,true),/stale-quote/);
      stale++;
    }
    assert.deepEqual({executions,adverse,stale,favorable},{executions:182,adverse:91,stale:91,favorable:91});
    t.diagnostic(schedule+' final token atoms '+state.tokenReserveUnits+', SOL reserve lamports '+state.quoteReserveLamports);
  }
});

test('minimum output succeeds at equality and fails one token atom below on every fee step', () => {
  for (const schedule of ['target','sdk']) for (let second=0;second<=90;second++) {
    const state = pool(schedule,second);
    const make = () => reviewBuy(state,order(second,schedule),state.observedMs);
    const accepted = make(), rejected = make();
    const {minimumUnits,netLamports} = accepted.quote;
    const reserve = ceil(minimumUnits*(state.quoteReserveLamports+netLamports),netLamports);
    const changed = {...state,contextSlot:1401,tokenReserveUnits:reserve};
    assert.equal(accepted.recheck(changed,state.observedMs,true).expectedUnits,minimumUnits);
    changed.tokenReserveUnits--;
    assert.equal(fill(changed,SOL,true).out,minimumUnits-1n);
    assert.throws(()=>rejected.recheck(changed,state.observedMs,true),/minimum-output/);
  }
});

test('exact normal and high fee caps cover rounded lamport debits, including tiny spends', () => {
  for (const [schedule,second,amount,fee] of [
    ['target',90,2n,1n],['target',90,101n,2n],['target',0,11n,10n],['sdk',90,SOL,10_000_080n],
  ]) {
    const market = pool(schedule,second);
    const options = {...order(second,'target'),spendLamports:amount};
    const display = previewBuy({...market,...options,elapsedSeconds:second});
    assert.equal(display.feeLamports,fee);
    assert.ok(fee*10_000n > amount*BigInt(options.maxFeeBps));
    assert.throws(()=>reviewBuy(market,options,market.observedMs),/fee-ceiling/);
  }
});

test('RPC evidence cannot roll back the post-consent view or refresh the quote lifetime', () => {
  const market = pool('target',90);
  const start = market.observedMs;
  const next = {...market,contextSlot:1405,blockHeight:202,observedMs:start+14000};
  for (const [patch,now,error] of [
    [{contextSlot:1404},start+14001,/regressed/],
    [{observedMs:start+13000},start+14001,/regressed/],
    [{blockHeight:201},start+14001,/regressed/],
    [{quoteReserveLamports:110n*SOL},start+14001,/conflicting-slot/],
    [{observedMs:start+14999},start+15000,/stale-quote/],
    [{contextSlot:1406,blockHeight:203},start+14999,/expired-blockhash/],
  ]) {
    const review = reviewBuy(market,{...order(90,'target'),lastValidBlockHeight:202},start);
    const receipt = review.recheck(next,next.observedMs,true);
    assert.equal(receipt.quoteAgeMs,14000);
    assert.throws(()=>review.recheck({...next,...patch},now,true),error);
    assert.throws(()=>review.recheck(next,start+14999,true),/review-closed/);
  }
});
