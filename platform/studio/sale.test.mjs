import test from 'node:test';
import assert from 'node:assert/strict';
import {Sale} from './sale.mjs';
import {SOL, DAY, RESERVES} from './economics.mjs';
import {TOKEN_CAP} from './presale.mjs';

const start = Date.parse('2028-02-29T15:00:00Z')/1000;
const eligible=()=>true;
const terms={saleId:'10X',opensAt:start,observedAt:start,usdMicrosPerSol:100_000_000n};
const founding={...terms,founding:true,noticeAt:start+3*DAY};
let counter=0;
const event=(kind,at,fields={})=>({saleId:'10X',kind,at,eventId:'id'+counter++,...fields});
function seed(count,config=terms,amount=SOL) {
  const sale=new Sale(config);
  for (let i=0;i<count;i++) sale.observe(event('deposit',start,{wallet:'w'+i,amount}),eligible);
  return sale;
}
const pool={lpQuote:40n*SOL,lpTokens:RESERVES.liquidity,permanentlyLocked:true,finalized:true,authoritiesRevoked:true};
const close=start+2*DAY;

test('withdrawals are independent of risk changes. Peak, cumulative cap and version replay',()=>{
  const sale=seed(0);
  const e=event('deposit',start,{wallet:'w',amount:100n*SOL});
  assert.throws(()=>sale.observe(e,()=>false));
  const r=sale.observe(e,eligible);
  assert.equal(sale.observe(e,()=>false),r);
  assert.throws(()=>sale.observe({...e,amount:SOL},eligible),/replay/);
  assert.throws(()=>sale.observe({...e,saleId:'new'},eligible),/Wrong sale/);
  const change=(kind,amount,at=start)=>sale.observe(event(kind,at,{wallet:'w',amount}),()=>kind==='deposit');
  assert.throws(()=>change('deposit',1n));
  assert.throws(()=>change('withdraw',100n*SOL-1n));
  change('withdraw',SOL);
  assert.equal(sale.demand(eligible).current,99n*SOL);
  assert.equal(sale.demand(eligible).peak,100n*SOL);
  change('withdraw',99n*SOL,start+1);
  assert.equal(sale.demand(eligible).current,0n);
  assert.throws(()=>change('deposit',SOL,start));
  assert.throws(()=>change('deposit',SOL,close));
  assert.throws(()=>sale.observe(event('close',close-1),eligible));
});

test('founding target distinct from hard deadline, bounded early closure with fresh eligibility',()=>{
  const sale=seed(40,founding);
  assert.equal(sale.terms.target,start+3*DAY);
  assert.equal(sale.terms.deadline,Date.parse('2029-02-28T15:00:00Z')/1000);
  assert.throws(()=>sale.observe(event('close',start+1),eligible));
  const target=founding.noticeAt;
  assert.throws(()=>new Sale({...founding,noticeAt:target-1}),/notice|announced/);
  assert.throws(()=>sale.observe(event('close',target),()=>null),/eligibility/);
  assert.throws(()=>sale.observe(event('close',target),w=>w!=='w0'),/success/);
  assert.throws(()=>sale.observe(event('close',target+1),eligible),/published/);
  sale.observe(event('close',target),eligible);
  assert.throws(()=>sale.observe(event('withdraw',target,{wallet:'w0',amount:SOL})));
  assert.throws(()=>sale.observe(event('close',target),eligible));
  assert.equal(sale.demand().status,'awaiting-pool');
  assert.equal(sale.balance('w0',close+DAY).claimable,0n);
});

test('regular failure with 39 valid wallets refunds every wallet, including lost eligibility',()=>{
  const sale=seed(40);
  sale.observe(event('close',close),w=>w!=='w0');
  assert.equal(sale.demand().status,'refunding');
  assert.throws(()=>sale.observe(event('activate',close,pool)));
  for(let i=0;i<40;i++) {
    const e=event('refund',close,{wallet:'w'+i,amount:SOL});
    assert.equal(sale.observe(e),sale.observe(e));
    assert.throws(()=>sale.observe({...e,eventId:'other'}));
  }
  assert.equal(sale.balance('w0',close).refundable,0n);
});

test('all SOL locked or no vesting. Late actual launch starts vesting and prevents duplicate claims',()=>{
  const sale=seed(40);
  sale.observe(event('close',close),eligible);
  const at=close+3599;
  assert.throws(()=>sale.observe(event('activate',close+DAY,pool)),/elapsed/);
  for(const bad of [{lpQuote:1n},{lpTokens:1n},{permanentlyLocked:false},{finalized:false},{authoritiesRevoked:false}])
    assert.throws(()=>sale.observe(event('activate',at,{...pool,...bad})));
  sale.observe(event('activate',at,pool));
  assert.throws(()=>sale.observe(event('recover',at,{finalized:true,noPool:true,recovered:40n*SOL})));
  assert.equal(sale.balance('w0',at).claimable,0n);
  const claim=event('claim',at+15*DAY,{wallet:'w0',amount:TOKEN_CAP/2n});
  sale.observe(claim);
  assert.throws(()=>sale.observe({...claim,eventId:'new'}));
  assert.equal(sale.balance('w0',at+30*DAY).claimable,TOKEN_CAP/2n);
  assert.throws(()=>sale.balance('w0',at));
});

test('pending or ambiguous pool cannot release refunds. Recovery requires full capital',()=>{
  const sale=seed(50,terms,100n*SOL);
  assert.equal(sale.demand(eligible).demandBps,125000n);
  assert.equal(sale.demand(eligible).excessBps,115000n);
  sale.observe(event('close',close),eligible);
  assert.throws(()=>sale.observe(event('refund',close,{wallet:'w0',amount:SOL})));
  const proof={finalized:true,noPool:true,recovered:400n*SOL};
  assert.throws(()=>sale.observe(event('recover',close,{...proof,recovered:1n})));
  sale.observe(event('recover',close,proof));
  assert.equal(sale.balance('w0',close).refundable,100n*SOL);
  assert.equal(sale.demand().refund,5000n*SOL);
  assert.equal(sale.demand().feasible,400n*SOL);
  assert.equal(sale.demand().qualifying,50);
  assert.equal(sale.demand().recovered,400n*SOL);
  assert.throws(()=>sale.observe(event('activate',close,pool)));
});

test('L01–04 replay preserves strict close, launch, vesting and recovery evidence',()=>{
  for(const offset of [-1,0,3599,3600,3601,86400]){
    const s=seed(40);
    const c=event('close',close),attempt=event('activate',close+offset,pool);
    const receipt=s.observe(c,eligible);
    assert.equal(s.observe(c),receipt);
    if(offset===0||offset===3599){
      const r=s.observe(attempt);
      assert.equal(s.observe(attempt),r);
      assert.throws(()=>s.observe({...attempt,at:attempt.at+1}),/replay/);
      assert.equal(s.demand().status,'disputed');
      assert.throws(()=>s.privateLaunchedCut());
      assert.throws(()=>s.observe(event('claim',attempt.at+30*DAY,{wallet:'w0',amount:1n})),/pending/);
      for(const t of [0,14,30*DAY-1,30*DAY]){
        assert.equal(s.balance('w0',attempt.at+t).released,TOKEN_CAP*BigInt(t)/BigInt(30*DAY));
        assert.equal(s.balance('w0',attempt.at+t).claimable,0n);
      }
    }else{
      assert.throws(()=>s.observe(attempt),/elapsed|order/);
      assert.equal(s.demand().status,'awaiting-pool');
      assert.equal(s.balance('w0',close+DAY).refundable,0n);
      assert.throws(()=>s.observe(event('recover',close+DAY,
        {noPool:true,finalized:true,recovered:pool.lpQuote-1n})),/recovery/);
      const recovery=event('recover',close+DAY,{noPool:true,finalized:true,recovered:pool.lpQuote});
      assert.equal(s.observe(recovery),s.observe(recovery));
      const payment=event('refund',close+DAY,{wallet:'w0',amount:SOL});
      assert.equal(s.observe(payment),s.observe(payment));
      assert.equal(s.balance('w0',close+DAY).refundable,0n);
    }
  }
  const late=seed(40);
  late.observe(event('close',close+3600),eligible);
  assert.throws(()=>late.observe(event('activate',close+3600,pool)),/elapsed/);
});

test('eligibility callbacks cannot nest observations or distort pending totals',()=>{
  const sale=seed(0);
  const e=event('deposit',start,{wallet:'w',amount:100n*SOL});
  const nested=()=>{sale.observe({...e,eventId:'nested'},eligible);return true;};
  assert.throws(()=>sale.observe(e,nested),/Nested/);
  assert.equal(sale.demand(eligible).current,0n);
  sale.observe(e,eligible);
  assert.throws(()=>sale.demand(nested),/Nested/);
  assert.throws(()=>sale.observe(event('close',close),nested),/Nested/);
  assert.equal(sale.demand(eligible).peak,100n*SOL);
  sale.observe(event('close',close),eligible);
  assert.equal(sale.balance('w',close).refundable,100n*SOL);
});

test('do not open with stale, future or unrepresentable references',()=>{
  for(const observedAt of [start-DAY-1,start+1]) assert.throws(()=>new Sale({...terms,observedAt}));
  assert.throws(()=>new Sale({...terms,usdMicrosPerSol:1n}),/price/);
});

test('contradictory release evidence is never accepted and pending excess cannot be spent',()=>{
  const sale=seed(40);
  sale.observe(event('deposit',start,{wallet:'w0',amount:SOL}),eligible);
  sale.observe(event('close',close),eligible);
  const before=sale.balance('w0',close);
  assert.equal(before.refund,SOL);
  assert.equal(before.pendingRefund,SOL);
  assert.equal(before.refundable,0n);
  const recovery={noPool:true,finalized:true,recovered:40n*SOL};
  for(const kind of ['activate','recover']) {
    assert.throws(()=>sale.observe(event(kind,close,{...pool,...recovery})),/fields/);
  }
  assert.throws(()=>sale.observe(event('activate',253370764799,pool)),/UTC/);
  assert.equal(sale.demand().status,'awaiting-pool');
  sale.observe(event('activate',close,pool));
  assert.equal(sale.balance('w0',close).pendingRefund,0n);
  assert.equal(sale.balance('w0',close).refundable,SOL);
  for(const kind of ['refund','claim','withdraw']) {
    assert.throws(()=>sale.observe(event(kind,close+DAY,{wallet:'w0',amount:1n,noPool:true})),/fields/);
  }
  sale.observe(event('refund',close,{wallet:'w0',amount:SOL}));
  assert.equal(sale.balance('w0',close).refundable,0n);
});

test('the exact opening observations survive until sale close, without rounding through UI microdollars',()=>{
  const raw=10_000_000_050n;
  const sale=seed(50,{...terms,mantissa:raw,exponent:-8,rounded:true,usdMicrosPerSol:100_000_001n},20n*SOL);
  assert.equal(sale.terms.terms.mantissa,raw);
  const expected=40_000n*100_000_000n*SOL/raw;
  sale.observe(event('close',close),eligible);
  assert.equal(sale.demand().accepted,expected);
  assert.notEqual(expected,40_000n*1_000_000n*SOL/100_000_001n);
});
