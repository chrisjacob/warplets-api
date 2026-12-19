// Arithmetic only. These synthetic identifiers have no associated keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import {encode58} from '../../server/base58.mjs';
import {compare,DAY,RESERVES,SOL} from '../economics.mjs';
import {Sale} from '../sale.mjs';
import {TOKEN_CAP} from '../presale.mjs';
import {checkDistributions,distributionDigest,launchedEntitlements} from '../settlement/distributions.mjs';
import {allocations} from './allocations.mjs';

const saleId='arithmetic',closeId='cut',close=2*DAY,launch=close+14;
const pins={saleId,closeId,fundingDigest:'c'.repeat(64)};
function fixture(count,amount=i=>i===0?2n*SOL:SOL){
  const sale=new Sale({saleId,opensAt:0,observedAt:0,usdMicrosPerSol:100_000_000n});
  const actors=Array.from({length:count},(_,i)=>{
    const bytes=Buffer.alloc(32,7);
    bytes.writeUInt32BE(i,24);
    return encode58(bytes);
  });
  actors.forEach((wallet,i)=>sale.observe({
    saleId,kind:'deposit',eventId:'fund'+i,at:0,wallet,amount:amount(i)
  },()=>true));
  sale.observe({saleId,kind:'close',eventId:closeId,at:close},()=>true);
  const cut=sale.privateSettlement();
  const event={saleId,kind:'activate',eventId:'active',at:launch,lpQuote:cut.accepted,
    lpTokens:cut.lpTokens,permanentlyLocked:true,authoritiesRevoked:true,finalized:true};
  sale.observe(event);
  const demand=sale.demand();
  const view={terms:sale.terms,demand:()=>demand,privateLaunchedCut:()=>structuredClone(cut),
    balance:(wallet,at)=>sale.balance(wallet,at)};
  const payments=()=>checkDistributions(view,cut,[event],pins,distributionDigest(pins.fundingDigest,[event]),launch);
  const snapshot=()=>allocations(view,actors);
  return {sale,view,cut,demand,payments,snapshot,actors};
}

// Model a misreported close and matching displayed balances. Neither total
// conservation nor looking up the same rows twice can catch this by itself.
function mirror(view,cut){
  const original=view.balance;
  const index=new Map(cut.allocations.map(r=>[r.wallet,r]));
  view.balance=(wallet,at)=>{
    const {tokens,refund}=index.get(wallet);
    return {...original(wallet,at),tokens,refund,refundable:refund};
  };
}

test('A balanced one-unit excess cannot cross either the quote or token cap',()=>{
  for(const field of ['accepted','tokens']){
    const {cut,view,payments,snapshot}=fixture(40);
    assert.equal(payments().tokens,String(RESERVES.presale));
    assert.equal(snapshot().rows.length,40);
    const [a,b]=cut.allocations;
    a[field]++;b[field]--;
    if(field==='accepted'){a.refund--;b.refund++;}
    mirror(view,cut);
    assert.throws(payments,/above allocation cap/);
    assert.throws(snapshot,/above allocation cap/);
  }
});

test('An equally weighted award cannot move to a later identifier, even with all amounts below cap',()=>{
  const {cut,view,payments,snapshot}=fixture(41,()=>SOL);
  const first=cut.allocations[0],last=cut.allocations.at(-1);
  assert.ok(first.tokens<TOKEN_CAP && first.tokens===last.tokens+1n);
  cut.allocations.reverse();
  assert.equal(snapshot().total,RESERVES.presale);
  assert.equal(payments().released,'0');
  first.tokens--;last.tokens++;
  mirror(view,cut);
  assert.throws(snapshot,/remainder order/);
  assert.throws(payments,/remainder order/);
});

test('Vesting cannot substitute balances, expose early claims or accept an out-of-window activation',()=>{
  for(const patch of [
    {claimable:1n},{pendingRefund:1n},{released:1n},{claimed:1n},{refund:0n}
  ]){
    const {view,snapshot,actors}=fixture(40);
    const original=view.balance;
    view.balance=(wallet,at)=>({...original(wallet,at),...(wallet===actors[0]?patch:{})});
    assert.throws(snapshot,/Invalid vesting allocation/);
  }
  const {snapshot,view,demand,actors}=fixture(41,()=>SOL);
  const original=view.balance;
  view.balance=(wallet,at)=>{
    const row=original(wallet,at);
    if(wallet===actors[0])row.tokens--;
    if(wallet===actors.at(-1))row.tokens++;
    return row;
  };
  assert.throws(snapshot,/Invalid vesting allocation/);
  for(const launchedAt of [close-1,close+3600]){
    view.demand=()=>({...demand,launchedAt});
    assert.throws(snapshot,/chronology/);
  }
});

test('Streaming remainder check agrees with fresh closes across uneven bids and rejects a shifted base unit',()=>{
  let differences=0;
  for(let n=41;n<=125;n+=3){
    const {cut,demand}=fixture(n,i=>(1n+BigInt((i*13+n)%90))*SOL+BigInt(i%7));
    const rows=launchedEntitlements(cut,demand);
    assert.equal(rows.size,n);
    const ordered=cut.allocations.filter(r=>r.tokens<TOKEN_CAP).sort((a,b)=> {
      const error=r=>r.tokens*cut.accepted-r.accepted*RESERVES.presale;
      return compare(error(a),error(b));
    });
    if(ordered.length<2)continue;
    ordered[0].tokens--;
    ordered.at(-1).tokens++;
    assert.throws(()=>launchedEntitlements(cut,demand),/remainder order/);
    differences++;
  }
  assert.ok(differences>20);
});
