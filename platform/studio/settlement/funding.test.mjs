import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY,SOL,compare} from '../economics.mjs';
import {FoundingRehearsal} from '../operators/founding.mjs';
import {label,entry} from '../operators/demo.mjs';
import {signedOpening} from '../oracle/fixture.mjs';
import {openingReviewer} from '../oracle/opening.mjs';
import {reviewClose} from './clearance.mjs';
import {fundingBook,checkFunding} from './funding.mjs';
import {PRECISE_SOURCE,encode} from './format.mjs';
import {propose} from './propose.mjs';
import {closedSale,launch,sha} from './fixture.mjs';

const saleId='founding',opensAt=launch-3*DAY,closeId='cut';
const wallets=Array.from({length:40},(_,i)=>label(100+i));
async function scenario(t,opening,{split=false,at=launch,slot=12}={}) {
  const {registry,registrySha256,reviewAt,message}=opening;
  const price=await openingReviewer(registry,{registrySha256,opensAt,reviewAt})(message);
  const operator=new FoundingRehearsal({...price,saleId,opensAt,noticeAt:launch,
    publishedAt:opensAt-DAY,noticeEvidence:'notice'});
  t.after(()=>operator.dispose());
  assert.throws(()=>operator.privateHistory(),/closed sale/);
  const {noticeDigest}=operator.observe({saleId,kind:'import',eventId:'allow',at:opensAt-DAY,
    entries:wallets.map(entry),expectedVersion:0});
  const events=[];
  const record=data=>{
    const event={saleId,expectedVersion:operator.version,...data};
    events.push(structuredClone(event));
    const receipt=operator.observe(event);
    assert.equal(operator.observe(event),receipt);
    return receipt;
  };
  for (const [i,wallet] of wallets.entries()) record({kind:'deposit',wallet,amount:split&&i===39?2n*SOL:SOL,
    slot:10,at:opensAt,eventId:'bid'+i});
  if (split) record({kind:'withdraw',wallet:wallets.at(-1),amount:SOL,slot:11,at:launch-1,eventId:'part'});
  const {accessDigest}=record({kind:'close',slot,at,eventId:closeId});
  const source=encode([PRECISE_SOURCE,saleId,closeId,price.observedAt,price.mantissa])+
    [...wallets].sort(compare).map(wallet=>encode([wallet,SOL,1])).join('');
  const pins={saleId,opensAt,closeId,accessDigest,noticeDigest,registrySha256,envelopeSha256:price.envelopeSha256,
    fundingDigest:fundingBook(events,operator.terms).fundingDigest,ledgerSha256:sha(source),mint:label(3000)};
  const manifest=Buffer.from(await propose([Buffer.from(source)]));
  return {operator,pins,events,manifest,review:input=>reviewClose(operator,opening,[manifest],input)};
}

test('same final ledger and access evidence cannot hide a withdrawal or a different founding close',async t=>{
  const opening=signedOpening(opensAt);
  const reference=await scenario(t,opening);
  const {fundingDigest,...old}=reference.pins;
  await assert.rejects(reference.review(old),/fields/);
  const direct=await reference.review(reference.pins);
  await assert.rejects(scenario(t,opening,{at:launch+1}),/published close policy/);
  assert.throws(()=>fundingBook([...reference.events.slice(0,-1),
    {...reference.events.at(-1),at:launch+1}],reference.operator.terms),/Unexpected close/);
  for (const change of [{split:true},{slot:13}]) {
    const other=await scenario(t,opening,change);
    assert.deepEqual(reference.manifest,other.manifest);
    assert.deepEqual({...other.pins,fundingDigest},reference.pins);
    assert.notEqual(other.pins.fundingDigest,fundingDigest);
    await assert.rejects(other.review(reference.pins),/Unreviewed funding/);
    const receipt=await other.review(other.pins);
    assert.notEqual(receipt.reviewDigest,direct.reviewDigest);
    assert.equal(receipt.quote,String(40n*SOL));
    assert.equal(receipt.gross,String((change.split?41n:40n)*SOL));
    assert.equal(receipt.peak,receipt.gross);
    assert.equal(receipt.withdrawn,change.split?String(SOL):'0');
    assert.equal(receipt.transfers,change.split?41:40);
    assert.equal(receipt.closedSlot,change.slot??12);
  }
});

test('review requires ordered slots, valid intermediate balances and every wallet, including zero',async t=>{
  const {operator,events,pins}=await scenario(t,signedOpening(opensAt),{split:true});
  const config=operator.terms;
  const alter=(i,patch)=>events.map((row,j)=>i===j?{...row,...patch}:row);
  const noSlot=structuredClone(events);
  delete noSlot[40].slot;
  for (const bad of [noSlot,events.slice(0,-1),[...events,events[0]],alter(40,{slot:9}),alter(40,{slot:10}),
    alter(40,{at:launch+1}),alter(40,{amount:3n*SOL}),alter(0,{amount:101n*SOL}),alter(0,{amount:0n}),
    alter(40,{amount:2n*SOL-1n}),alter(10,{eventId:'bid0'}),alter(9,{saleId:'another'}),alter(9,{unexpected:1})]) {
    assert.throws(()=>fundingBook(bad,config));
  }
  const reordered=[events[1],events[0],...events.slice(2)];
  assert.notEqual(fundingBook(reordered,config).fundingDigest,pins.fundingDigest);
  const cut=operator.privateSettlement(), demand=operator.demand();
  const audit=(book,rows,totals=demand)=>checkFunding(book,config,rows,totals,operator.version,
    fundingBook(book,config).fundingDigest);
  const other=label(987);
  const withZero=[...events.slice(0,-1),{...events[40],kind:'deposit',eventId:'zeroIn',amount:SOL,wallet:other},
    {...events[40],eventId:'zeroOut',wallet:other},events.at(-1)];
  assert.throws(()=>audit(withZero,cut),/Omitted/);
  audit(withZero,{...cut,allocations:[...cut.allocations,{wallet:other,committed:0n}]});
  assert.throws(()=>audit(events,cut,{...demand,peak:demand.peak+1n}),/totals/);
  cut.allocations[0].committed++;
  cut.allocations[1].committed--;
  assert.throws(()=>audit(events,cut),/balance/);
});

test('regular history is isolated, exact replay adds no row and disposal ends pending review',async()=>{
  const {operator,opening,manifest,pins}=await closedSale();
  const copy=operator.privateHistory().funding;
  operator.observe(copy[0]);
  copy[0].amount++;
  copy.pop();
  assert.equal(operator.privateHistory().funding.length,101);
  const receipt=await reviewClose(operator,opening,[manifest],pins);
  assert.equal(receipt.transfers,100);
  operator.dispose();
  assert.throws(()=>operator.privateHistory(),/closed/);
  await assert.rejects(reviewClose(operator,opening,[manifest],pins),/closed/);
});
