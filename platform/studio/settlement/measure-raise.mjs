// Offline microbenchmark. Run with Node 22 from the checkout root:
// node platform/studio/settlement/measure-raise.mjs
import assert from 'node:assert/strict';
import {min, requireAmount, SOL} from '../economics.mjs';
import {maximumRaise} from '../presale.mjs';

// Original exact binary search retained only for comparison and differential tests.
export function previousRaise(commitments, ceiling) {
  requireAmount(ceiling);
  for (const c of commitments) requireAmount(c);
  if (commitments.length < 40) return 0n;
  const covered = q => commitments.reduce((s,c) => s + min(q,c), 0n);
  let low = 0n, high = ceiling / 40n;
  while (low < high) {
    const q = (low + high + 1n) / 2n;
    if (covered(q) >= 40n*q) low = q;
    else high = q-1n;
  }
  return min(ceiling, min(covered(low), 40n*low + 39n));
}

function measure(label, bids, runs) {
  const ceiling=400n*SOL;
  const expected=previousRaise(bids,ceiling);
  const samples=[[],[]];
  // Warm both paths, then alternate which goes first in each measurement.
  for (let i=-2;i<9;i++) for (const index of i%2 ? [1,0] : [0,1]) {
    const compute=index ? maximumRaise : previousRaise;
    const t=process.hrtime.bigint();
    let result;
    for (let j=0;j<runs;j++) result=compute(bids,ceiling);
    const elapsed=Number(process.hrtime.bigint()-t)/1e6/runs;
    assert.equal(result,expected);
    if (i>=0) samples[index].push(elapsed);
  }
  const [oldMs,newMs]=samples.map(series=>series.sort((a,b)=>a-b)[4]);
  console.log(label,bids.length,'bids',oldMs.toFixed(4),'ms ->',newMs.toFixed(4),'ms',
    (oldMs/newMs).toFixed(2)+'x',String(expected),'lamports');
}

if (import.meta.main) {
  console.log(process.version,process.platform,process.arch,'median of 9, maximumRaise only');
  measure('exact cap',Array(40).fill(10n*SOL),200);
  measure('small final wallet',[...Array(39).fill(100n*SOL),SOL-1n],200);
  for (const length of [10_000,100_000]) {
    const series=f=>Array.from({length},(_,i)=>f(i));
    measure('mixed',series(i=>BigInt(1+(i*173)%1000)*SOL/10n),1);
    // Stress the helper directly with sub-minimum bids and missing funding.
    measure('38 large, ascending tail',series(i=>i<38 ? 100n*SOL : BigInt(i)),1);
    measure('sparse',series(i=>i%1000 ? 0n : SOL),1);
  }
}
