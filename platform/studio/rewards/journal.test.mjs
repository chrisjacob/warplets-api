import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAY, TOKEN } from '../economics.mjs';
import { openJournal } from './journal.mjs';

const start=1_800_000_000;
const base=[
  {kind:'open',at:start,id:'one',priceLamports:10_000_000n,founding:true,opensAt:start},
  {kind:'launch',at:start,id:'one',successful:true},
  {kind:'credit',at:start,meme:'one',wallet:'A',amount:TOKEN,source:'received',evidence:'origin'},
  {kind:'stake',at:start,meme:'one',wallet:'A',amount:TOKEN},
  {kind:'mint',at:start,id:'one',assetId:'card',owner:'A',paidLamports:10_000_000n,
    draw:{proofId:'f'.repeat(64),ticket:1,attributes:{model:'A',backdrop:'B',symbol:'C'}}},
].map((e,i)=>({...e,eventId:'event'+i,slot:i+1,order:0}));
const claim={kind:'claimCard',at:start+DAY,meme:'one',wallet:'A',assetId:'card',version:1,
  amount:TOKEN,eventId:'claim',slot:6,order:0};
function memory(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  return db;
}
test('durable paid history survives process recovery. Retry after a lost reply never duplicates payment',t=>{
  const dir=mkdtempSync(join(tmpdir(),'reward-journal-'));
  const path=join(dir,'sample.sqlite');
  const db=new DatabaseSync(path);
  const journal=openJournal(db,{founder:'A'});
  const first=journal.append([...base,claim]);
  const audit=journal.audit('one',start+DAY);
  assert.equal(audit.cards.paid,TOKEN);
  assert.equal(audit.founder.liquid,TOKEN);
  db.close();
  const restored=new DatabaseSync(path);
  t.after(()=>{restored.close();unlinkSync(path);rmdirSync(dir);});
  assert.throws(()=>openJournal(restored,{expectedHead:first.head}),/receipt/);
  const next=openJournal(restored,{expectedHead:first.head,founder:'A'});
  assert.deepEqual(next.append([...base,claim]),first);
  assert.deepEqual(next.audit('one',start+DAY),audit);
  assert.equal(next.cardBalance('one','card',start+DAY).paid,TOKEN);
  assert.equal(next.stakeBalance('one','A',start+DAY).weight,TOKEN);
  assert.throws(()=>next.append([{...claim,amount:1n}]),/Conflicting/);
  assert.equal(next.checkpoint().count,6);
});

test('rollback protects claims and prevents stale reads after a failure between two observations',t=>{
  const db=memory(t);
  const journal=openJournal(db);
  const {head}=journal.append(base);
  assert.throws(()=>journal.append([claim,{...claim,eventId:'bad',slot:7,version:2}]),/Owner/);
  assert.throws(()=>journal.audit('one',start+DAY),/Reopen/);
  const recovery=openJournal(db,{expectedHead:head});
  assert.equal(recovery.cardBalance('one','card',start+DAY).paid,0n);
  assert.equal(recovery.append([claim]).count,6);
});

test('concurrent projections reject stale writes. Truncation, altered events and attempted legacy use fail',t=>{
  const db=memory(t);
  const one=openJournal(db),two=openJournal(db);
  const before=one.append(base);
  assert.throws(()=>two.append(base),/Stale/);
  assert.throws(()=>two.checkpoint(),/Stale/);
  const after=one.append([claim]);
  db.exec('DELETE FROM studio_rewards WHERE seq=6');
  assert.throws(()=>openJournal(db,{expectedHead:after.head}),/independent/);
  db.exec("UPDATE studio_rewards SET request=replace(request,'origin','other') WHERE seq=3");
  assert.throws(()=>openJournal(db,{expectedHead:before.head}),/receipt/);
  db.exec('CREATE TABLE legacy(id TEXT PRIMARY KEY)');
  assert.throws(()=>openJournal(db),/isolated/);
});

test('ambiguous commit can be recovered only under the retained or recomputed exact head',t=>{
  const db=memory(t);
  const journal=openJournal(db);
  const prior=journal.append(base);
  const offline=openJournal(memory(t));
  const planned=offline.append([...base,claim]);
  journal.append([claim]); // deliberately lose the return value
  assert.throws(()=>openJournal(db,{expectedHead:prior.head}),/independent/);
  const recovered=openJournal(db,{expectedHead:planned.head});
  assert.equal(recovered.append([claim]).head,planned.head);
  assert.equal(recovered.audit('one',start+DAY).cards.paid,TOKEN);
});
