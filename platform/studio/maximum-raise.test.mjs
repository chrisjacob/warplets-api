import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL} from './economics.mjs';
import {maximumRaise} from './presale.mjs';
import {previousRaise} from './settlement/measure-raise.mjs';

const ceiling=400n*SOL;
function compare(bids,limit,expected) {
  const result=maximumRaise(bids,limit);
  assert.equal(result,previousRaise(bids,limit));
  if (expected!==undefined) assert.equal(result,expected);
  // Local optimality witness. The present bucket is full or has no further
  // support, and the start of the next bucket cannot be funded.
  const q=result/40n;
  const available=cap=>bids.reduce((s,c)=>s+(c<cap?c:cap),0n);
  assert.ok(result<=limit && result<=available(q));
  if (result<limit && result%40n<39n) assert.equal(result,available(q));
  if (40n*(q+1n)<=limit) assert.ok(available(q+1n)<40n*(q+1n));
}

test('all amounts are still validated even below quorum or after reaching the ceiling',()=>{
  for (const bad of [0,-1n,Infinity,null,'1',undefined]) {
    assert.throws(()=>maximumRaise([],bad),RangeError);
    assert.throws(()=>maximumRaise([bad],0n),RangeError);
    assert.throws(()=>maximumRaise([...Array(40).fill(100n*SOL),bad],ceiling),RangeError);
  }
  compare([],ceiling,0n);
  compare(Array(39).fill(100n*SOL),ceiling,0n);
  compare(Array(100).fill(1n),39n,0n);
  compare(new BigUint64Array([1n,2n,...Array(39).fill(10n)]),ceiling,120n);
});

test('exact 40-wallet cap, one-lamport withdrawal, ties and every final bucket residue',()=>{
  const large=Array(39).fill(100n*SOL);
  for (const last of [0n,1n,SOL-1n,SOL,SOL+1n,10n*SOL])
    compare([...large,last],ceiling,40n*last);
  compare([...Array(39).fill(1n),ceiling],ceiling,40n);
  for (let r=0n;r<40n;r++) {
    compare(Array(40).fill(200n),4000n+r,4000n);
    compare(Array(41).fill(200n),4000n+r,4000n+r);
    compare([...Array(40).fill(100n),r],ceiling,4000n+r);
  }
});

test('arbitrary precision and every count of dominant commitments match the prior search',()=>{
  const unit=2n**256n+137n;
  for (let k=0;k<40;k++) {
    const bids=Object.freeze([...Array(k).fill(5000n*unit),...Array(55).fill(unit+1n)]);
    compare(bids,5000n*unit);
    compare([...bids].reverse(),5000n*unit);
  }
});

test('seeded concentrated, repeated and sparse bids agree under varied ceilings and order',()=>{
  let seed=87654;
  const random=n=>(seed=seed*48271%2147483647)%n;
  for (let i=0;i<800;i++) {
    const limit=BigInt(random(1000000))*[1n,SOL,2n**64n][i%3]+BigInt(random(40));
    const bids=Array.from({length:35+random(150)},()=>{
      const mode=random(5);
      if (!mode) return 0n;
      if (mode===1) return limit;
      return BigInt(random(500))*[1n,SOL,2n**64n][random(3)];
    });
    compare(Object.freeze(bids),limit);
  }
});

test('100,000 bids with a changing top 39, a long zero suffix and a fully funded ceiling',()=>{
  const rising=Array.from({length:100_000},(_,i)=>i<38?100n*SOL:BigInt(i));
  compare(rising,ceiling);
  compare(rising.reverse(),ceiling);
  compare([...Array(39).fill(100n*SOL),...Array(99_961).fill(0n)],ceiling,0n);
  compare(Array(100_000).fill(SOL/10n),ceiling,ceiling);
});
