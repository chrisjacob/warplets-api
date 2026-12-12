import test from 'node:test';
import assert from 'node:assert/strict';
import {openingTerms,settle} from '../presale.mjs';
import {SOL,sum} from '../economics.mjs';
import {U64} from '../settlement/format.mjs';
import {examples,compare} from '../settlement/cases.mjs';
import {propose} from './propose.mjs';
import {units,prepare,begin,coverage,clearsMinimum,accumulate,certify,allocation} from './certificate.mjs';

const defaultTerms=openingTerms(100_000_000n,0);
function capacity(rows,terms) {
  const state={count:0,low:0n,high:0n};
  for(const {committed,eligible} of rows) {
    const value=coverage(committed,eligible,terms);
    for(const key of Object.keys(value))state[key]+=value[key];
  }
  return state;
}
function validate(rows,terms,candidate) {
  const proof=prepare(candidate,terms);
  const state=begin();
  for(const row of rows)accumulate(state,row,proof);
  certify(state,proof,{positions:rows.length,principal:sum(rows.map(r=>r.committed)),
    qualified:rows.filter(r=>r.eligible&&r.committed).length},terms);
  return proof;
}
const bids=(n,amount)=>Array.from({length:n},(_,i)=>({wallet:'w'+String(i).padStart(3,'0'),
  committed:typeof amount==='function'?amount(i):amount,eligible:true}));

test('two running sums match brute force through every remainder of the minimum and ceiling',()=>{
  for(const small of [0n,1n,2n,3n,4n]) {
    const rows=bids(41,i=>i<38?10n:small);
    for(let floor=40n;floor<=121n;floor++) {
      for(const roof of [floor,floor+1n,floor+39n,floor+40n,200n]) {
        const terms={minRaise:floor,maxRaise:roof};
        let possible=false;
        for(let r=floor;r<=roof;r++) {
          const q=r/40n;
          if(38n*q+3n*(q<small?q:small)>=r){possible=true;break;}
        }
        assert.equal(clearsMinimum(capacity(rows,terms),terms),possible);
      }
    }
  }
  // No feasible total in the floor bucket, but the next bucket works.
  const rows=bids(40,2n);
  assert.equal(clearsMinimum(capacity(rows,{minRaise:41n}),{minRaise:41n,maxRaise:79n}),false);
  assert.equal(clearsMinimum(capacity(rows,{minRaise:41n}),{minRaise:41n,maxRaise:80n}),true);
});

test('all 379 accepted, returned and conditional token amounts are independently reconstructed',async()=>{
  const {inputs}=await examples();
  const books=Map.groupBy(inputs.trimEnd().split('\n').slice(1).map(row=>row.split('\t')),r=>r[0]);
  let output='case\twallet\taccepted_lamports\trefund_lamports\tconditional_token_units\n';
  for(const [name,lines] of books) {
    const rows=lines.map(([,wallet,gross,withdrawn,flag])=>({
      wallet,committed:BigInt(gross)-BigInt(withdrawn),eligible:flag==='1',
    }));
    const candidate=propose(rows,defaultTerms);
    assert.equal(Boolean(candidate),clearsMinimum(capacity(rows,defaultTerms),defaultTerms));
    const proof=candidate&&validate(rows.toReversed(),defaultTerms,candidate);
    for(const row of rows) {
      const {accepted,refund,tokens}=allocation(row,proof);
      output+=[name,row.wallet,accepted,refund,tokens].join('\t')+'\n';
    }
  }
  assert.equal((await compare([Buffer.from(output)])).differences,0);
});

test('altered book parameters, nonmembers, rounding thresholds and under-raises are rejected',()=>{
  const rows=bids(41,10n*SOL);
  const good=propose(rows,defaultTerms);
  const run=patch=>validate(rows,defaultTerms,{...good,...patch});
  const proof=run({});
  const winner=good.quoteCut.wallet;
  for(const patch of [{accepted:good.accepted-1n},{accepted:40n*SOL},{saturated:1},
    {weight:good.weight+1n},{quoteCut:null},{quoteCut:{...good.quoteCut,wallet:winner+'z'}},
    {quoteCut:{...good.quoteCut,wallet:'w000'}},{quoteCut:{...good.quoteCut,rem:0n}},
    {quoteCut:{...good.quoteCut,rem:good.weight}},{quoteCut:{...good.quoteCut,extra:1}},
    {saturated:40},{weight:U64+1n},{recipient:'creator'},{accepted:0n},{weight:'410000000000'}])
    assert.throws(()=>run(patch));
  const mixed=bids(100,i=>i<10?100n*SOL:SOL);
  const calculated=propose(mixed,defaultTerms);
  assert.throws(()=>validate(mixed,defaultTerms,{...calculated,tokenCut:null}));
  assert.throws(()=>validate(mixed,defaultTerms,{...calculated,tokenCut:{...calculated.tokenCut,wallet:'w039z'}}));
  assert.throws(()=>validate(mixed,defaultTerms,{...calculated,tokenCut:{...calculated.tokenCut,wallet:'w040'}}));
  good.quoteCut.wallet='other';
  assert.equal(proof.quoteCut.wallet,winner);
  assert.ok(Object.isFrozen(proof.quoteCut));
  assert.throws(()=>units(U64+1n));
});

test('forty bids may saturate when a partial cap bucket still has lamports to distribute',()=>{
  const terms=openingTerms(33_332_250_000_000n,0);
  const rows=bids(41,i=>i<40?terms.maxCommit:terms.minCommit);
  const expected=settle(rows,terms);
  const candidate=propose(rows,terms);
  assert.equal(candidate.accepted,1_200_039n);
  assert.equal(candidate.saturated,40);
  assert.equal(candidate.weight,301n);
  const proof=validate(rows,terms,candidate);
  assert.equal(allocation(rows[40],proof).accepted,39n);
  for(const [i,row] of rows.entries()){
    const {accepted,refund,tokens}=expected.allocations[i];
    assert.deepEqual(allocation(row,proof),{accepted,refund,tokens});
  }
});

test('1,024 seeded books match the existing reference through small bids, saturation, exits and precise prices',t=>{
  let seed=332791;
  const draw=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  let passed=0,failed=0,positions=0;
  for(let trial=0;trial<1024;trial++) {
    const mantissa=BigInt(draw(40_000_000)+1)*1000n+BigInt(draw(100));
    const terms=openingTerms((mantissa+50n)/100n,1,{mantissa,exponent:-8});
    const rows=bids(35+draw(80),i=>{
      if(!draw(19))return 0n;
      if(i<trial%40)return terms.maxCommit;
      const multiplier=BigInt(draw(1001));
      return terms.minCommit+(terms.maxCommit-terms.minCommit)*multiplier/(trial%3===0?100000n:1000n);
    });
    for(const row of rows)row.eligible=draw(13)>0;
    const original=settle(rows,terms);
    const candidate=propose(rows.toReversed(),terms);
    assert.equal(clearsMinimum(capacity(rows,terms),terms),original.success);
    assert.equal(Boolean(candidate),original.success);
    const proof=candidate&&validate(rows,terms,candidate);
    if(proof)passed++;else failed++;
    for(const [i,row] of rows.entries()){
      const {accepted,refund,tokens}=original.allocations[i];
      assert.deepEqual(allocation(row,proof),{accepted,refund,tokens});
      positions++;
    }
  }
  assert.ok(passed>100&&failed>100);
  t.diagnostic(JSON.stringify({passed,failed,positions}));
});
