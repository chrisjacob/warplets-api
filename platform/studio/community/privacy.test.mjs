import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {community} from './service.mjs';
import {identity,account} from './identity.mjs';
import {publish} from './publish.mjs';
import {DAY} from './earn.mjs';
import {auditLedger} from './claims.mjs';

// Independent SQLite connections, challenge maps and session maps. Every alias,
// wallet proof, contribution and reward belongs exclusively to this fixture.
function pair(t) {
  const folder=mkdtempSync(join(tmpdir(),'10x-profile-test-'));
  const file=join(folder,'sample.sqlite');
  let now=Date.UTC(2026,11,16,12);
  const controls={};
  const a=community(file,()=>now,controls),b=community(file,()=>now,controls);
  t.after(()=>{
    a.close();b.close();
    rmSync(file,{force:true});rmdirSync(folder);
  });
  return {a,b,controls,tick:(n=1)=>now+=n};
}

const ask=(lab,name,recovery=false)=>lab.handle('',{kind:'challenge',ageConfirmed:true,provider:'email',name,recovery}).data.challenge;
const answer=c=>({challenge:c.id,pin:c.pin,approved:true});
function verify(lab,c) {
  const {token,data}=lab.handle('',{kind:'verify',...answer(c)});
  const send=(kind,fields={},context={page:'earn'})=>
    lab.handle(token,{kind,revisionKey:data.revisionKey,context,...fields}).data;
  const wallet=()=>send('challengeWallet',{wallet:'Comet',disclosed:true}).challenge;
  return {id:data.me.id,send,wallet};
}
const login=(lab,name,recovery=false)=>verify(lab,ask(lab,name,recovery));
const post={text:'How would a tiny robot carry a telescope through the rain?',tags:['nova'],cc0:true};
const history=(lab,id)=>lab.db.prepare('SELECT ledger FROM history WHERE person=?').get(id)?.ledger;

test('T02, T17 · recovery invalidates earlier login, recovery and wallet challenges before a claim',t=>{
  const {a,b,tick}=pair(t);
  const first=login(a,'NovaMap');
  const {awards}=first.send('rehearse');
  const ids=[awards.find(line=>line.status==='unclaimed').id];
  const staleLogin=ask(a,'NovaMap'),staleRecovery=ask(a,'NovaMap',true);
  const wallet=first.wallet();
  tick();
  login(b,'NovaMap',true);
  tick();
  assert.throws(()=>verify(a,staleLogin),/profile changed|expired/i);
  assert.throws(()=>verify(a,staleRecovery),/profile changed|expired/i);
  const fresh=login(a,'NovaMap');
  assert.throws(()=>fresh.send('verify',answer(wallet)),/profile changed|expired/i);
  assert.equal(fresh.send('read').me.wallet,null);
  assert.throws(()=>fresh.send('quote',{ids}),/wallet/);
  fresh.send('verify',answer(fresh.wallet()));
  const quote=fresh.send('quote',{ids}).quote;
  const paid=fresh.send('claim',{quoteId:quote.id,index:0,outcome:'confirmed'});
  assert.equal(paid.awards.find(line=>line.id===ids[0]).status,'claimed');
  const expired=first.send('read');
  assert.ok(!expired.me&&!expired.quote);
  assert.deepEqual(expired.awards,[]);
});

test('T02 · repeated recovery at one clock tick revokes other processes, including legacy sessions',t=>{
  const {a,b,tick}=pair(t);
  const artist=login(a,'OrbitLines');
  const {awards}=artist.send('rehearse');
  const id=artist.id;
  const oldHistory=history(a,id);
  // Existing timestamp-only profiles acquire a private generation on the next recovery.
  const stamp=tick();
  a.db.prepare('UPDATE people SET recovered=? WHERE id=?').run(stamp,id);
  const legacy=login(a,'OrbitLines');
  assert.equal(legacy.send('read').awards.length,awards.length);
  const recovered=login(b,'OrbitLines',true);
  assert.ok(!legacy.send('read').me);
  const other=login(b,'OrbitLines'); // ordinary sign-in in the same millisecond
  assert.equal(recovered.send('read').me.id,id);
  const newer=login(a,'OrbitLines',true);
  assert.equal(newer.send('read').me.recovered,stamp);
  for(const old of [recovered,other]) {
    assert.throws(()=>old.send('publish',post),/profile changed/);
    const view=old.send('read');
    assert.deepEqual(view.awards,[]);
    assert.ok(!view.me&&!view.quote&&!view.revisionKey);
  }
  assert.equal(history(b,id),oldHistory);
  assert.doesNotMatch(JSON.stringify(newer.send('read')),/recoveryStamp/);
});

test('T02, T11 · a wallet challenge belongs to its original session and wallet state',t=>{
  const {a,tick}=pair(t);
  const first=login(a,'SolarClock'),second=login(a,'SolarClock');
  const c=first.wallet();
  assert.throws(()=>second.send('verify',answer(c)),/profile changed|expired/i);
  const stale=first.wallet();
  tick();
  second.send('verify',answer(second.wallet()));
  tick();
  assert.throws(()=>first.send('verify',answer(stale)),/profile changed|expired/i);
  const prior=first.wallet();
  first.send('logout');
  const later=login(a,'SolarClock');
  assert.throws(()=>later.send('verify',answer(prior)),/profile changed|expired/i);
  assert.equal(later.send('verify',answer(later.wallet())).me.wallet,'Comet');
});

test('T02 · alias reuse never transfers pending proofs, media, history, drafts or profile actions',async t=>{
  const {a,b,controls,tick}=pair(t);
  const registration=ask(b,'InkHarbour');
  const original=login(a,'InkHarbour');
  assert.throws(()=>verify(b,registration),/profile changed|expired/i);
  const oldLogin=ask(b,'inkharbour'),oldRecovery=ask(b,'InkHarbour',true);
  const mirror=login(b,'InkHarbour');
  const image=original.send('image',{width:1,height:1,data:'AAAA'}).image;
  const url=new URL('http://127.0.0.1/api/studio/community/image/'+image);
  const media=()=>b.http(new Request(url),url);
  const article=original.send('publish',{...post,media:[image]});
  assert.equal((await media()).status,200);
  controls.paused=true;
  const queued=original.send('publish',{...post,text:'A very small book of stories about a giant telescope.'});
  original.send('rehearse');
  const retained=history(a,original.id);
  assert.equal(original.send('deleteAccount',{confirm:'InkHarbour'}).closed,true);
  assert.equal((await media()).status,404);
  tick();
  const next=login(a,'InkHarbour');
  assert.notEqual(next.id,original.id);
  assert.throws(()=>verify(b,oldLogin),/profile changed|expired/i);
  assert.throws(()=>verify(b,oldRecovery),/profile changed|expired/i);
  assert.throws(()=>mirror.send('queued',{id:queued.receipt}),/profile changed/i);
  assert.throws(()=>next.send('queued',{id:queued.receipt}),/no longer/i);
  assert.deepEqual(next.send('read').awards,[]);
  assert.equal(next.send('read',{}, {creator:original.id}).creator,undefined);
  assert.equal(next.send('read',{}, {post:article.id}).post,undefined);
  assert.deepEqual(next.send('read',{}, {page:'profile'}).queue,[]);
  assert.equal(history(b,original.id),retained);
  assert.ok(b.db.prepare('SELECT notice FROM revisions WHERE post=? AND revision=1').get(article.id).notice);
});

test('T16–17 · pending claims must be reconciled before the first step of profile closure',t=>{
  const {a,b}=pair(t);
  const first=login(a,'PaperOrbit');
  const mirror=login(b,'PaperOrbit');
  const published=first.send('publish',post);
  const {awards}=first.send('rehearse');
  first.send('verify',answer(first.wallet()));
  const ids=[awards.find(line=>line.status==='unclaimed').id];
  const quote=first.send('quote',{ids}).quote;
  const result=first.send('claim',{quoteId:quote.id,index:0,outcome:'pending'});
  const batch=result.awards.find(line=>line.id===ids[0]).attempt;
  const pending=history(b,first.id);
  assert.throws(()=>mirror.send('deleteAccount',{confirm:'PaperOrbit'}),/Earn.*Claims.*Reconcile batch/);
  assert.equal(history(a,first.id),pending);
  assert.equal(first.send('read',{}, {post:published.id}).post.text,post.text);
  mirror.send('resolve',{batch});
  assert.equal(first.send('deleteAccount',{confirm:'PaperOrbit'}).closed,true);
  const ledger=JSON.parse(history(a,first.id));
  auditLedger(ledger);
  assert.equal(ledger.attempts.length,1);
  assert.equal(ledger.attempts[0].status,'confirmed');
  assert.deepEqual(mirror.send('read').awards,[]);
});

test('T02 · bounded profile closure requires a continuation only beyond fifty posts',t=>{
  const at=Date.UTC(2026,11,16,12);
  const lab=community(':memory:',()=>at);
  t.after(()=>lab.close());
  const {db}=lab;
  for(const size of [50,51]) {
    const name='Chapter'+size;
    const id=account(db,name,'email',at-60*DAY);
    for(let n=0;n<size;n++) {
      const item={...post,text:'A fictional journey through '+size+' constellations, chapter '+n};
      assert.equal(publish(db,identity(db,id),item,at-(size-n)*DAY).action,'approve');
    }
    const author=login(lab,name);
    const response=author.send('deleteAccount',{confirm:name});
    if(size===50)assert.equal(response.closed,true);
    else {
      assert.equal(response.more,true);
      assert.equal(author.send('read',{}, {page:'profile'}).posts.length,1);
      assert.equal(author.send('deleteAccount',{confirm:name}).closed,true);
    }
    assert.ok(!author.send('read').me);
    assert.equal(db.prepare('SELECT 1 FROM posts WHERE person=? AND removed=0 LIMIT 1').get(id),undefined);
    assert.equal(identity(db,id),undefined);
  }
});

test('T17 · a backwards local clock cannot make previous wallet proof count as fresh',t=>{
  const {a,b,tick}=pair(t);
  const first=login(a,'QuietHarbour');
  first.send('verify',answer(first.wallet()));
  tick(-1);
  assert.throws(()=>login(b,'QuietHarbour',true),/clock/);
  tick(2);
  const restored=login(b,'QuietHarbour',true);
  const {me}=restored.send('read');
  assert.ok(me.linked<me.recovered);
  assert.ok(!first.send('read').me);
});
