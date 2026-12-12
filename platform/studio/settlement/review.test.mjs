import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {fixture,propose} from './propose.mjs';
import {verify} from './verify.mjs';
import {encode,lines,MAX_ROWS,SOURCE} from './format.mjs';

const SOL = 1_000_000_000n;
const SALE = 400_000_000n * SOL;
const price = 100_000_000n;
const sha = s => createHash('sha256').update(s).digest('hex');
const bytes = s => [Buffer.from(s)];
const wallet = i => 'W' + String(i).padStart(5,'0');
const same = (n,amount) => Array(n).fill(amount);
function ledger(bids, rate = price, allowed = () => true) {
  return encode([SOURCE,'first','cut',1700000000,rate]) +
    bids.map((amount,i) => encode([wallet(i),amount,allowed(i) ? 1 : 0])).join('');
}
function* chunks(s, size) {
  const buffer = Buffer.from(s);
  for (let i=0; i<buffer.length; i+=size) yield buffer.subarray(i,i+size);
}
async function run(source) {
  const result = await propose(bytes(source));
  return verify(bytes(result),sha(source));
}
function edit(result, change) {
  const [head,...rows] = result.trimEnd().split('\n').map(line => line.split('\t'));
  change(head,rows);
  return [head,...rows].map(encode).join('');
}
async function reject(source,result,change,error) {
  await assert.rejects(verify(bytes(edit(result,change)),sha(source)),error);
}

test('approved mixed case, 39-wallet failure, full withdrawal and ineligible refund', async () => {
  const bids = [...same(10,100n*SOL),...same(90,SOL),0n,99n*SOL];
  const source = ledger(bids,price,i=>i!==101);
  const result = await propose(chunks(source,3));
  const report = await verify(chunks(result,1),sha(source).toUpperCase());
  assert.equal(report.feasible,120n*SOL);
  assert.equal(report.tokens,SALE);
  assert.equal(report.refunds,1069n*SOL);
  assert.equal(report.qualifying,100);
  assert.equal(report.executable,false);
  assert.equal(report.manifestSha256,sha(result));
  assert.ok(result.includes(encode([wallet(0),100n*SOL,1,3n*SOL,97n*SOL,SALE/40n])));
  const few = await run(ledger(same(39,100n*SOL)));
  assert.equal(few.accepted,0n);
  assert.equal(few.refunds,3900n*SOL);
  const under = await run(ledger(same(40,SOL/2n)));
  assert.equal(under.feasible,20n*SOL);
  assert.equal(under.accepted,0n);
  assert.equal((await run(ledger([]))).success,false);
});

test('strict saturation works at 40 capped wallets plus a nonzero remainder', async () => {
  const source = ledger([...same(40,9999n),39n],10n**15n + 1n);
  const result = await propose(bytes(source));
  assert.ok(result.split('\n')[0].endsWith('\t39999\t39999\t40\t39'));
  assert.equal((await verify(bytes(result),sha(source))).feasible,39999n);
});

test('the same bid needs different final allocations after expansion or withdrawal', async () => {
  for (const [count,required] of [[39,0n],[40,10n*SOL],[80,5n*SOL]]) {
    const source = ledger(same(count,10n*SOL));
    const proposal = await propose(bytes(source));
    const report = await verify(bytes(proposal),sha(source));
    const first = proposal.split('\n')[1].split('\t');
    assert.equal(BigInt(first[3]),required);
    assert.equal(BigInt(first[5]),report.accepted ? SALE/BigInt(count) : 0n);
  }
});

test('illustrative fixed USD 100 ceiling can miss both thresholds by integer rounding', async () => {
  const rate = 101_000_000n;
  const fixed = 100n * 10n**15n / rate;
  const minimum = (4000n * 10n**15n + rate - 1n)/rate;
  const maximum = 40000n * 10n**15n / rate;
  const full = count => run(ledger(same(count,fixed),rate));
  assert.equal(minimum - fixed*40n,37n);
  assert.equal(maximum - fixed*400n,360n);
  assert.equal((await full(40)).accepted,0n);
  assert.equal((await full(41)).accepted,41n*fixed);
  assert.equal((await full(400)).accepted,400n*fixed);
  assert.equal((await full(401)).accepted,maximum);
});

test('the independent aggregate weight can exceed u64 without rounding', async () => {
  const proposal = ledger(same(66,3_333_333_333_333_333_333n),3n);
  const result = await run(proposal);
  assert.ok(result.funded > (1n << 64n));
  assert.equal(result.accepted,13_333_333_333_333_333_333n);
});

test('an internally balanced underfill in a lower bucket fails maximality', async () => {
  const source = ledger(same(40,3n),10n**17n);
  const result = await propose(bytes(source));
  // All forty still get the same tokens at this incorrect clearing price.
  await reject(source,result,(head,rows)=>{
    head[5]=head[6]='40';
    for (const row of rows) [row[3],row[4]]=['1','2'];
  },/Larger feasible/);
  const inside = ledger(same(41,1n),10n**17n);
  await reject(inside,await propose(bytes(inside)),(head,rows)=>{
    head[5]=head[6]='40';
    for (const row of rows) row[5]=String(SALE/40n);
    rows[40].splice(3,3,'0','1','0');
  },/within cap bucket/);
});

test('equal remainders use ASCII order at both stages, preserving global totals is insufficient', async () => {
  for (const [amount,field,reason] of [[10n*SOL,3,/Quote remainder/],[SOL,5,/Token remainder/]]) {
    const source = ledger(same(41,amount));
    const result = await propose(bytes(source));
    await reject(source,result,(_,rows)=>{
      const a = rows[0], b = rows.at(-1);
      assert.equal(BigInt(a[field]),BigInt(b[field])+1n);
      for (let k=field;k<6;k++) [a[k],b[k]]=[b[k],a[k]];
    },reason);
  }
  const source = ledger(same(41,SOL));
  await reject(source,await propose(bytes(source)),(_,rows)=>{
    // Removing the final winning atom still leaves the right recipient order.
    const lastWinner = rows[Number(SALE % 41n)-1];
    lastWinner[5] = String(BigInt(lastWinner[5])-1n);
  },/Token conservation/);
});

test('reject wrong funding, allocations, success, proportional witnesses and missing eligibility', async () => {
  const source = ledger([...same(10,100n*SOL),...same(90,SOL),0n]);
  const result = await propose(bytes(source));
  const change = (fn,error) => reject(source,result,fn,error);
  await change(h=>h[6]='0',/success decision/);
  await change(h=>h[8]='0',/proportional witness/);
  await change(h=>h[7]='9',/proportional witness/i);
  await change((_,rows)=>rows[0][4]='0',/balance mismatch/);
  await change((_,rows)=>rows[0].splice(3,2,'2000000000','98000000000'),/saturated allocation/);
  await change((_,rows)=>rows[0][5]=String(SALE/40n+1n),/above cap/);
  await change((_,rows)=>rows[11][5]='1',/Token outside quota/);
  await change((_,rows)=>rows[11][2]='',/eligibility/);
  await change((_,rows)=>rows.at(-1)[5]='1',/Unfunded/);
  await change((_,rows)=>rows.at(-1)[2]='0',/digest mismatch/);
  await change((_,rows)=>rows.pop(),/digest mismatch/);
  await change(h=>h[1]='other',/digest mismatch/);
});

test('strict shape, bounds, snapshot identity and order', async () => {
  const source = ledger(same(40,SOL));
  const result = await propose(bytes(source));
  const change = (fn,error) => reject(source,result,fn,error);
  await change((_,rows)=>rows.reverse(),/ASCII order/);
  await change((_,rows)=>rows.push(rows.at(-1)),/unique/);
  await change((_,rows)=>rows[0][1]='01',/canonical/);
  await change((_,rows)=>rows[0][1]='99999999999999999999',/bound/);
  await change((_,rows)=>rows[0].push(''),/Invalid allocation/);
  await change((_,rows)=>rows[1][0]='Ā',/identifier/);
  await change(h=>h[4]='1',/opening terms/);
  await change(h=>h[5]=String(400n*SOL+1n),/bound/);
  await assert.rejects(verify(bytes(result),'untrusted'),/independent/);
  await assert.rejects(verify(bytes(result.slice(0,-1)),sha(source)),/final LF/);
  await assert.rejects(verify(bytes(result.replaceAll('\n','\r\n')),sha(source)),/canonical/);
  await assert.rejects(verify(chunks('x'.repeat(321),16),sha(source)),/too long/);
  await assert.rejects(verify([],sha(source)),/Missing file/);
  await assert.rejects(propose(bytes(ledger([SOL/10n - 1n]))),/outside terms/);
  await assert.rejects(propose(bytes(ledger([100n*SOL + 1n]))),/outside terms/);
  await assert.rejects(async () => {
    for await (const _ of lines(chunks('x\n'.repeat(MAX_ROWS+2),1024))) { /* validate bound */ }
  },/Too many rows/);
});

function randomizer(seed) {
  return max => {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return Math.floor(seed / 2**32 * max);
  };
}

test('250 seeded small-integer ledgers match exhaustive raises, including infeasible gaps', async () => {
  const pick = randomizer(250539);
  for (let i=0;i<250;i++) {
    const bids = Array.from({length:30+pick(41)},()=>BigInt(pick(4) ? pick(9) : pick(101)));
    const report = await run(ledger(bids,10n**17n));
    let best = 0;
    // Deliberately do not use the bucket proof or reference binary search.
    for (let r=1;r<=400;r++) {
      const capacity = bids.reduce((sum,c)=>sum+Math.min(Number(c),Math.floor(r/40)),0);
      if (capacity>=r) best = r;
    }
    assert.equal(report.feasible,BigInt(best));
    assert.equal(report.accepted,best>=40 ? BigInt(best) : 0n);
  }
});

test('300 seeded ledgers cover fractional opening prices, exclusions, oversubscription and ties', async () => {
  const pick = randomizer(472133);
  for (let i=0;i<300;i++) {
    const rate = BigInt(pick(780_000_000)+1_000_001);
    const low = (10n**16n + rate - 1n)/rate, high = 10n**19n/rate;
    const bids = Array.from({length:pick(210)},()=>{
      const kind = pick(12);
      return kind===0 ? 0n : kind===1 ? high : kind<7 ? low : low+(high-low)*BigInt(pick(10_001))/10_000n;
    });
    const report = await run(ledger(bids,rate,()=>pick(11)>0));
    assert.equal(report.accepted+report.refunds,bids.reduce((a,b)=>a+b,0n));
    assert.equal(report.tokens,report.success ? SALE : 0n);
  }
});

test('12,000-wallet reproducible fixture verifies in bounded chunks', async t => {
  const source = fixture(12_000);
  const result = await propose(chunks(source,32768));
  const started = performance.now();
  const report = await verify(chunks(result,32768),sha(source));
  t.diagnostic('12,000 rows, ' + result.length + ' bytes, verify ' + (performance.now()-started).toFixed(1) + ' ms');
  assert.equal(report.count,12_000);
  assert.equal(report.qualifying,11_713);
  assert.equal(report.accepted,400n*SOL);
  assert.equal(report.manifestSha256,'f7f44ba0bdf0f2f1d8ef8888f20d161bb74578286cbafd353c660a0f10151efd');
});

test('v2 price at 8 decimal places stays exact and version-bound in both proposer and verifier',async()=>{
  const raw=10_000_000_050n;
  const source=ledger(same(50,20n*SOL),raw).replace('10x-ledger-v1','10x-ledger-v2');
  const result=await propose(chunks(source,2));
  assert.ok(result.startsWith('10x-result-v2'));
  const report=await verify(chunks(result,1),sha(source));
  assert.equal(report.mantissa,raw);
  assert.equal(report.exponent,-8);
  assert.equal(report.accepted,40_000n*100_000_000n*SOL/raw);
  const other=source.replace('10x-ledger-v2','10x-ledger-v1');
  await assert.rejects(verify(bytes(result),sha(other)),/digest mismatch/);
  await assert.rejects(verify(bytes(result.replace('10x-result-v2','10x-result-v1')),sha(source)));
  await assert.rejects(propose(bytes(source.replace(String(raw),String(1n<<63n)))),/bound/);
  await assert.rejects(propose(bytes(source.replace('ledger-v2','ledger-v3'))),/header/);
});
