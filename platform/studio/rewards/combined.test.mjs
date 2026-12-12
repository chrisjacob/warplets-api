import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCombinedJournal, openJournal } from './journal.mjs';
import { DAY, TOKEN, RESERVES } from '../economics.mjs';
import { digest } from '../access/validation.mjs';
import { address, submission, stake, start, close, reviewPlan, qaAt, settleAt, evaluation } from '../earn/fixtures.mjs';

const member=address(42), meme='10X', amount=100n*TOKEN;
const position={meme,wallet:member,amount};
const envelope=(action,body,order=1,eventId=action)=>({
  kind:'earn',action,body,eventId,order,slot:body.at,
});
const base=[
  envelope('open',{at:start,start}),
  {kind:'open',id:meme,priceLamports:10000000n,founding:true,opensAt:start},
  {kind:'launch',id:meme,successful:true},
  {kind:'credit',...position,source:'received',evidence:'fixture'},
  {kind:'stake',...position},
].map((e,i)=>i===0?e:{...e,at:start,slot:start,order:i+1,eventId:'event'+i});
function entry() {
  const post=submission(42,{at:start+DAY});
  delete post.cards;
  post.post.text='s:n:001 synthetic contribution';
  return envelope('submit',post);
}
function prepare(db) {
  const j=openCombinedJournal(db);
  const submitted=j.append([...base,entry(),envelope('open',{at:close,start:close},1,'open-next')]).receipts[5];
  const plan=reviewPlan([submitted.result]);
  const results=j.jobs(plan).map(job=>evaluation(job));
  const review=envelope('review',{...plan,results});
  const {reviewDigest}=j.append([review]).receipts[0].result;
  j.append([envelope('approve',{at:qaAt,id:'qa',start,operator:'reviewer',reviewDigest})]);
  const settle=envelope('settle',{at:settleAt,start,reviewDigest,proofs:[stake(settleAt,member)]});
  return {j,settle};
}
function memory(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  return db;
}
function verifyBalance(j,earn,liquid) {
  assert.equal(j.earnBalance(member,meme),earn);
  assert.deepEqual(j.rewardVault(member,meme,settleAt).earn,{claimable:earn,claimed:liquid});
  assert.equal(j.stakeBalance(meme,member,settleAt).liquid,liquid);
  assert.equal(j.stakeBalance(meme,member,settleAt).weight,amount);
}
function claim(units) {
  return envelope('claim',{at:settleAt,id:'payout',sessionWallet:member,wallet:member,meme,amount:units},2);
}

test('claim and liquid credit share a commit, survive lost response and restart, and cannot be re-keyed',t=>{
  const dir=mkdtempSync(join(tmpdir(),'studio-combined-'));
  const path=join(dir,'fixture.sqlite');
  let db=new DatabaseSync(path);
  t.after(()=>{db.close();unlinkSync(path);rmdirSync(dir);});
  const {j,settle}=prepare(db);
  j.append([settle]);
  const earned=j.earnBalance(member,meme);
  assert.equal(j.report(start).budgets[0].paid,String(earned));
  assert.ok(earned>1n);
  const pay=claim(earned-1n);
  const first=j.append([pay]);
  assert.equal(first.receipts[0].credit.result.liquid,earned-1n);
  verifyBalance(j,1n,earned-1n);
  db.close();
  db=new DatabaseSync(path);
  const recovered=openCombinedJournal(db,{expectedHead:first.head});
  assert.deepEqual(recovered.append([pay]),first);
  verifyBalance(recovered,1n,earned-1n);
  assert.throws(()=>recovered.append([{...pay,eventId:'rename',order:3}]),/already recorded/);
  const last=openCombinedJournal(db,{expectedHead:first.head});
  last.append([{...pay,eventId:'final',order:3,body:{...pay.body,amount:1n,id:'tail'}}]);
  verifyBalance(last,0n,earned);
});

test('Earn receipt aliases cannot fund a second credit in either order, including after recovery',t=>{
  const db=memory(t);
  const {j,settle}=prepare(db);
  const {head}=j.append([settle]);
  const earned=j.earnBalance(member,meme), pay=claim(earned);
  const aliases=[pay.eventId,pay.body.id,digest(['10x.studio.combined.earn.v2','credit',pay.body.id])];
  const transfer=(evidence,order)=>({...base[3],at:settleAt,slot:settleAt,order,
    amount:earned,eventId:'other',evidence});
  const restore=expectedHead=>openCombinedJournal(db,{expectedHead});
  for(const evidence of aliases) {
    const prior=restore(head);
    assert.throws(()=>prior.append([transfer(evidence,2),{...pay,order:3}]),/already recorded/);
    verifyBalance(restore(head),earned,0n);
  }
  const posted=restore(head).append([pay]);
  for(const evidence of aliases) {
    assert.throws(()=>restore(posted.head).append([transfer(evidence,3)]),/already recorded/);
    verifyBalance(restore(posted.head),0n,earned);
  }
  assert.deepEqual(restore(posted.head).append([pay]),posted);
});

test('simulated SQLite interruption after both in-memory postings rolls the whole claim back',t=>{
  const db=memory(t);
  const {j,settle}=prepare(db);
  const head=j.append([settle]).head;
  const earned=j.earnBalance(member,meme);
  db.exec("CREATE TEMP TRIGGER offline BEFORE INSERT ON studio_rewards WHEN NEW.event_id='claim' BEGIN SELECT RAISE(ABORT, 'offline'); END");
  assert.throws(()=>j.append([claim(earned)]),/offline/);
  assert.throws(()=>j.earnBalance(member,meme),/Reopen/);
  db.exec('DROP TRIGGER offline');
  const restored=openCombinedJournal(db,{expectedHead:head});
  verifyBalance(restored,earned,0n);
  restored.append([claim(earned)]);
  verifyBalance(restored,0n,earned);
});

test('cross-domain inputs must match recorded stake and sequence, including after a partial exit',t=>{
  const db=memory(t);
  const {j,settle}=prepare(db);
  const head=j.append([{kind:'unstake',...position,amount:1n,at:settleAt,slot:settleAt,order:0,eventId:'exit'}]).head;
  assert.throws(()=>j.append([settle]),/Stake proof differs/);
  let recovered=openCombinedJournal(db,{expectedHead:head});
  assert.throws(()=>recovered.append([{...settle,slot:settleAt+1}]),/Stake proof differs/);
  recovered=openCombinedJournal(db,{expectedHead:head});
  settle.body.proofs[0].units-=1n;
  recovered.append([settle]);
  assert.equal(recovered.report(start).winners,0);
  assert.equal(recovered.earnBalance(member,meme),0n);
  assert.equal(recovered.stakeBalance(meme,member,settleAt).liquid,1n);
});

test('rejects caller-supplied launches, Card levels, phantom stake, direct credits and replay across modes',t=>{
  const db=memory(t);
  assert.throws(()=>openCombinedJournal(db).append([
    envelope('open',{at:start,start,memes:[{id:meme,launch:start}]}),
  ]),/Launch budgets/);
  assert.throws(()=>openCombinedJournal(db).append(base.slice(1)),/No open week/);
  const {head}=openCombinedJournal(db).append(base);
  const restore=()=>openCombinedJournal(db,{expectedHead:head});
  assert.throws(()=>openJournal(db,{expectedHead:head}),/Unsupported observation/);
  const post=entry();
  post.body.cards=submission(42,{at:start+DAY,level:10}).cards;
  assert.throws(()=>restore().append([post]),/Card ownership/);
  delete post.body.cards;
  post.body.stake.units+=1n;
  assert.throws(()=>restore().append([post]),/Stake proof differs/);
  assert.throws(()=>restore().append([{...base[3],eventId:'bad',order:6,source:'claimed-earn'}]),/settled Earn/);
  assert.equal(restore().append([entry()]).receipts[0].result.level,1);
});

test('entry tampering, omitted rows and edits to reviewed text break recovery',t=>{
  const db=memory(t);
  const {j}=prepare(db);
  const expectedHead=j.checkpoint().head;
  assert.throws(()=>openCombinedJournal(db,{founder:member,expectedHead}),/receipt/);
  db.exec("UPDATE studio_rewards SET request=replace(request,'synthetic contribution','edited contribution') WHERE event_id='submit'");
  assert.throws(()=>openCombinedJournal(db,{expectedHead}),/receipt/);
  db.exec("DELETE FROM studio_rewards WHERE seq=1");
  assert.throws(()=>openCombinedJournal(db,{expectedHead}),/sequence/);
});

test('oversized review packets fail before modifying the store',t=>{
  const j=openCombinedJournal(memory(t));
  const {head}=j.checkpoint();
  assert.throws(()=>j.append([envelope('review',{at:start,text:'x'.repeat(1_048_576)})]),/large/);
  assert.equal(j.checkpoint().head,head);
});

test('unpaid presale or Earn releases do not expand the separate generic allowance',t=>{
  const db=memory(t);
  const head=openCombinedJournal(db).append(base.slice(0,3)).head;
  const at=start+1;
  const transfer={...base[3],amount:RESERVES.liquidity,at,slot:at};
  assert.throws(()=>openCombinedJournal(db,{expectedHead:head}).append([
    {...transfer,amount:transfer.amount+1n},
  ]),/encroach/);
  const j=openCombinedJournal(db,{expectedHead:head});
  const {head:paid}=j.append([transfer,
    {...transfer,order:5,evidence:'vest',eventId:'vest',source:'claimed-presale',amount:1n},
  ]);
  assert.equal(j.stakeBalance(meme,member,at).liquid,transfer.amount+1n);
  assert.throws(()=>j.append([{...transfer,order:6,evidence:'late',eventId:'late',amount:1n}]),/encroach/);
  assert.equal(openCombinedJournal(db,{expectedHead:paid}).stakeBalance(meme,member,at).liquid,transfer.amount+1n);
});

test('Earn-only writes advance the minimum permissible balance, audit and job time',t=>{
  const {j}=prepare(memory(t));
  assert.throws(()=>j.audit(meme,start+1),/Historical/);
  assert.throws(()=>j.cardBalance(meme,'unminted',start+1),/Historical/);
  assert.throws(()=>j.stakeBalance(meme,member,start+1),/Historical/);
  assert.throws(()=>j.jobs({at:start+1}),/Historical/);
  assert.equal(j.stakeBalance(meme,member,qaAt).weight,amount);
});

test('one combined slot has one time across Earn and financial operations', () => {
  const db = new DatabaseSync(':memory:');
  try {
    const journal = openCombinedJournal(db);
    const {head}=journal.append([base[0]]);
    assert.throws(() => journal.append([{ ...base[1], at: start + 1 }]), /ambiguous combined/);
    const recovered = openCombinedJournal(db, {expectedHead: head});
    assert.equal(recovered.append(base.slice(1)).receipts.length, base.length - 1);
  } finally { db.close(); }
});
