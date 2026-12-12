// Explicit, isolated SDK probe. Run with node --no-addons --test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {candidates,steps,brackets} from './schedules.mjs';

test('exact linear pairs require both the duration and numerator difference to divide evenly',()=>{
  assert.deepEqual(steps,[1,2,3,5,6,9,10,15,18,30,45,90]);
  const exact = candidates().filter(c=>c.rates[0]===900_000_000 && c.rates[90]===10_000_000);
  assert.deepEqual(exact.map(c=>[c.periods,c.frequency]),[[1,90],[2,45],[5,18],[10,9]]);
  const sample = exact.at(-1).rates;
  assert.equal(sample[8],900_000_000);
  assert.equal(sample[9],811_000_000);
  assert.equal(sample[89],99_000_000);
  assert.equal(sample[90],10_000_000);
});

test('one-second variants bracket the target and remain flat after second 90',t=>{
  const rows = candidates();
  const perSecond = rows.filter(c=>c.frequency===1);
  assert.deepEqual(perSecond.map(c=>[c.name,c.rates[0],c.rates[90]]),[
    ['sdk-90',900_000_000,10_000_080],
    ['nearest-end',900_000_000,9_999_990],
    ['exact-end',899_999_920,10_000_000],
    ['exponential-90',900_000_000,10_065_079],
  ]);
  for (const {name,frequency,rates} of rows) {
    for (let second=1;second<=90;second++) {
      if (second%frequency) assert.equal(rates[second],rates[second-1]);
      else assert.ok(rates[second]<rates[second-1]);
    }
    for (const second of [91,3600,86_400,2_592_000]) assert.equal(rates[second],rates[90]);
    t.diagnostic([name,...[0,45,89,90,91].map(i=>rates[i])].join(' '));
  }
});

test('the adjacent exponential factors miss the exact endpoint in every period configuration',()=>{
  for (const {above,below} of brackets()) {
    assert.ok(above>10_000_000 && below<10_000_000);
  }
});

test('the three native options in the browser match every SDK sample',async()=>{
  const {previewBuy}=await import('../../launch/quote.mjs');
  const mapping={'exact-10':'nine-second','sdk-90':'sdk','exact-end':'exact-finish'};
  const rows=candidates().filter(c=>mapping[c.name]);
  assert.equal(rows.length,3);
  for(const row of rows) {
    for(const [time,rate] of Object.entries(row.rates)) {
      const q=previewBuy({spendLamports:1_000_000_000n,quoteReserveLamports:120_000_000_000n,
        elapsedSeconds:Number(time),schedule:mapping[row.name]});
      assert.equal(q.feeNumerator,BigInt(rate));
      assert.equal(q.feeDenominator,1_000_000_000n);
      assert.equal(q.feeLamports,BigInt(rate));
    }
  }
});
