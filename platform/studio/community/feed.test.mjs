import test from 'node:test';
import assert from 'node:assert/strict';
import {community} from './service.mjs';
import {identity,profile,publicProfiles,snapshot,challenges} from './identity.mjs';
import {readCommunity} from './feed.mjs';
import {freshness} from './rules.mjs';
import {weekStart} from './earn.mjs';

const now=Date.UTC(2026,11,16,12);
function setup(t){
  const instance=community(':memory:',()=>now);
  t.after(()=>instance.close());
  const db=instance.db;
  const viewer=identity(db,'studio-1');
  const author='studio-0';
  const relation=(from,to,kind)=>db.prepare('INSERT INTO relations VALUES(?,?,?)').run(from,to,kind);
  const read=(q,who=viewer,at=now)=>readCommunity(db,who,q,at,{},{});
  return {db,viewer,author,relation,read};
}

test('T01–02 batched profiles preserve direct links, following, mute, two-way blocks and closed accounts',t=>{
  const {db,viewer,author,relation,read}=setup(t);
  const context={post:'lunar-relay'};
  db.prepare('INSERT INTO moderation VALUES(?,?,?,?,?,?,?)').run('draft',viewer.id,now,'correct','Check format','test','{}');
  assert.equal(read({page:'inbox'}).queue[0].id,'draft');
  const following=()=>read({feed:'following'}).posts.map(p=>p.id);
  assert.deepEqual(following(),[]);
  relation(viewer.id,author,'follow');
  assert.deepEqual(following(),['lunar-relay']);
  assert.equal(read({creator:author}).creator.following,true);
  relation(viewer.id,author,'mute');
  assert.deepEqual(following(),[]);
  assert.equal(read(context).post.author.muted,true);
  assert.equal(read(context,null).post.author.muted,false);
  relation('studio-2',viewer.id,'block');
  assert.deepEqual(read(context).posts,[]);
  assert.equal(read({post:'race-day'}).post,undefined);
  relation(viewer.id,author,'block');
  assert.equal(read(context).post,undefined);
  assert.equal(read({creator:author}).creator,undefined);
  assert.equal(read(context,null).posts[0].id,'race-day');
  db.prepare('UPDATE people SET deleted=1 WHERE id=?').run(author);
  assert.equal(read(context,null).post,undefined);
  assert.equal(read({post:'race-day'},null).parent,undefined);
  assert.equal(read({page:'inbox'}).controls.length,0);
  assert.throws(()=>publicProfiles(db,Array.from({length:41},(_,i)=>String(i)),viewer.id,now));
});

test('T02 and T17 empty cutoff shows current posts and recovery never creates a new alias',t=>{
  const {db,read}=setup(t);
  assert.deepEqual(read({before:0}),read({}));
  const proofs=challenges();
  const result=proofs.ask(null,{name:'missing',kind:'challenge',ageConfirmed:true,recovery:true,provider:'email'},now);
  assert.throws(()=>proofs.verify(db,null,{challenge:result.id,pin:result.pin},now),/existing profile/);
  assert.equal(db.prepare('SELECT id FROM people WHERE name=?').get('missing'),undefined);
});

test('T06 the current revision owns the Like and only the author receives its score',t=>{
  const {db,viewer,author,read}=setup(t);
  const context={post:'lunar-relay'};
  db.prepare('INSERT INTO reactions VALUES(?,?,?,?,?)').run(context.post,1,'like',viewer.id,now);
  assert.equal(read(context).post.liked,true);
  assert.equal(read(context).post.score,null);
  assert.equal(read(context,null).post.liked,false);
  assert.ok(read(context,identity(db,author)).post.score.raw>0);
  db.prepare('UPDATE posts SET revision=2 WHERE id=?').run(context.post);
  assert.equal(read(context).post.liked,false);
});

test('participation v3 keeps stake in For You and a full exit removes the weight immediately',t=>{
  const {db,read}=setup(t);
  // Mature the fixtures out of the reserved newcomer slots and compare
  // two authors with the same engagement at slightly different times.
  db.prepare('UPDATE posts SET views=20').run();
  db.prepare('UPDATE people SET wallet=?,linked=? WHERE id=?').run('Aurora',now,'studio-3');
  const ids=q=>read(q).posts.map(p=>p.id);
  const latest=ids({feed:'latest'});
  const creator=identity(db,'studio-3');
  const active=read({feed:'you'},creator);
  assert.equal(active.boost,true);
  const promoted=active.posts.find(p=>p.id==='planetarium');
  assert.equal(promoted.author.discovery.weight,1.1);
  assert.ok(active.posts.indexOf(promoted)<latest.indexOf('planetarium'));
  const stake=JSON.parse(db.prepare('SELECT positions FROM wallets WHERE id=?').get('Aurora').positions);
  db.prepare('UPDATE wallets SET positions=? WHERE id=?').run(
    JSON.stringify(stake.map(p=>({...p,quantity:0,at:now}))),'Aurora');
  const exited=read({feed:'you'},creator);
  const ordinary=exited.posts.find(p=>p.id==='planetarium');
  assert.equal(ordinary.author.discovery.weight,1);
  assert.ok(exited.posts.indexOf(ordinary)>active.posts.indexOf(promoted));
  assert.deepEqual(ids({feed:'latest'}),latest);
  assert.ok(promoted.score);
  assert.deepEqual(ordinary.score,promoted.score);
});

test('T09–11 one public Level, private availability, no stale boost and no implicit secondary ownership cap',t=>{
  const {db,viewer,author,read}=setup(t);
  const wallet='Aurora';
  db.prepare('UPDATE people SET wallet=?,linked=? WHERE id=?').run(wallet,now,author);
  const person=identity(db,author);
  const context={post:'lunar-relay'};
  const active=read(context).post.author;
  assert.deepEqual(active,{...profile(db,person,now),following:false,muted:false});
  for(const key of ['provider','stats','settings','cards','usable','breakdown','linked'])assert(!(key in active));
  assert.equal(active.discovery.weight,1.1);
  assert.equal(active.highest,8);
  assert.equal(read(context,viewer,now+freshness).post.author.discovery.weight,1);
  assert.equal(readCommunity(db,viewer,context,now,{boost:false},{}).post.author.discovery.weight,1);
  const award=db.prepare('INSERT INTO entitlement VALUES(?,?,?,?)');
  const add=db.prepare('INSERT INTO cards VALUES(?,?,?,1)');
  for(let i=0;i<100;i++) {
    add.run('loan'+i,wallet,9);
    award.run(weekStart(now),'card:loan'+i,viewer.id,'first');
  }
  assert.equal(read(context).post.author.highest,9);
  const me=read({page:'profile'},person).me;
  assert.equal(me.cards.length,100);
  assert.ok(me.cards.every(card=>card.status==='Used elsewhere'));
  assert.equal(me.usable.id,'orbit-1');
  assert.equal(snapshot(db,person,now,'next').level,8);
  assert.equal(read({page:'wallet',wallet}).owner.id,author);
  db.prepare('DELETE FROM wallets WHERE id=?').run(wallet);
  const missing=read(context).post.author;
  assert.equal(missing.highest,null);
  assert.equal(missing.discovery.usd,null);
  assert.equal(missing.discovery.weight,1);
});
