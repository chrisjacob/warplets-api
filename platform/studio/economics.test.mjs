import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY, SOL, SUPPLY, TOKEN, RESERVES, sum, linear, vested, emissionEnd, budget, emitted} from './economics.mjs';
import {openingTerms, maximumRaise, settle, TOKEN_CAP} from './presale.mjs';

const usd = SOL / 100n;
const terms = openingTerms(100_000_000n, 100);
function group(...pairs) {
  return pairs.flatMap(([count,dollars]) => Array(count).fill(BigInt(dollars)*usd))
    .map((committed,i) => ({wallet:'w'+i, committed, eligible:true}));
}

function verify(entries, terms) {
  const sale = settle(entries,terms);
  assert.equal(sale.funded,sale.refund+sale.accepted);
  assert.equal(sale.lpQuote,sale.accepted);
  assert.equal(sale.lpTokens,sale.success ? RESERVES.liquidity : 0n);
  assert.equal(sale.executable,false);
  assert.deepEqual(settle(entries.slice().reverse(),terms),sale);
  assert.equal(sum(sale.allocations.map(a => a.tokens)),sale.success ? RESERVES.presale : 0n);
  for (const a of sale.allocations) {
    assert.ok(a.accepted >= 0n && a.accepted <= a.committed && a.accepted*40n <= sale.accepted);
    assert.equal(a.accepted+a.refund,a.committed);
    assert.ok(a.tokens >= 0n && a.tokens <= TOKEN_CAP);
    const error = a.tokens*sale.accepted - a.accepted*RESERVES.presale;
    assert.ok(sale.success ? error > -sale.accepted && error < sale.accepted : error===0n);
  }
  return sale;
}

test('supply, lower bounds round up and upper bounds round down at the locked opening reference', () => {
  assert.equal(sum(Object.values(RESERVES)),SUPPLY);
  assert.equal(TOKEN_CAP,10_000_000n*TOKEN);
  const t = openingTerms(113_123_456n, 1);
  for (const [field,target] of [['minCommit',10],['maxCommit',10000],['minRaise',4000],['maxRaise',40000]]) {
    const delta = t[field]*t.usdMicrosPerSol - BigInt(target)*SOL*1_000_000n;
    assert.ok(field.startsWith('min') ? delta >= 0n && delta < t.usdMicrosPerSol : delta <= 0n && delta > -t.usdMicrosPerSol);
  }
  assert.throws(() => openingTerms(0n,0));
  assert.throws(() => openingTerms(100,0));
  assert.throws(() => openingTerms(1n,-1));
});

for (const [groups,expected] of [
  [[[40,100]],4000], [[[100,100]],10000], [[[40,1000]],40000],
  [[[10,10000],[90,100]],12000], [[[39,10000]],0], [[[39,10000],[1,100]],4000],
  [[[39,10000],[1,99]],0], [[[400,10]],4000], [[[4000,10000]],40000],
]) test('approved capped settlement '+JSON.stringify(groups), () => {
  const s=verify(group(...groups),terms);
  assert.equal(s.accepted,BigInt(expected)*usd);
  assert.equal(s.success,expected>0);
  assert.equal(s.markedPool,2n*s.accepted);
  assert.equal(s.fdvNumerator/s.fdvDenominator,5n*s.accepted/2n);
});

test('cap then proportionally scale smaller commitments, including sub-$10 acceptances', () => {
  const s=verify(group([10,10000],[100,500],[100,250],[1,10]),terms);
  assert.equal(s.accepted,40000n*usd);
  const a=s.allocations.find(a=>a.wallet==='w10');
  const b=s.allocations.find(a=>a.wallet==='w110');
  assert.equal(s.allocations[0].accepted,1000n*usd);
  assert.ok(a.accepted >= b.accepted*2n-1n && a.accepted <= b.accepted*2n+1n);
  assert.ok(s.allocations.find(a=>a.wallet==='w210').accepted < terms.minCommit);
});

test('one aggregate per wallet and no settlement with missing evidence, bad limits or 39 valid participants', () => {
  const rows=group([40,500]);
  assert.throws(()=>settle([...rows,rows[0]],terms),/duplicate/);
  for(const amount of [1n,-1n,terms.maxCommit+1n,Infinity]) assert.throws(()=>settle([{...rows[0],committed:amount}],terms));
  assert.throws(()=>settle([{...rows[0],eligible:null}],terms),/eligibility/);
  rows[0].eligible=false;
  assert.equal(verify(rows,terms).qualifying,39);
  assert.equal(verify(rows,terms).refund,20000n*usd);
  rows[0].committed=0n;
  assert.equal(verify(rows,terms).success,false);
});

let seed=9821;
const random=n => (seed=(seed*48271)%2147483647)%n;
test('integer feasibility agrees with exhaustive search even across discontinuous remainders', () => {
  for(let trial=0;trial<600;trial++) {
    const amounts=Array.from({length:37+random(35)},()=>BigInt(random(21)));
    const ceiling=BigInt(random(400));
    let expected=ceiling;
    for(; expected>0n; expected--) {
      const q=expected/40n;
      if(sum(amounts.map(c=>c<q?c:q))>=expected) break;
    }
    assert.equal(maximumRaise(amounts,ceiling),expected);
  }
  assert.equal(maximumRaise(Array(40).fill(100n),3999n),3960n);
  assert.equal(maximumRaise(Array(41).fill(100n),3999n),3999n);
});

test('randomized exact dust and deterministic ties under varying SOL references', () => {
  for(let i=0;i<180;i++) {
    const t=openingTerms(BigInt(1+random(700_000_000)),0);
    const entries=Array.from({length:40+random(100)},(_,j)=>({wallet:'w'+j,eligible:true,
      committed:t.minCommit+(t.maxCommit-t.minCommit)*BigInt(random(100000))/100000n}));
    verify(entries,t);
  }
});

const utc=s=>Date.parse(s+'Z')/1000;
test('vesting at launch, midstream and instant of completion. Invalid timestamps rejected', () => {
  assert.equal(vested(17n,100,99),0n);
  assert.equal(vested(17n,100,100),0n);
  assert.equal(vested(17n,100,100+15*DAY),8n);
  assert.equal(vested(17n,100,100+30*DAY-1),16n);
  assert.equal(vested(17n,100,100+30*DAY),17n);
  assert.throws(()=>linear(10n,0,0,0));
  assert.throws(()=>vested(1n,null,10));
  assert.throws(()=>emitted('presale',0,1));
});

test('calendar months clamp in UTC, partial weeks and inactive spans conserve each reserve', () => {
  assert.equal(emissionEnd(utc('2027-04-30T15:00:00')),utc('2028-02-29T15:00:00'));
  assert.equal(emissionEnd(utc('2028-04-30T15:00:00')),utc('2029-02-28T15:00:00'));
  const start=utc('2026-12-13T15:00:00');
  for(const key of ['cards','stake','earn']) {
    const end=emissionEnd(start);
    let total=0n;
    for(let t=start-DAY;t<end;t+=7*DAY) total+=budget(key,start,t,t+7*DAY);
    assert.equal(total,RESERVES[key]);
    assert.equal(budget(key,start,end,end+DAY),0n);
    assert.equal(budget(key,start,0,start),0n);
  }
});

test('rejects an emission interval that cannot fit the supported UTC time domain',()=>{
  assert.throws(()=>emissionEnd(253370764799),/Invalid UTC/);
});

test('Pyth precision affects only the final integer rounding, never monetary caps through a display value',()=>{
  for (const mantissa of [10_000_000_001n,10_000_000_049n,10_000_000_050n,10_000_000_099n,8_765_432_109n]) {
    const rate={mantissa,exponent:-8};
    const micros=(mantissa+50n)/100n;
    const exact=openingTerms(micros,1,rate);
    for(const [name,dollars,lower] of [
      ['minCommit',10n,true],['maxCommit',10_000n,false],['minRaise',4000n,true],['maxRaise',40_000n,false],
    ]) {
      const delta=exact[name]*mantissa-dollars*SOL*100_000_000n;
      assert.ok(lower?delta>=0n&&delta<mantissa:delta<=0n&&delta>-mantissa);
    }
    const rows=Array.from({length:50},(_,i)=>({wallet:'w'+i,eligible:true,committed:exact.maxCommit}));
    assert.equal(settle(rows,exact).accepted,exact.maxRaise);
    assert.throws(()=>settle([{...rows[0],committed:exact.minCommit-1n}],exact),/outside/);
    assert.throws(()=>settle([{...rows[0],committed:exact.maxCommit+1n}],exact),/outside/);
    assert.throws(()=>openingTerms(micros+1n,1,rate),/conflicts/);
  }
  assert.throws(()=>openingTerms(1n,1,{rounded:true}),/Missing/);
  assert.throws(()=>openingTerms(1n,1,{mantissa:1n}),/precision/);
  assert.throws(()=>openingTerms(1n,1,{exponent:-8}));
  assert.throws(()=>openingTerms(1n,1,{mantissa:1n,exponent:19}));
  assert.throws(()=>openingTerms(1n,1,{mantissa:1n<<63n,exponent:-8}));
});
