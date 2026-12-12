import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {canonicalJson} from '../../security/canonical.mjs';
import {transaction} from '../../storage/database.mjs';
import {initPages,prepareStorage,loadRequest,copyPages,writePages} from './pages.mjs';

function store(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE studio_rewards(seq INTEGER PRIMARY KEY); INSERT INTO studio_rewards VALUES(1)');
  initPages(db);
  return db;
}
function fixture() {
  // Variable-width UTF-8 straddles the byte-oriented page boundary.
  const body={at:91,signals:Array(300).fill('✳'.repeat(1717)),results:[]};
  const event={eventId:'large',slot:7,order:1,kind:'earn',action:'review',body};
  const request=canonicalJson(event);
  const {stored,bytes}=prepareStorage(event,request,true);
  return {event,request,bytes,row:{seq:1,request:stored}};
}

test('byte-exact large storage survives a Card recovery prefix copy and rejects a changed cutoff',t=>{
  const db=store(t),copy=store(t);
  const {bytes,row,request}=fixture();
  assert.throws(()=>writePages(db,1,bytes),/Atomic/);
  transaction(db,()=>writePages(db,1,bytes));
  transaction(copy,()=>copyPages(db,copy,1));
  assert.equal(loadRequest(copy,row).request,request);
  const info=JSON.parse(row.request);
  info.body.at++;
  assert.throws(()=>loadRequest(copy,{...row,request:canonicalJson(info)}),/header/);
});

test('missing, extra, truncated or overwritten pages cannot be replayed as complete evidence',t=>{
  const db=store(t);
  const {row,bytes}=fixture();
  transaction(db,()=>writePages(db,1,bytes));
  for (const sql of [
    'DELETE FROM studio_reward_pages WHERE part=2',
    'UPDATE studio_reward_pages SET payload=zeroblob(length(payload)) WHERE part=0',
    'UPDATE studio_reward_pages SET payload=substr(payload,1,42) WHERE part=3',
    'INSERT INTO studio_reward_pages VALUES (1,50,zeroblob(1))',
  ]) {
    db.exec('BEGIN');
    db.exec(sql);
    assert.throws(()=>loadRequest(db,row),/page/);
    db.exec('ROLLBACK');
  }
});

test('an aggregate name never exempts an individual post, result or metadata from bounds',()=>{
  const {event,request}=fixture();
  assert.throws(()=>prepareStorage(event,request,false),/single/);
  for (const large of [
    {...event,action:'submit'},
    {...event,body:{...event.body,results:['x'.repeat(16_384)]}},
    {...event,body:{...event.body,operator:'x'.repeat(16_384)}},
  ]) assert.throws(()=>prepareStorage(large,canonicalJson(large),true),/large/);
});
