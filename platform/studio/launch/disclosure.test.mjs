import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL,TOKEN,DAY} from '../economics.mjs';
import {illustrateSale as show,illustrateBoundary,parseSol} from './disclosure.mjs';

test('the four public scenarios are synthetic and match the local sale model',()=>{
  for (const [scenario,expected] of [120n,40n,400n,0n].entries()) {
    const result=show({scenario});
    assert.equal(result.executable,false);
    assert.equal(result.accepted,expected*SOL);
    assert.equal(result.current,result.refund+result.accepted);
    assert.equal(result.grossWithdrawn,0n);
    assert.equal(result.balance.claimable,0n);
    assert.equal(result.status,scenario===3?'refunding':'awaiting-pool');
    assert.equal(result.largestBps,[100,100,40,0][scenario]);
    assert.equal(result.topTenBps,[1000,1000,400,0][scenario]);
  }
  const cut=show({scenario:0});
  assert.equal(cut.balance.pendingRefund,97n*SOL);
  assert.equal(cut.balance.refundable,0n);
  assert.equal(cut.refund,970n*SOL);
});

test('39 large wallets and one small commitment can still miss the minimum',()=>{
  const showExtra=(withdraw,outcome='launched',days=15)=>show({scenario:3,extra:{commit:'2',withdraw},outcome,days});
  const ok=showExtra('1');
  assert.equal(ok.peak,3902n*SOL);
  assert.equal(ok.current,3901n*SOL);
  assert.equal(ok.qualifying,40);
  assert.equal(ok.accepted,40n*SOL);
  assert.equal(ok.launchedAt,ok.closedAt+DAY);
  assert.equal(ok.balance.claimable,5_000_000n*TOKEN);
  assert.equal(showExtra('1','launched',0).balance.claimable,0n);
  assert.equal(showExtra('1','launched',30).balance.claimable,10_000_000n*TOKEN);
  const below=showExtra('1.000000001');
  assert.equal(below.qualifying,40);
  assert.equal(below.feasible,40n*(SOL-1n));
  assert.equal(below.accepted,0n);
  assert.equal(below.balance.refundable,SOL-1n);
  const failed=showExtra('2');
  assert.equal(failed.qualifying,39);
  assert.equal(failed.balance.refundable,0n);
  assert.equal(failed.refund+failed.withdraw,failed.peak);
});

test('a failed pool needs full recovery, with no vesting or double-counting of withdrawals',()=>{
  for (const outcome of ['pending','launched','recovered']) {
    const sale=show({scenario:0,extra:{commit:'55',withdraw:'15.000000001'},outcome,days:30});
    const {balance,committed}=sale;
    assert.equal(committed+sale.withdraw,55n*SOL);
    assert.equal(sale.grossWithdrawn,sale.withdraw);
    assert.equal(sale.peak,sale.accepted+sale.refund+sale.withdraw);
    assert.equal(balance.refundable+balance.pendingRefund,balance.refund);
    assert.equal(balance.claimable,outcome==='launched'?balance.tokens:0n);
    if (outcome==='recovered') {
      assert.equal(sale.recovered,sale.feasible);
      assert.equal(sale.accepted+sale.markedPool+sale.lpTokens+balance.tokens,0n);
      assert.equal(sale.topTenBps,0);
      assert.equal(balance.refundable,committed);
    }
  }
});

test('one more lamport withdrawn switches the 40-wallet book to full refunds',()=>{
  for (const changed of [false,true]) for (const outcome of ['pending','launched','recovered']) {
    const result=illustrateBoundary({example:'withdrawal',changed,outcome,days:30});
    assert.deepEqual(result,show({scenario:3,outcome,days:30,
      extra:{commit:'2',withdraw:changed?'1.000000001':'1'}}));
    assert.equal(result.qualifying,40);
    assert.equal(result.feasible,40n*(SOL-BigInt(changed)));
    assert.equal(result.peak,3902n*SOL);
    assert.equal(result.current+result.grossWithdrawn,result.peak);
    assert.equal(result.grossWithdrawn,result.withdraw);
    assert.equal(result.withdraw+result.committed,2n*SOL);
    assert.equal(result.passed,!changed);
    assert.equal(result.recovered,!changed&&outcome==='recovered'?40n*SOL:0n);
    assert.equal(result.refund+result.accepted,result.current);
    assert.equal(result.balance.refundable,changed||outcome==='recovered'?result.committed:0n);
    assert.equal(result.balance.claimable,!changed&&outcome==='launched'?10_000_000n*TOKEN:0n);
    assert.equal(result.executable,false);
  }
});

test('Card ownership changes eligibility while both withdrawals and gross balances stay identical',()=>{
  for (const outcome of ['pending','launched','recovered']) {
    const retained=illustrateBoundary({example:'transfer',outcome,days:15});
    const moved=illustrateBoundary({example:'transfer',changed:true,outcome,days:15});
    for (const result of [retained,moved]) {
      assert.equal(result.executable,false);
      assert.equal(result.closedAt,2*DAY);
      assert.equal(result.peak,41n*SOL+1n);
      assert.equal(result.current,40n*SOL);
      assert.equal(result.grossWithdrawn,SOL+1n);
      assert.equal(result.withdraw,1n);
      assert.equal(result.committed,SOL);
      assert.equal(result.accepted+result.refund+result.grossWithdrawn,result.peak);
    }
    assert.equal(retained.passed,true);
    assert.equal(retained.qualifying,40);
    assert.equal(retained.feasible,40n*SOL);
    assert.equal(retained.accepted,outcome==='recovered'?0n:40n*SOL);
    assert.equal(retained.recovered,outcome==='recovered'?40n*SOL:0n);
    assert.equal(retained.balance.refundable,outcome==='recovered'?SOL:0n);
    assert.equal(retained.balance.claimable,outcome==='launched'?5_000_000n*TOKEN:0n);
    assert.equal(retained.balance.tokens,outcome==='recovered'?0n:10_000_000n*TOKEN);
    assert.equal(moved.passed,false);
    assert.equal(moved.qualifying,39);
    assert.equal(moved.status,'refunding');
    assert.equal(moved.launchedAt,null);
    assert.equal(moved.feasible+moved.accepted+moved.recovered,0n);
    assert.equal(moved.refund,40n*SOL);
    assert.equal(moved.balance.refundable,SOL);
    assert.equal(moved.balance.tokens+moved.balance.claimable+moved.balance.pendingRefund,0n);
  }
});

test('bad input cannot silently show an estimate',()=>{
  for(const commit of ['', '1e2',' 1','+1','.1','1.1234567891','0.099999999','100.000000001']) {
    assert.equal(show({scenario:0,extra:{commit,withdraw:'0'}}).field,'commit');
  }
  for(const withdraw of ['','2','0.900000001','0.0000000001','-1','0x0']) {
    assert.equal(show({scenario:0,extra:{commit:'1',withdraw}}).field,'withdraw');
  }
  assert.equal(parseSol('0.000000001'),1n);
  assert.equal(parseSol('0'),0n);
  assert.equal(parseSol(0),null);
  assert.throws(()=>show({scenario:-1}));
  assert.throws(()=>show({scenario:1,days:31}));
  assert.throws(()=>show({scenario:1,outcome:'other'}));
  assert.throws(()=>illustrateBoundary({example:'unknown'}));
  assert.throws(()=>illustrateBoundary({example:'transfer',changed:1}));
  assert.throws(()=>illustrateBoundary({example:'transfer',days:31}));
  assert.throws(()=>illustrateBoundary({example:'withdrawal',outcome:'other'}));
});
