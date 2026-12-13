import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SOL,sum} from '../../economics.mjs';
import {quoteBounds,registryAudit} from './registry-bounds.mjs';

const report=await registryAudit();
const {results}=report;

test('all eight configured cases reconcile the pinned single-registry measurements and bound refund deficits',()=>{
  assert.equal(report.executable,false);
  assert.equal(report.scope,'documented zero-fee Pro Rata arithmetic');
  // Creator SOL, minimum dust (lamports), buyers short, minimum sum of
  // individual shortfalls. An over-refund cannot repay another buyer.
  const expected={
    mixed:[400n,90n,10,336_972_477_070n],
    rounding:[400n,1n,1,1n],
    tooFew:[78n,0n,39,78n*SOL],
    lostAccess:[40n,0n,40,40n*SOL],
    exactFloor:[40n,0n,0,0n],
    belowFloor:[0n,0n,0,0n],
    withdrawExact:[400n,9n,39,360_897_462_198n],
    withdrawOneMore:[400n,9n,40,400_000_000_009n],
  };
  assert.deepEqual(Object.keys(results),Object.keys(expected));
  for(const [name,[creator,dust,short,totalShort]] of Object.entries(expected)){
    const {total,target,configured,atTarget}=results[name];
    assert.equal(configured.creatorQuote,creator*SOL);
    assert.equal(configured.minimumDust,dust);
    assert.equal(configured.shortCount,short);
    assert.equal(configured.shortTotal,totalShort);
    assert.equal(atTarget===null,target===0n);
    assert.equal(sum(configured.wallets.map(w=>w.required)),total-target);
    assert.equal(sum(configured.wallets.map(w=>w.maximum)),total-creator*SOL-dust);
    assert.ok(dust<=configured.unsplitDustCeiling&&configured.unsplitDustCeiling<=configured.splitDustCeiling);
  }
  const rows=Object.values(results).flatMap(b=>b.configured.wallets);
  assert.equal(rows.length,379);
  assert.equal(rows.filter(r=>r.required!==r.maximum).length,260);
  assert.equal(rows.filter(r=>r.shortfall>0n).length,169);
  assert.equal(sum(rows.map(r=>r.shortfall)),1_215_869_939_278n);
  assert.equal(results.belowFloor.configured.splitDustCeiling,0n);
});

test('even a different ideal presale cap for each successful book cannot satisfy three of the four',()=>{
  const expected={
    // Target SOL, minimum dust, first and last affected wallet ordinal,
    // required refund and exact upper bound for each affected buyer.
    mixed:[120n,80n,1,10,97n*SOL,88_990_825_688n],
    rounding:[400n,1n,41,41,243_902_440n,243_902_439n],
    withdrawExact:[40n,33n,1,39,99n*SOL,98_974_621_891n],
  };
  for(const [name,[raise,dust,start,end,required,maximum]] of Object.entries(expected)){
    const {target,atTarget}=results[name];
    assert.equal(target,raise*SOL);
    assert.equal(atTarget.creatorQuote,target);
    assert.equal(atTarget.minimumDust,dust);
    assert.equal(atTarget.shortTotal,BigInt(end-start+1)*(required-maximum));
    const short=atTarget.wallets.filter(row=>row.shortfall>0n);
    assert.equal(short.length,end-start+1);
    for(const [i,w] of short.entries()){
      assert.deepEqual(w,{wallet:'w'+String(start+i).padStart(3,'0'),required,maximum,shortfall:required-maximum});
    }
  }
  assert.equal(results.exactFloor.atTarget.shortCount,0);
  assert.equal(results.exactFloor.atTarget.minimumDust,0n);
  const successful=Object.values(results).filter(b=>b.atTarget);
  assert.equal(successful.length,4);
  assert.equal(sum(successful.map(b=>b.atTarget.shortTotal)),81_081_489_372n);
});

test('identical 40 SOL deposit books require opposite outcomes at the eligibility cutoff',()=>{
  const {lostAccess,exactFloor}=results;
  assert.equal(lostAccess.total,40n*SOL);
  assert.equal(lostAccess.total,exactFloor.total);
  assert.ok(lostAccess.completed&&exactFloor.completed);
  assert.equal(lostAccess.target,0n);
  assert.equal(exactFloor.target,40n*SOL);
  for(const [i,row] of lostAccess.configured.wallets.entries()){
    const other=exactFloor.configured.wallets[i];
    assert.equal(row.wallet,other.wallet);
    assert.equal(row.maximum,other.maximum);
    assert.equal(row.required,SOL);
    assert.equal(other.required,0n);
  }
});

// Exhaust all weak compositions, including unused registries. Independent
// tiny integer oracle uses Number and Math.floor for the two documented floors.
function* splits(total,n){
  if(n===1){yield [total];return;}
  for(let i=0;i<=total;i++){
    for(const tail of splits(total-i,n-1))yield [i,...tail];
  }
}

test('every two-wallet partition over one through five registries obeys the refund and dust bounds',()=>{
  let trials=0,reduced=0;
  for(let n=1;n<=5;n++)for(let a=1;a<=3;a++)for(let b=1;b<=3;b++){
    const D=a+b;
    for(let Q=0;Q<=D;Q++){
      const bounds=quoteBounds([BigInt(a),BigInt(b)],BigInt(D-Q),n);
      let attained=false;
      for(const x of splits(a,n))for(const y of splits(b,n)){
        let first=0,second=0,positions=0;
        for(let j=0;j<n;j++){
          const g=x[j]+y[j];
          if(!g)continue;
          const registry=Math.floor(Q*g/D);
          first+=Math.floor(registry*x[j]/g);
          second+=Math.floor(registry*y[j]/g);
          positions+=Number(x[j]>0)+Number(y[j]>0);
        }
        const dust=BigInt(Q-first-second);
        assert.ok(BigInt(first)<=bounds.maximum[0]&&BigInt(second)<=bounds.maximum[1]);
        assert.ok(dust>=bounds.minimumDust&&dust<=bounds.splitDustCeiling);
        assert.ok(dust<=BigInt(positions-1));
        if(positions===2)assert.ok(dust<=bounds.unsplitDustCeiling);
        if(dust===bounds.minimumDust)attained=true;
        else reduced++;
        trials++;
      }
      assert.ok(attained);
    }
  }
  assert.equal(trials,27_850);
  assert.ok(reduced>0);
});

test('arithmetic preserves large integer deposits and rejects invalid partitions',()=>{
  const max=(1n<<64n)-1n;
  assert.deepEqual(quoteBounds([max-1n,1n],1n).maximum,[max-2n,0n]);
  for(const n of [0,6,1.1,2n])assert.throws(()=>quoteBounds([1n],1n,n));
  for(const deposits of [[],[0n],[-1n],[2.5],[1]])assert.throws(()=>quoteBounds(deposits,0n));
  for(const quote of [-1n,2n,0])assert.throws(()=>quoteBounds([1n],quote));
});
