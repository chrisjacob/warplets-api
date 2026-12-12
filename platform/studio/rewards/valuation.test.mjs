import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {DAY,TOKEN,SUPPLY} from '../economics.mjs';
import {address,start} from '../earn/fixtures.mjs';
import {openCombinedJournal} from './journal.mjs';
import {illustrate} from './valuation.mjs';
import {studioExample} from '../example.mjs';

test('claimed amounts stay with the claimant while unclaimed units follow a transferred Card',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const book=openCombinedJournal(db),seller=address(1),buyer=address(2);
  const assetId='nft',id='10X',priceLamports=10000000n;
  const at=start+DAY;
  const event=(kind,when,data,seq)=>({kind,at:when,slot:when,order:seq,eventId:'e'+seq,...data});
  book.append([
    {kind:'earn',action:'open',order:0,eventId:'week',slot:start,body:{at:start,start}},
    event('open',start,{id,founding:true,opensAt:start,priceLamports},1),
    event('mint',start,{id,assetId,owner:seller,paidLamports:priceLamports,
      draw:{ticket:0,proofId:'a'.repeat(64),attributes:{model:'Sun',backdrop:'Red',symbol:'Moon'}}},2),
    event('launch',start,{id,successful:true},3),
  ]);
  const accrued=book.rewardVault(seller,id,at).claimable;
  assert.ok(accrued>TOKEN);
  const sale=event('transfer',at,{assetId,version:1,from:seller,to:buyer},5);
  const claim=event('claimCard',at,{wallet:seller,meme:id,assetId,version:1,amount:TOKEN},4);
  const {head}=book.append([claim,sale]);
  const replay=openCombinedJournal(db,{expectedHead:head});
  assert.equal(replay.append([claim,sale]).head,head);
  for (const j of [book,replay]) {
    const old=j.rewardVault(seller,id,at),next=j.rewardVault(buyer,id,at);
    assert.equal(old.owned,0);
    assert.deepEqual(old.cards,{claimed:TOKEN,claimable:0n});
    assert.deepEqual(next.cards,{claimed:0n,claimable:accrued-TOKEN});
    assert.equal(next.claimed,0n);
    assert.ok(Object.isFrozen(next.cards));
    assert.equal(j.rewardVault(address(3),id,at).claimable,0n);
    assert.throws(()=>j.rewardVault(buyer,id,at-1),/Historical/);
  }
});

test('the anonymous display excludes vested principal, transferred balances and other claimants',()=>{
  const {rewards:{vault,prices},timeline,review,card}=studioExample();
  assert.ok(BigInt(card.paid)>0n);
  assert.equal(vault.cards.claimed,'0');
  assert.equal(vault.owned,1);
  assert.equal(vault.claimable,vault.cards.claimable);
  assert.equal(vault.stake.claimed,timeline.at(-1).paid);
  assert.equal(vault.earn.claimed,review.budgets[0].paid);
  assert.equal(BigInt(vault.claimed)+100_000n*TOKEN,BigInt(timeline.at(-1).liquid));
  assert.equal(prices.current.current.usdCents,'15350');
  assert.equal(prices.current.hypotheticalHigh.usdCents,'27631');
  assert.equal(prices.missing.current,null);
  assert.equal(prices.stale.current,null);
  assert.equal(prices.stale.hypotheticalHigh,null);
  assert.equal(prices.current.realisedProceeds,null);
});

test('valuation uses integers, exact scope and time, never infers a high from incomplete history',()=>{
  const vault={at:200,meme:'X',claimable:SUPPLY-1n,executable:false};
  const first={at:10,nanoUsd:10000001n},end={at:200,nanoUsd:1n};
  const series={asOf:200,meme:'X',launch:10,samples:[first,end],complete:true};
  const value=illustrate(vault,series);
  assert.equal(value.current.usdCents,99n);
  assert.equal(value.hypotheticalHigh.usdCents,1000000099n);
  const incomplete=illustrate(vault,{...series,complete:false,samples:[{...end,at:140}]});
  assert.equal(incomplete.hypotheticalHigh,null);
  assert.equal(incomplete.current.usdCents,99n);
  for(const patch of [{meme:'Y'},{launch:11},{asOf:201},{samples:[]},{samples:[first]},
    {samples:[first,first,end]},{samples:[first,{...end,at:201}]},{samples:[first,{...end,nanoUsd:0n}]}]) {
    assert.throws(()=>illustrate(vault,{...series,...patch}));
  }
});
