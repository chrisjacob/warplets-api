// Compare the pinned time schedulers only. Neither price-based nor slot-based
// schedules can promise a fixed 90-second wall-clock duration.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import BN from 'bn.js';
import * as sdk from '@meteora-ag/cp-amm-sdk';

const {FeeTimeSchedulerLinear:linear, FeeTimeSchedulerExponential:exponential} = sdk.BaseFeeMode;
const first = 900_000_000, last = 10_000_000, seconds = 90;
export const steps = Array.from({length:seconds},(_,i)=>i+1).filter(n=>seconds%n === 0);
const standard = (n,mode=linear) => sdk.getFeeTimeSchedulerParams(9000,100,mode,n,seconds);
const rawLinear = (cliff,reduction) => ({data:Array.from(sdk.encodeFeeTimeSchedulerParams(
  new BN(cliff),seconds,new BN(1),new BN(reduction),linear,
))});

function describe(name,baseFee) {
  const {cliffFeeNumerator:c,numberOfPeriod:n,periodFrequency:f,reductionFactor:r,baseFeeMode:m} =
    sdk.decodeFeeTimeSchedulerParams(Buffer.from(baseFee.data));
  assert.ok(sdk.validateFeeTimeScheduler(n,f,r,c,m,1));
  assert.equal(n*f.toNumber(),seconds);
  const rate = t => sdk.getFeeTimeBaseFeeNumerator(c,n,f,r,m,new BN(t),new BN(0)).toNumber();
  const times = [...Array.from({length:91},(_,i)=>i),91,3600,86_400,2_592_000];
  return {name,baseFee,mode:m,periods:n,frequency:f.toNumber(),reduction:r.toNumber(),
    rates:Object.fromEntries(times.map(t=>[t,rate(t)]))};
}

export function candidates() {
  const exact = steps.filter(n=>(first-last)%n===0);
  return [
    ...exact.map(n=>describe('exact-'+n,standard(n))),
    describe('sdk-90',standard(90)),
    describe('nearest-end',rawLinear(first,9_888_889)),
    describe('exact-end',rawLinear(899_999_920,9_888_888)),
    describe('exponential-90',standard(90,exponential)),
  ];
}

// The exponential factor is an integer in basis points. Compare the two
// adjacent integers on either side of the target for every valid duration.
export function brackets() {
  return steps.map(n=>{
    const {reduction,rates} = describe('bracket',standard(n,exponential));
    const below = sdk.getFeeNumeratorOnExponentialFeeScheduler(new BN(first),new BN(reduction+1),n);
    return {n,reduction,above:rates[90],below:below.toNumber()};
  });
}

function edges() {
  // Keep only five sample times for the additional exponential settings.
  // The standard 90-period case already runs the full comparison above.
  const extra = [];
  for (const {n,reduction,above,below} of brackets()) {
    for (const factor of [reduction,reduction+1]) {
      if (n===90 && factor===reduction) continue;
      const data = sdk.encodeFeeTimeSchedulerParams(new BN(first),n,new BN(90/n),new BN(factor),exponential);
      const full = describe('edge-'+n+'-'+factor,{data:Array.from(data)});
      assert.equal(full.rates[90],factor===reduction ? above : below);
      const rates = Object.fromEntries([0,89,90,91,2_592_000].map(t=>[t,full.rates[t]]));
      extra.push({...full,rates,edge:true});
    }
  }
  return extra;
}

// Reuse only the ordinary initializer built by ../replay/packets.mjs. Round
// trip the IDL and change just the scheduler, leaving every account untouched.
export function variants(base64) {
  const coder = sdk.cpAmmCoder.instruction;
  const source = Buffer.from(base64,'base64');
  const {name,data} = coder.decode(source);
  assert.equal(name,'initialize_customizable_pool');
  assert.deepEqual(coder.encode(name,data),source);
  const fees = data.params.pool_fees;
  assert.deepEqual(fees.base_fee.data,standard(90).data);
  assert.equal(fees.compounding_fee_bps,5000);
  assert.equal(fees.dynamic_fee,null);
  return [...candidates(),...edges()].map(({baseFee,...result})=>{
    fees.base_fee = baseFee;
    const bytes = coder.encode(name,data);
    assert.deepEqual(coder.decode(bytes).data.params.pool_fees.base_fee.data,baseFee.data);
    return {...result,initializer:bytes.toString('base64')};
  });
}

if (import.meta.main) {
  const source = readFileSync(0,'ascii').trim();
  process.stdout.write(JSON.stringify(variants(source)));
}
