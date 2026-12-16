import test from 'node:test';
import assert from 'node:assert/strict';
import {budget,DAY,emitted,RESERVES,TOKEN,vested} from '../../economics.mjs';
import {ParticipationBook} from '../book.mjs';
import {StakeSession,founderSeed,tokenAmount} from './session.mjs';

test('typed stake and withdrawal amounts preserve atoms and reject ambiguous numbers',()=>{
  for (const bad of ['',0,0n,'0','0.0',' 1','-1','1e3','1,000','1.','1.0000000001','1000000000']) {
    assert.equal(tokenAmount(bad),null);
  }
  const run=new StakeSession();
  run.advance(10);
  run.claimVested();
  assert.equal(run.stake(tokenAmount('99999.999999999')).liquid,1n);
  assert.equal(run.withdraw(tokenAmount('0.000000001')).liquid,2n);
});

// Drive the browser-safe session and the full offline observation processor
// together. The processor uses its own liquid balance ledger and credit limits.
function reference(seeded) {
  const session=new StakeSession(seeded);
  const book=new ParticipationBook({founder:'founder'});
  const {launch,allocation}=session.view();
  let slot=1,claimedVested=0n;
  function observe(kind,at,data) {
    const eventId='e'+slot;
    book.apply({eventId,slot:slot++,order:0,at,kind,...data});
  }
  function account(kind,at,wallet,amount,source) {
    const credit=source?{source,evidence:'credit'+slot}:{};
    observe(kind,at,{meme:'one',wallet,amount,...credit});
  }
  observe('open',launch-1,{id:'one',founding:true,opensAt:launch-1,priceLamports:10_000_000n});
  observe('launch',launch,{id:'one',successful:true});
  if (seeded) {
    account('credit',launch,'founder',founderSeed,'received');
    account('stake',launch,'founder',founderSeed);
  }
  function check(p) {
    const {at}=p;
    const position=book.stakeBalance('one','participant',at);
    const {stake,founder}=book.audit('one',at);
    assert.equal(p.at,launch+p.day*DAY);
    assert.equal(p.end,stake.end);
    assert.equal(p.unlocked,vested(allocation,launch,at));
    assert.equal(p.claimedVested,claimedVested);
    assert.equal(p.availableVested,vested(allocation,launch,at)-claimedVested);
    assert.equal(p.liquid,position.liquid);
    assert.equal(p.staked,position.weight);
    assert.equal(p.rewardsDue,position.claimable);
    assert.equal(p.rewardsClaimed,position.paid);
    assert.equal(p.liquid+p.staked,claimedVested+p.rewardsClaimed);
    assert.equal(p.founderStake,founder.weight);
    assert.equal(p.founderRewards,founder.claimable);
    assert.equal(p.totalStake,stake.weight);
    assert.equal(p.rules,'participation-v3');
    assert.equal(p.founderSeedDisclosed,seeded);
    assert.equal(p.toBurn,0n);
    assert.equal(p.treasuryDecision,p.toTreasury?'pending':'none');
    assert.equal(p.toTreasury,stake.toTreasury);
    assert.equal(p.roundingReserve,stake.roundingReserve);
    assert.equal(p.rewardsDue+p.rewardsClaimed+p.founderRewards+p.roundingReserve+p.toTreasury,
      emitted('stake',launch,at));
    assert.equal(p.executable,false);
    assert.deepEqual(session.view(),p);
    return p;
  }
  check(session.view());
  return (action,amount)=>{
    const {at,availableVested,rewardsDue}=session.view();
    const p=session[action](amount);
    if (action==='claimVested') {
      account('credit',at,'participant',availableVested,'claimed-presale');
      claimedVested+=availableVested;
    } else if (action==='claimRewards') account('claimStake',at,'participant',rewardsDue);
    else if (action==='withdraw') account('unstake',at,'participant',amount);
    else if (action==='stake') account('stake',at,'participant',amount);
    return check(p);
  };
}

test('zero upfront and unclaimed amounts cannot be used as principal',()=>{
  const run=new StakeSession();
  const initial=run.view();
  assert.equal(initial.allocation,300_000n*TOKEN);
  assert.equal(initial.unlocked,0n);
  assert.equal(initial.liquid,0n);
  assert.equal(initial.founderStake,200_000n*TOKEN);
  assert.throws(()=>run.claimVested(),/No vested/);
  assert.throws(()=>run.stake(1n),/claimed/);
  const ten=run.advance(10);
  assert.equal(ten.availableVested,100_000n*TOKEN);
  assert.equal(ten.liquid,0n);
  assert.throws(()=>run.stake(1n),/claimed/);
  assert.equal(run.claimVested().liquid,ten.availableVested);
  assert.throws(()=>run.claimVested(),/No vested/);
  assert.throws(()=>run.stake(ten.availableVested+1n),/claimed/);
  run.stake(ten.availableVested);
  const later=run.advance(10);
  assert.ok(later.rewardsDue>0n && later.availableVested>0n);
  assert.throws(()=>run.stake(1n),/claimed/);
  assert.throws(()=>run.withdraw(later.staked+1n),/Insufficient/);
  assert.deepEqual(run.view(),later);
  assert.deepEqual(new StakeSession().view(),initial);
});

test('half then full exit preserves accrued rewards, one payment and restaking match ParticipationBook',()=>{
  const run=reference(true);
  run('advance',10);
  const claimed=run('claimVested');
  const entry=run('stake',claimed.liquid);
  assert.equal(entry.rewardsDue,0n);
  assert.equal(entry.totalStake,300_000n*TOKEN);
  const earned=run('advance',1);
  const half=run('withdraw',earned.staked/2n);
  assert.equal(half.rewardsDue,earned.rewardsDue);
  assert.equal(half.liquid,50_000n*TOKEN);
  const later=run('advance',1);
  const exit=run('withdraw',later.staked);
  assert.equal(exit.liquid,claimed.liquid);
  assert.equal(exit.rewardsDue,later.rewardsDue);
  const waiting=run('advance',1);
  assert.equal(waiting.rewardsDue,exit.rewardsDue);
  assert.ok(waiting.founderRewards>exit.founderRewards);
  const paid=run('claimRewards');
  assert.equal(paid.rewardsDue,0n);
  assert.equal(paid.liquid,claimed.liquid+exit.rewardsDue);
  assert.throws(()=>run('claimRewards'),/No stake rewards/);
  const restaked=run('stake',paid.liquid);
  assert.equal(restaked.liquid,0n);
  assert.equal(restaked.rewardsDue,0n);
  run('advance',17);
  const finalClaim=run('claimVested');
  assert.equal(finalClaim.liquid,200_000n*TOKEN);
  assert.equal(finalClaim.claimedVested,finalClaim.allocation);
  assert.equal(finalClaim.staked,paid.liquid);
});

test('empty intervals stay reserved for Treasury before entry and after exit, even for one atom',()=>{
  const run=reference(false);
  const first=run('advance',1);
  assert.equal(first.toTreasury,emitted('stake',first.launch,first.at));
  run('claimVested');
  run('stake',1n);
  const active=run('advance',1);
  assert.equal(active.rewardsDue,budget('stake',active.launch,first.at,active.at));
  run('withdraw',1n);
  const idle=run('advance',10);
  assert.equal(idle.rewardsDue,active.rewardsDue);
  assert.equal(idle.toTreasury,first.toTreasury+budget('stake',idle.launch,active.at,idle.at));
  run('stake',3n);
  run('withdraw',1n);
  const paid=run('claimRewards');
  assert.equal(paid.staked,2n);
  assert.equal(paid.liquid,first.unlocked+active.rewardsDue-2n);
});

test('end of ten calendar months stops entry and preserves principal, vested tokens and earned rewards',()=>{
  const run=reference(true);
  run('advance',10);
  const claimed=run('claimVested');
  const active=run('stake',claimed.liquid);
  const end=run('advance',active.remainingDays);
  assert.equal(end.at,end.end);
  assert.equal(end.unlocked,end.allocation);
  assert.equal(end.staked,claimed.liquid);
  assert.ok(end.rewardsDue>0n);
  run('withdraw',end.staked);
  assert.throws(()=>run('stake',1n),/period complete/);
  const vested=run('claimVested');
  assert.equal(vested.liquid,end.allocation);
  const paid=run('claimRewards');
  assert.equal(paid.liquid,end.allocation+end.rewardsDue);
  assert.equal(paid.rewardsClaimed+paid.founderRewards+paid.roundingReserve,RESERVES.stake);
  assert.throws(()=>run('advance',1),/integer in range/);
});

test('invalid steps and nonpositive or noninteger amounts leave the session unchanged',()=>{
  assert.throws(()=>new StakeSession('true'),TypeError);
  const run=new StakeSession(false);
  const before=run.view();
  for(const bad of [0,-1,1.5,NaN,Infinity,'1',before.remainingDays+1]) {
    assert.throws(()=>run.advance(bad));
  }
  for(const bad of [0n,-1n,1,0.1,NaN,'1',undefined]) {
    assert.throws(()=>run.stake(bad));
    assert.throws(()=>run.withdraw(bad));
  }
  assert.deepEqual(run.view(),before);
  assert.equal(run.advance(before.remainingDays).toTreasury,RESERVES.stake);
});

test('seeded mixed histories reconcile principal and reserve after every action',()=>{
  let seed=109;
  function next(n) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed%n;
  }
  for (const founder of [false,true]) {
    const run=reference(founder);
    let p=run('advance',1);
    for(let i=0;i<180;i++) {
      const action=next(5);
      if (action===0 && p.availableVested) p=run('claimVested');
      else if (action===1 && p.rewardsDue) p=run('claimRewards');
      else if (action===2 && p.liquid) p=run('stake',1n+p.liquid/BigInt(2+next(7)));
      else if (action===3 && p.staked) p=run('withdraw',1n+p.staked/BigInt(2+next(7)));
      else p=run('advance',1);
    }
    p=run('advance',p.remainingDays);
    if (p.staked) p=run('withdraw',p.staked);
    if (p.rewardsDue) p=run('claimRewards');
    if (p.availableVested) p=run('claimVested');
    assert.equal(p.liquid,p.allocation+p.rewardsClaimed);
  }
});
