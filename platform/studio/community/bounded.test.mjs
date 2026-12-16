import test from 'node:test';
import assert from 'node:assert/strict';
import {community} from './service.mjs';
import {account,identity} from './identity.mjs';
import {DAY,scorePost} from './earn.mjs';
import {interact,publish,postById,postReference,remove,scoreForAuthor} from './publish.mjs';
import {readCommunity} from './feed.mjs';

const at=Date.UTC(2026,11,17,1);
const text='A paper space station drifts between the stars.';
function setup(t){
  const instance=community(':memory:',()=>at);
  t.after(()=>instance.close());
  const db=instance.db;
  const person=i=>identity(db,account(db,'user'+i,'google',at,'writer'+i));
  const owner=person('owner');
  const body={text,tags:['ring'],cc0:true};
  const {id}=publish(db,owner,body,at);
  const read=()=>JSON.parse(postById(db,id).candidate);
  return {db,owner,person,body,id,read};
}

test('T12 late social counts are reversible without reading article text or rewriting closed scoring records',t=>{
  const {db,owner,person,id}=setup(t);
  const viewer=person('reader');
  const click=(active,time)=>interact(db,viewer,{id,revision:1,kind:'like',active},time);
  assert.deepEqual({...postReference(db,id)},{id,person:owner.id,revision:1});
  click(true,at+DAY-1);
  const frozen=postById(db,id).candidate;
  db.exec(`CREATE TEMP TRIGGER keep_candidate BEFORE UPDATE OF candidate ON posts
    BEGIN SELECT RAISE(ABORT,'closed scoring'); END`);
  click(false,at+DAY);
  assert.equal(postById(db,id).likes,0);
  click(true,at+DAY+1);
  click(true,at+DAY+2);
  const after=postById(db,id);
  assert.equal(after.likes,1);
  assert.equal(after.candidate,frozen);
  assert.equal(db.prepare('SELECT count(*) n FROM reactions WHERE post=?').get(id).n,1);
  db.prepare("INSERT INTO relations VALUES(?,?,'block')").run(owner.id,viewer.id);
  assert.throws(()=>click(false,at+DAY+3),/Reopen/);
  assert.equal(postById(db,id).likes,1);
  db.prepare('UPDATE posts SET removed=1 WHERE id=?').run(id);
  assert.equal(postReference(db,id),undefined);
});

test('T12–13 exact scores and reversible Like totals remain bounded under heavy viewer activity',t=>{
  const {db,owner,person,id,read}=setup(t);
  const people=Array.from({length:512},(_,i)=>person(i));
  const oracle=read();
  const event=(i,kind='like',active=true,now=at+1)=>{
    const who=people[i];
    interact(db,who,{id,revision:1,kind,active},now);
    if(now>=at+DAY)return;
    if(kind==='view'){
      if(!oracle.views.includes(who.id)&&oracle.views.length<100)oracle.views.push(who.id);
    }else if(!active)oracle.likes=oracle.likes.filter(key=>key!==who.id);
    else if(!oracle.likes.includes(who.id))oracle.likes.push(who.id);
  };
  function verify(){
    const c=read();
    assert(c.views.length<=100&&c.likes.length<=157);
    assert.deepEqual(scoreForAuthor(c,at+DAY),scorePost(oracle,at+DAY));
  }
  for(let i=0;i<512;i++)event(i);
  verify();
  assert.equal(read().likes.length,57);
  for(let i=511;i>=0;i--)event(i,'view');
  verify();
  assert.equal(read().likes.length,157);
  assert.equal(read().views.length,100);
  const mine=readCommunity(db,owner,{page:'earn'},at+3,{},{}).mine[0];
  assert.equal(mine.score.eligibleLikes,512);
  assert.equal(mine.score.sampleLikes,100);
  // First undo IDs held in the compact reserve. Then drain through the
  // saturation point, including members of the rate sample and duplicate undos.
  for(let i=0;i<57;i++)event(i,'like',false);
  for(let i=511;i>=57;i--){
    event(i,'like',false);
    if(i%17===0)verify();
  }
  event(0,'like',false);
  verify();
  for(let i=0;i<8;i++)event(i);
  verify();
  const before=read();
  event(0,'like',false,at+DAY);
  event(100,'like',true,at+DAY+1);
  assert.deepEqual(read(),before);
  assert.equal(postById(db,id).likes,8);
});

test('T06 and T13 a removed or edited response promotes the next creator only on its original revision',t=>{
  const {db,owner,person,body,id,read}=setup(t);
  const users=Array.from({length:8},(_,i)=>person(i));
  const reply=(i,n=1)=>publish(db,users[i],{
    ...body,parent:id,text:'A different spaceship collects the starlight '+i+' time '+n
  },at+1).id;
  const ids=users.map((_,i)=>reply(i));
  const repeat=reply(0,2);
  assert.equal(read().responses.length,5);
  remove(db,users[0].id,ids[0],at+2);
  assert(read().responses.includes(users[0].id));
  const order=read().responses;
  remove(db,users[0].id,repeat,at+3);
  assert.equal(read().responses.length,5);
  assert(!read().responses.includes(users[0].id));
  assert(read().responses.some(id=>!order.includes(id)));
  for(let i=1;i<5;i++)remove(db,users[i].id,ids[i],at+4);
  assert.equal(read().responses.length,3);
  publish(db,users[6],{...body,edit:ids[6],revision:1,text:'Night sky.'},at+5);
  assert.equal(read().responses.length,2);
  // Even a tied timestamp cannot revive earlier responses.
  const extra=publish(db,users[7],{...body,parent:id,text:'At the same instant we also hear a call.'},at+6).id;
  publish(db,owner,{...body,edit:id,revision:1,text:text+' And meets a comet.'},at+6);
  assert.deepEqual(read().responses,[]);
  remove(db,users[7].id,ids[7],at+7);
  assert.deepEqual(read().responses,[]);
  publish(db,users[7],{...body,edit:extra,revision:1,text:'The new call comes from far beyond the comet.'},at+8);
  assert.deepEqual(read().responses,[users[7].id]);
});
