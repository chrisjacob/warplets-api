import test from 'node:test';
import assert from 'node:assert/strict';
import {propose} from './propose.mjs';

const SOL=1_000_000_000n;
const terms={minCommit:SOL/10n,maxCommit:100n*SOL,minRaise:40n*SOL,maxRaise:400n*SOL};
function orders(...groups) {
  return groups.flatMap(([count,committed,eligible=true])=>
    Array.from({length:count},()=>({committed,eligible})))
    .map((row,i)=>({wallet:'w'+String(i+1).padStart(3,'0'),...row}));
}

test('failed thresholds include loss of admission and a one-lamport withdrawal',()=>{
  assert.equal(propose(orders([39,2n*SOL]),terms),null);
  assert.equal(propose(orders([39,SOL],[1,SOL,false],[1,0n]),terms),null);
  assert.equal(propose(orders([39,100n*SOL],[1,SOL-1n]),terms),null);
  assert.deepEqual(propose(orders([39,100n*SOL],[1,SOL]),terms),{
    accepted:40n*SOL,saturated:39,weight:SOL,quoteCut:null,tokenCut:null,
  });
});

test('strict saturation keeps all equal-at-cap participants in the weight',()=>{
  assert.deepEqual(propose(orders([40,SOL],[2,0n],[1,100n*SOL,false]),terms),{
    accepted:40n*SOL,saturated:0,weight:40n*SOL,quoteCut:null,tokenCut:null,
  });
});

test('mixed sale splits 300M among 90 small bids with 30 extra base units',()=>{
  const rows=Object.freeze(orders([10,100n*SOL],[90,SOL]).map(Object.freeze));
  const expected={accepted:120n*SOL,saturated:10,weight:90n*SOL,quoteCut:null,
    tokenCut:{rem:40n*SOL,wallet:'w040'}};
  assert.deepEqual(propose(rows,terms),expected);
  assert.deepEqual(propose([...rows].reverse(),terms),expected);
});

test('equal bids at the ceiling distribute 40 extra lamports in ASCII order',()=>{
  const rows=orders([41,10n*SOL]);
  rows[0].wallet='Z';
  rows[40].wallet='a';
  // Z and a sort ahead of all w labels, so w040 is the only loser.
  assert.deepEqual(propose(rows.reverse(),terms),{
    accepted:400n*SOL,saturated:0,weight:410n*SOL,quoteCut:{rem:400n*SOL,wallet:'w039'},tokenCut:null,
  });
});

test('removing the largest wallet can saturate another, leaving a partial cap bucket',()=>{
  // q=floor(50 SOL/38). Acceptance is 40q+26. Only the two capped bids
  // have large enough remainders for the two undistributed token atoms.
  assert.deepEqual(propose(orders([1,100n*SOL],[1,2n*SOL],[50,SOL]),terms),{
    accepted:52_631_578_946n,saturated:2,weight:50n*SOL,quoteCut:null,
    tokenCut:{rem:52_624_818_946n,wallet:'w002'},
  });
});

test('eight-decimal opening limits retain sub-micro price changes through both rounds',()=>{
  // At USD 100.00000002 the ceiling is 80 lamports lower. w001 wins
  // the sole extra lamport, then w001..w021 win one extra token atom.
  const higher={...terms,maxCommit:99_999_999_980n,minRaise:39_999_999_993n,maxRaise:399_999_999_920n};
  assert.deepEqual(propose(orders([41,10n*SOL]),higher),{
    accepted:399_999_999_920n,saturated:0,weight:410n*SOL,
    quoteCut:{rem:10n*SOL,wallet:'w001'},tokenCut:{rem:204_876_097_520n,wallet:'w021'},
  });
  // At USD 99.99999999 the floor increases by five lamports.
  const lower={minCommit:100_000_001n,maxCommit:100_000_000_010n,minRaise:40_000_000_005n,maxRaise:400_000_000_040n};
  assert.equal(propose(orders([40,SOL]),lower),null);
  assert.equal(propose(orders([40,SOL+1n]),lower).accepted,40_000_000_040n);
});

test('binary search agrees with a direct descending integer search on small books',()=>{
  const small={minCommit:1n,maxCommit:1000n,minRaise:400n,maxRaise:4000n};
  for(let n=39;n<=55;n++){
    const rows=orders([n,1n]).map((row,i)=>({...row,committed:BigInt(i<7?900:1+(i*n)%90)}));
    let best=null;
    for(let r=4000n;r>=400n;r--) {
      const cap=r/40n;
      const held=rows.reduce((sum,row)=>sum+(row.committed>cap?cap:row.committed),0n);
      if(held>=r){best=r;break;}
    }
    assert.equal(propose(rows,small)?.accepted??null,best);
  }
});

test('invalid or duplicate rows fail even outside the funded eligible set',()=>{
  const rows=orders([40,SOL]);
  const extra={wallet:'out',eligible:false,committed:0n};
  for(const patch of [{wallet:'w001'},{wallet:'bad id'},{committed:-1n},{committed:0},
    {committed:1n},{committed:100n*SOL+1n},{eligible:0}]) {
    assert.throws(()=>propose([...rows,{...extra,...patch}],terms));
  }
});
