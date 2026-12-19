import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {Sale} from '../sale.mjs';
import {checkDistributions,distributionDigest} from './distributions.mjs';

const pins={saleId:'regular',closeId:'close',fundingDigest:'a'.repeat(64)};
const {saleId}=pins, launch=2*DAY+60, end=launch+30*DAY;
const allotment=RESERVES.presale/40n, firstSecond=allotment/BigInt(30*DAY);
const pin=events=>distributionDigest(pins.fundingDigest,events);

function fixture() {
  const sale=new Sale({saleId,opensAt:0,observedAt:0,usdMicrosPerSol:100_000_000n});
  // 40 equal allocations, one overbid, one lost eligibility, one full exit.
  for (let i=1;i<=42;i++) sale.observe({saleId,kind:'deposit',eventId:'in'+i,at:0,
    amount:i===1?2n*SOL:SOL,wallet:label(i)},()=>true);
  sale.observe({saleId,kind:'withdraw',eventId:'out',at:1,wallet:label(42),amount:SOL});
  sale.observe({saleId,kind:'close',eventId:pins.closeId,at:2*DAY},wallet=>wallet!==label(41));
  const cut=sale.privateSettlement();
  const activate={saleId,kind:'activate',eventId:'launch',at:launch,lpQuote:40n*SOL,
    lpTokens:RESERVES.liquidity,permanentlyLocked:true,authoritiesRevoked:true,finalized:true};
  sale.observe(activate);
  const events=[activate];
  const pay=(kind,i,amount,at)=>{
    const event={saleId,kind,eventId:'payment'+events.length,at,wallet:label(i),amount};
    sale.observe(event);
    events.push(event);
    return event;
  };
  const review=(asOf,log=events,operator=sale,digest=pin(log))=>
    checkDistributions(operator,cut,log,pins,digest,asOf);
  return {sale,cut,events,activate,pay,review};
}

test('actual launch starts at zero, floors per wallet and leaves late claims and excess available',()=>{
  const {events,pay,review}=fixture();
  assert.deepEqual(review(launch),{outcome:'launched',launchedAt:launch,asOf:launch,
    distributionDigest:pin(events),accepted:String(40n*SOL),tokens:String(RESERVES.presale),
    released:'0',claimed:'0',claimable:'0',unvested:String(RESERVES.presale),
    refunds:String(2n*SOL),returned:'0',refundable:String(2n*SOL),claims:0,refundPayments:0,complete:false});
  pay('refund',41,SOL,launch);
  pay('refund',1,SOL-1n,launch);
  pay('claim',1,firstSecond-1n,launch+1);
  pay('claim',1,1n,launch+1);
  const early=review(launch+1);
  assert.equal(early.released,String(firstSecond*40n));
  assert.equal(early.claimable,String(firstSecond*39n));
  assert.equal(early.unvested,String(RESERVES.presale-firstSecond*40n));
  assert.equal(early.refundable,'1');
  assert.equal(review(end-1).complete,false);
  assert.equal(review(end).unvested,'0');
  for (let i=1;i<=40;i++) pay('claim',i,i===1?allotment-firstSecond:allotment,end+DAY);
  assert.equal(review(end+DAY).complete,false);
  pay('refund',1,1n,end+DAY);
  const final=review(end+DAY);
  assert.equal(final.complete,true);
  assert.equal(final.claims,42);
  assert.equal(final.refundPayments,3);
  assert.equal(final.claimed,String(RESERVES.presale));
  assert.equal(final.returned,String(2n*SOL));
  assert.ok(!JSON.stringify(final).includes(label(1)));
});

test('ordered digest pins activation and payments with exact fields, unique IDs and canonical amounts',()=>{
  const {events,activate,pay,review}=fixture();
  const stale=pin(events);
  const refund=pay('refund',1,1n,launch);
  const claim=pay('claim',1,1n,launch+1);
  assert.equal(pin(events),pin(events.map(event=>Object.fromEntries(Object.entries(event).reverse()))));
  assert.notEqual(pin(events),pin([activate,claim,refund]));
  assert.notEqual(pin(events),distributionDigest('b'.repeat(64),events));
  assert.throws(()=>review(end,events,undefined,stale),/Unreviewed/);
  for (const log of [[],[refund],[activate,refund,refund],[activate,{...activate,eventId:'two'}],
    ...[{finalized:false},{permanentlyLocked:1},{authoritiesRevoked:false},{lpQuote:'40000000000'},
      {expectedVersion:-1},{unexpected:true}].map(patch=>[{...activate,...patch}]),
    ...[{amount:0n},{amount:1n<<64n},{amount:1},{wallet:'bad'},{kind:'recover'},{extra:null}]
      .map(patch=>[activate,{...claim,...patch}])]) assert.throws(()=>pin(log));
});

test('an independently repinned history must satisfy each entitlement at payment time, even if totals match',()=>{
  const {activate,pay,review,events}=fixture();
  const refund=pay('refund',1,SOL-1n,launch);
  const part=pay('claim',1,firstSecond,launch+1);
  const final=pay('claim',1,allotment-firstSecond,end);
  assert.equal(review(end).claimed,String(allotment));
  assert.throws(()=>review(end,[activate,refund,part,{...final,at:end-1}]),/vested/);
  assert.throws(()=>review(end,[activate,refund,part,{...final,at:launch+1,amount:1n}]),/vested/);
  assert.throws(()=>review(end,[activate,refund,{...refund,eventId:'twice',amount:2n}]),/excess/);
  for (const wallet of [label(41),label(42),label(43)]) {
    assert.throws(()=>review(end,[activate,{...part,wallet}]),/vested|Unknown/);
  }
  assert.throws(()=>review(end,[activate,{...refund,wallet:label(2)}]),/excess/);
  assert.throws(()=>review(end,[activate,part,refund,final]),/chronology/);
  assert.throws(()=>review(end-1,events),/chronology/);
  assert.throws(()=>review(end,[activate,{...refund,eventId:pins.closeId}]),/ID/);
  assert.throws(()=>review(end,[activate,{...refund,saleId:'other'}]),/sale/);
  assert.throws(()=>review(end,[activate,part,final]),/balance/);
});

test('launch, demand, allocations and every wallet balance must agree, including the empty exit',()=>{
  const {sale,cut,activate,events,review}=fixture();
  for (const patch of [{lpQuote:activate.lpQuote-1n},{lpTokens:activate.lpTokens+1n},{at:launch-1}])
    assert.throws(()=>review(end,[{...activate,...patch}]),/mismatch/);
  const operator={demand:()=>({...sale.demand(),launchedAt:cut.closedAt-1}),balance:sale.balance.bind(sale)};
  assert.throws(()=>review(end,[{...activate,at:cut.closedAt-1}],operator),/chronology/);
  operator.demand=()=>({...sale.demand(),launchedAt:cut.closedAt+3600});
  assert.throws(()=>review(end,[{...activate,at:cut.closedAt+3600}],operator),/expiry/);
  operator.demand=()=>({...sale.demand(),current:40n*SOL});
  assert.throws(()=>review(end,events,operator),/mismatch/);
  operator.demand=sale.demand.bind(sale);
  operator.balance=(wallet,at)=>({...sale.balance(wallet,at),pendingRefund:wallet===label(42)?1n:0n});
  assert.throws(()=>review(end,events,operator),/balance/);
  cut.allocations.push(cut.allocations[0]);
  assert.throws(()=>review(end),/allocation/);
  cut.allocations.pop();
  cut.allocations.find(row=>row.tokens).tokens--;
  assert.throws(()=>review(end),/totals/);
});
