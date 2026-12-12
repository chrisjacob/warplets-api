import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL,TOKEN,DAY} from '../economics.mjs';
import {illustrateSale as show,parseSol} from './disclosure.mjs';

test('the four public scenarios are synthetic and match the local sale model',()=>{
  for (const [scenario,expected] of [120n,40n,400n,0n].entries()) {
    const result=show({scenario});
    assert.equal(result.executable,false);
    assert.equal(result.accepted,expected*SOL);
    assert.equal(result.current,result.refund+result.accepted);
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
});
