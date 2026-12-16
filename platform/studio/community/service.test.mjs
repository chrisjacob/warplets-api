import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {community} from './service.mjs';
import {DAY,initial} from './rules.mjs';
import memes from './memes.json' with {type:'json'};
import {delivery,defaults} from './notices.mjs';
import {weekStart} from './earn.mjs';

const sunday=Date.UTC(2026,11,13,23,50);
function setup(t,file,controls={}){
  let now=sunday;
  const service=community(file,()=>now,controls);
  t.after(()=>service.close());
  function client(name,provider='email',recovery=false){
    let token,revisionKey;
    const send=(kind,params={},context={})=>{
      const result=service.handle(token,{kind,context,revisionKey,...params});
      token=result.token;revisionKey=result.data.revisionKey;return result.data;
    };
    const prove=(kind,options)=>{
      const {challenge}=send(kind,options);
      const b={challenge:challenge.id,pin:challenge.pin,approved:true};
      const result=send('verify',b);
      assert.throws(()=>send('verify',b),/proof/);
      return result.me;
    };
    const login=()=>prove('challenge',{provider,name,recovery,ageConfirmed:true});
    const link=wallet=>prove('challengeWallet',{wallet,disclosed:true});
    const write=(text,b={})=>send('publish',{tags:['pico'],cc0:true,text,...b});
    const me=name&&login();
    return {me,login,send,link,write};
  }
  return {db:service.db,http:service.http,client,advance:n=>now+=n};
}
test('release tags preserve original topic feeds, exact matching and compact Home responses',t=>{
  const {client}=setup(t);
  const author=client('ForecastClub');
  const guest=client();
  const read=context=>guest.send('read',{},context);
  const home=read({page:'home'});
  assert.equal(home.releaseTags,true);
  assert.equal(Object.keys(home.topics).length,15);
  assert.equal(home.topics.pico[2],'Outrun the drone.');
  const ids=new Set();
  for(const brief of memes){
    const key=brief.ticker.toLowerCase();
    assert.ok(Object.hasOwn(home.topics,brief.tag),brief.ticker);
    assert.ok(!ids.has(key));
    ids.add(key);
    if(key!=='10x')assert.ok(!Object.hasOwn(home.topics,key));
    const feed=read({tag:brief.tag,meme:key});
    assert.ok(feed.posts.every(p=>p.tags.includes(key)));
  }
  const post=author.write('A drone lands on a moving train and trades delivery routes with the driver.',{tags:['fries']});
  assert.ok(post.id);
  assert.deepEqual(read({tag:'puff',meme:'fries'}).posts.map(p=>p.id),[post.id]);
  assert.deepEqual(read({tag:'fries'}).posts.map(p=>p.id),[post.id]);
  assert.equal(read({tag:'puff'}).posts.some(p=>p.id===post.id),false);
  assert.throws(()=>read({tag:'pico',meme:'fries'}),/existing topic/);
  assert.throws(()=>read({tag:'pico',meme:'unlisted'}),/existing topic/);
  assert.throws(()=>author.write('What if drones migrate like swallows?',{tags:['fries','unlisted']}),/different Memes/);
  assert.ok(read({tag:'pico'}).posts.some(p=>p.id==='lunar-relay'));
});
test('participation v3 requires an explicit adult confirmation on entry and recovery for either fixture',t=>{
  const {client,db}=setup(t);
  const guest=client();
  for(const provider of ['google','email']){
    const name=provider==='google'?'VioletVale':'CedarHill';
    for(const recovery of [false,true]){
      const request={name,provider,recovery};
      for(const ageConfirmed of [undefined,false,1,'true','18']){
        assert.throws(()=>guest.send('challenge',{...request,ageConfirmed}),/at least 18/);
      }
    }
    assert.equal(db.prepare('SELECT id FROM people WHERE name=?').get(name),undefined);
    const signed=client(name,provider);
    const recovered=client(name,provider,true);
    assert.equal(signed.me.id,recovered.me.id);
    assert.equal(signed.send('read').me,null);
    const other=provider==='email'?'google':'email';
    assert.throws(()=>client(name,other),/original sign-in method/);
    assert.equal(JSON.stringify(recovered.me).includes('ageConfirmed'),false);
  }
  assert.throws(()=>client('TealLake','unsupported'),/fictional alias/);
});

test('Avatar presets belong to the signed-in profile and stay independent of delivery preferences',t=>{
  const {client,db}=setup(t);
  const guest=client(),artist=client('NightOwl'),other=client('Sunrise');
  assert.equal(guest.send('read').avatarPresets,true);
  assert.equal(artist.me.avatar,null);
  assert.throws(()=>guest.send('avatar',{avatar:1}),/free profile/);
  assert.throws(()=>artist.send('avatar',{avatar:1,revisionKey:null}),/profile changed/);
  for(const avatar of [undefined,null,false,{},[1],'1','https://example.invalid/icon',-1,1.5,16]){
    assert.throws(()=>artist.send('avatar',{avatar}),/available avatar/);
  }
  assert.equal(artist.send('read').me.avatar,null);
  const picked=artist.send('avatar',{avatar:0,id:other.me.id}).me;
  assert.deepEqual(picked,{...artist.me,avatar:0});
  assert.equal(other.send('read').me.avatar,null);
  const changes=()=>db.prepare('SELECT total_changes() AS n').get().n;
  const initial=changes();
  artist.send('avatar',{avatar:0});
  assert.equal(changes(),initial);
  const settings={...defaults,quiet:true,email:true};
  const second=client('NightOwl');
  assert.equal(second.me.avatar,0);
  const updated=second.send('preferences',{settings:{...settings,avatar:12}}).me;
  assert.deepEqual(updated,{...picked,settings});
  artist.send('avatar',{avatar:15});
  artist.send('logout');
  assert.deepEqual(artist.login(),{...updated,avatar:15});
});
test('Existing posts, public profiles, wallet and Earn rows show the current preset with no score change',t=>{
  const {client}=setup(t);
  const artist=client('SpaceOwl'),guest=client();
  const creator=artist.me.id,wallet='Aurora',earn={page:'earn'};
  artist.link(wallet);
  const {id}=artist.write('A planet-sized orchestra of robotic musicians in space.');
  const read=context=>guest.send('read',{},context);
  const before=artist.send('read',{},earn);
  assert.equal(read({post:id}).post.author.avatar,null);
  const after=artist.send('avatar',{avatar:0},earn);
  assert.deepEqual(after.me,{...before.me,avatar:0});
  assert.deepEqual(after.mine,before.mine);
  for(const key of ['board','daily']){
    assert.ok(before[key].some(row=>row.creatorId===creator&&row.avatar===null));
    const expected=before[key].map(row=>row.creatorId===creator?{...row,avatar:0}:row);
    assert.deepEqual(after[key],expected);
    assert.deepEqual(read(earn)[key],expected);
  }
  for(const who of [read({creator}).creator,read({post:id}).post.author,read({page:'wallet',wallet}).owner,
    read({feed:'latest'}).posts.find(p=>p.id===id).author]){
    assert.equal(who.id,creator);
    assert.equal(who.avatar,0);
    assert.ok(!('settings' in who));
  }
});

test('T01–04 public post, free provider fixtures, stable history and one cross-topic result',t=>{
  const root=mkdtempSync(join(tmpdir(),'10x-community-test-'));
  const file=join(root,'community.sqlite');
  const {client}=setup(t,file);
  const guest=client();
  const read=guest.send('read',{}, {post:'lunar-relay'});
  assert.ok(!read.me&&read.post.text&&read.post.author.name);
  assert.throws(()=>guest.write('Test'),/free profile/);
  const first=client('NightOwl'),second=client('Sunrise','google');
  const post=first.write('Imagining the first dance club deep in lunar orbit.',{article:true,tags:['10x','ring','pico']});
  const id=post.id;
  for(const tag of ['10x','ring','pico'])assert.ok(guest.send('read',{}, {tag}).posts.find(row=>row.id===id));
  second.send('follow',{id:first.me.id,active:true});
  const otherDevice=setup(t,file).client('Sunrise','google');
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  assert.deepEqual(otherDevice.send('read',{}, {feed:'following'}).posts.map(p=>p.id),[id]);
  const response=otherDevice.write('I would love to see the view from there.',{parent:id});
  assert.equal(first.send('read',{}, {page:'inbox'}).notices[0].target,'/social/post/'+response.id);
  const earn=first.send('read',{}, {page:'earn'});
  assert.equal(earn.mine[0].score.responses,1);
  assert.equal(earn.mine[0].score.level,1);
  assert.equal(earn.board.filter(r=>r.creatorId===first.me.id).length,1);
  assert.equal(guest.send('read',{}, {post:id}).post.score,null);
  first.send('copies',{id,copies:['https://x.com/alias/status/123456']});
  assert.deepEqual(first.send('read',{}, {page:'earn'}).mine,earn.mine);
  second.send('remove',{id:response.id});
  assert.equal(first.send('read',{}, {page:'earn'}).mine[0].score.responses,0);
});
test('T05 and T21 safety, queue preservation, mute, block, mock transport circuit breakers',t=>{
  const controls={paused:true};
  const {client,db}=setup(t,undefined,controls);
  const a=client('SkyWriter'),b=client('OrbitWriter');
  const message='The Moon is a playground for human imagination.';
  const queued=a.write(message);
  assert.equal(queued.action,'queued');assert.equal(queued.me.used,0);
  assert.equal(a.send('queued',{id:queued.receipt}).draft.text,message);
  assert.throws(()=>b.send('queued',{id:queued.receipt}));
  controls.paused=false;
  assert.equal(a.write('Presale is live').action,'block');
  assert.equal(a.write('An official announcement').action,'hold');
  const {id}=a.write(message,{retry:queued.receipt});
  assert.equal(a.write(message).action,'correct');
  b.send('mute',{id:a.me.id,active:true});
  assert.ok(!b.send('read').posts.some(p=>p.id===id));
  b.send('report',{id,reason:'Rights'});
  assert.throws(()=>b.send('report',{id,reason:'My score'}));
  a.send('block',{id:b.me.id,active:true});
  assert.throws(()=>b.write('A new take on this story',{parent:id}));
  assert.ok(!b.send('read',{}, {post:id}).post);
  assert.equal(db.prepare("select count(*) as n from moderation where action='report'").get().n,1);
  const prefs={...defaults,push:true,email:true,quiet:true,permission:'allowed'};
  assert.equal(delivery('responses',prefs).email.status,'digest');
  assert.equal(delivery('security',prefs).push.status,'simulated');
  assert.equal(delivery('expiry',prefs,{},2).email.status,'stopped');
  assert.equal(delivery('security',{...prefs,permission:'denied'}).push,undefined);
});
test('T06 midnight revision moves one slot, rechecks eligibility and excludes prior engagement',t=>{
  const {client,advance,db}=setup(t);
  const a=client('Astro'),b=client('Ray');
  const {id}=a.write('The planets align for a remarkable concert in space.');
  b.send('view',{id,revision:1});
  b.send('like',{id,revision:1,active:true});
  assert.equal(a.send('read',{}, {post:id}).post.likes,1);
  advance(14*60000);
  a.link('Aurora');
  const text='A planet-sized orchestra of robotic musicians in space.';
  const revised=a.write(text,{edit:id,revision:1});
  assert.equal(revised.id,id);assert.equal(revised.me.used,1);
  const score=a.send('read',{}, {post:id}).post.score;
  assert.equal(score.viewers,0);assert.equal(score.level,8);assert.equal(score.likes,0);
  assert.equal(db.prepare('SELECT count(*) n FROM revisions WHERE post=?').get(id).n,2);
  assert.equal(db.prepare("SELECT count(*) n FROM standings WHERE period='week' AND person=? AND start=?").get(a.me.id,weekStart(sunday)).n,0);
  advance(2*60000);
  assert.throws(()=>a.write(text,{edit:id,revision:2}),/window/);
  a.send('copies',{id,copies:[]});
});
test('T07 concurrent devices share slots, a full new period preserves the old version',t=>{
  const {client,advance}=setup(t);
  const a=client('Sunbeam'),b=client('Sunbeam');
  const {id}=a.write('One last idea for a different world.');
  advance(11*60000);
  a.write('An article on lunar flight');b.write('The long orbit of invention');a.write('Cold fusion travel');
  assert.throws(()=>b.write('Not today'),/allowance/);
  assert.throws(()=>a.write('Changed the world',{edit:id,revision:1}),/allowance/);
  assert.equal(a.send('read',{}, {post:id}).post.revision,1);
});
test('T11 one active wallet and weekly Card, sale, fresh replacement and cooldown',t=>{
  const {client,db,advance}=setup(t);
  const a=client('Rocket'),b=client('CometFan');
  a.link('Aurora');
  assert.throws(()=>b.link('Aurora'),/already linked/);
  assert.throws(()=>a.link('Comet'),/seven days/);
  const {id}=a.write('A new human colony could grow tomatoes on Mars.');
  db.prepare("UPDATE cards SET owner='Comet' WHERE id='orbit-1'").run();
  const next=b.link('Comet');
  assert.equal(next.highest,8);assert.equal(next.usable.level,1);
  assert.equal(b.write('Solar powered mirrors light a permanent greenhouse.').action,'approve');
  assert.equal(a.send('read',{}, {post:id}).post.score.level,8);
  advance(7*DAY);
  assert.throws(()=>a.login(),/changed/);
  a.send('read');b.send('read');a.login();b.login();
  assert.equal(b.send('read').me.usable.level,8);
  assert.equal(a.link('Eclipse').wallet,'Eclipse');
  const stats={...initial(sunday-365*DAY),days:40,longest:40,standing:15,quality:60,last:sunday};
  db.prepare('UPDATE people SET stats=? WHERE id=?').run(JSON.stringify(stats),a.me.id);
  assert.equal(a.send('read').me.limit,10);
});
test('T16–17 personal rehearsal, pending batch and post-recovery proof',t=>{
  const {client,advance}=setup(t);
  const a=client('Saturn');
  const q={page:'earn'};
  const rehearsal=a.send('rehearse',{},q);
  assert.equal(rehearsal.awards.length,150);
  assert.ok(rehearsal.awards.some(x=>x.status==='expired'));
  const ids=rehearsal.awards.filter(x=>x.status==='unclaimed').slice(0,2).map(x=>x.id);
  a.link('Comet');
  const quote=a.send('quote',{ids},q).quote;
  const pending=a.send('claim',{quoteId:quote.id,index:0,outcome:'pending'},q).awards.find(x=>x.status==='pending');
  assert.ok(pending);
  advance(10);
  const b=client('Saturn','email',true);
  assert.ok(!a.send('read').me);
  assert.equal(b.send('resolve',{batch:pending.attempt},q).awards.find(x=>x.id===pending.id).status,'claimed');
  assert.deepEqual(client('Other').send('read',{},q).awards,[]);
});

test('T02–05 media stays private until publication, strips source bytes, and withdraws with its post',async t=>{
  const {http,client}=setup(t);
  const a=client('Picture'),b=client('Other');
  const origin='http://127.0.0.1:4198';
  const request=(path,init)=>{
    const url=new URL('/api/studio/community'+path,origin);
    return http(new Request(url,init),url);
  };
  for(const from of ['https://untrusted.invalid',origin]){
    const response=await request('',{method:'POST',headers:{'content-type':'application/json',origin:from},
      body:JSON.stringify({kind:'read'})});
    assert.equal(response.status,from===origin?200:403);
  }
  const width=320,height=160;
  const data=Buffer.alloc(width*height*3,142).toString('base64');
  let image;
  for(let i=0;i*28000<data.length;i++){
    const result=a.send('pixels',{width,height,index:i,chunk:data.slice(i*28000,(i+1)*28000)});
    image=result.image;
  }
  const path='/image/'+image;
  assert.equal((await request(path)).status,404);
  assert.throws(()=>b.write('Reflected light on a test card.',{media:[image]}),/own media/);
  const alt=['A grey test card'];
  assert.equal(a.write('Light and shade',{media:[image],alt:['presale is live']}).action,'block');
  const {id}=a.write('A test of how grey looks under different lights.',{media:[image],alt});
  const response=await request(path);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.deepEqual(b.send('read',{}, {post:id}).post.alt,alt);
  a.send('remove',{id});
  assert.equal((await request(path)).status,404);
});

test('T02 staging uses no writer reservation and validates every part before the one image write',t=>{
  const {client,db,advance}=setup(t);
  const a=client('ClearSky');
  const sql=[],execute=db.exec.bind(db);
  db.exec=statement=>{sql.push(statement);return execute(statement)};
  t.after(()=>{delete db.exec});
  const upload='00000000-0000-0000-0000-000000000001';
  for(let index=0;index<5;index++){
    const result=a.send('textPart',{upload,index,part:'🌎'.repeat(2000)});
    assert.equal(result.compact,true);
    assert.equal(result.part,index);
  }
  const data='A'.repeat(320*320*4);
  const part=index=>a.send('pixels',{index,width:320,height:320,chunk:data.slice(index*28000,(index+1)*28000)});
  assert.throws(()=>a.send('pixels',{index:0,width:320,height:320,chunk:'!'.repeat(28000)}),/pixel data/);
  for(let index=0;index<14;index++)assert.equal(part(index).part,index);
  assert.deepEqual(sql,[]);
  assert.equal(db.prepare('SELECT count(*) n FROM images WHERE owner=?').get(a.me.id).n,0);
  const last=part(14);
  assert.deepEqual(sql,['BEGIN IMMEDIATE','COMMIT']);
  assert.equal(db.prepare('SELECT owner FROM images WHERE id=?').get(last.image).owner,a.me.id);
  assert.throws(()=>part(14),/Restart/);
  const one=a.send('pixels',{width:100,height:70,index:0,chunk:'B'.repeat(28000)});
  assert.equal(db.prepare('SELECT owner FROM images WHERE id=?').get(one.image).owner,a.me.id);
  assert.deepEqual(sql.slice(-2),['BEGIN IMMEDIATE','COMMIT']);
  part(0);
  advance(120000);
  a.send('read');
  assert.throws(()=>part(1),/Restart/);
  assert.throws(()=>a.write('',{upload,parts:5,article:true}),/article/);
});

test('T02 a new recovery generation cancels unfinished image and article parts across open connections',t=>{
  const root=mkdtempSync(join(tmpdir(),'10x-parts-'));
  const file=join(root,'draft.sqlite');
  const old=setup(t,file),current=setup(t,file);
  t.after(()=>{rmSync(file,{force:true});rmdirSync(root)});
  const a=old.client('RestoredWriter');
  const upload='00000000-0000-0000-0000-000000000002';
  const part=index=>a.send('pixels',{width:210,height:100,index,chunk:'C'.repeat(28000)});
  a.send('textPart',{upload,index:0,part:'A draft'});
  part(0);
  current.client('RestoredWriter','email',true);
  assert.throws(()=>part(1),/profile changed/);
  assert.throws(()=>a.send('textPart',{upload,index:1,part:'next'}),/profile changed/);
  assert.equal(old.db.prepare('SELECT count(*) n FROM images WHERE owner=?').get(a.me.id).n,0);
});

test('T02–05 full Unicode articles reassemble only for the original session and within the time limit',t=>{
  const {client,advance}=setup(t);
  const a=client('Author'),b=client('Author');
  const text='🌎星🌙海'.repeat(2500);
  const upload='00000000-0000-0000-0000-000000000000';
  const chunk=(index)=>a.send('textPart',{index,upload,part:text.slice(index*4000,(index+1)*4000)});
  chunk(0);
  assert.throws(()=>b.write('',{upload,parts:1,article:true}),/article/);
  assert.throws(()=>chunk(2),/Restart/);
  advance(120001);assert.throws(()=>chunk(1),/Restart/);
  for(let i=0;i<4;i++)chunk(i);
  const {id,me}=a.write('',{upload,parts:4,article:true});
  assert.equal(me.used,1);
  const preview=b.send('read',{}, {feed:'latest'}).posts.find(item=>item.id===id);
  assert.equal(preview.excerpt,true);
  assert.equal(preview.text,Array.from(text).slice(0,330).join(''));
  assert.equal(b.send('read',{}, {post:id}).post.text,text);
  assert.equal(b.send('read',{}, {page:'compose',post:id}).post.text,text);
  assert.throws(()=>a.write('',{upload,parts:4,article:true}),/article/);
  assert.throws(()=>b.write(text+'!',{article:true}),/10000/);
});

test('T06–08 an edit after another January post rolls back December and restores the single January grant',t=>{
  const {client,advance,db}=setup(t);
  advance(Date.UTC(2026,11,31,23,58)-sunday);
  const a=client('Calendar');
  const {id}=a.write('A final glimpse of the old year.');
  advance(180000);
  const later=a.write('The first stroke of the clock welcomes another year.');
  assert.equal(later.me.streak,2);
  advance(60000);
  const {me}=a.write('The old year drifts away over the horizon.',{edit:id,revision:1});
  assert.equal(me.used,2);assert.equal(me.streak,1);assert.deepEqual(me.bank,['2027-01']);
  const stats=JSON.parse(db.prepare('SELECT stats FROM people WHERE id=?').get(me.id).stats);
  assert.equal(stats.longest,1);assert.equal(stats.days,1);
});

test('T02, T11, T17 durable recovery invalidates another process and reproof preserves the original cooldown',t=>{
  const root=mkdtempSync(join(tmpdir(),'tenx-session-test-'));
  const file=join(root,'community.sqlite');
  const one=setup(t,file),two=setup(t,file);
  const a=one.client('Daylight');
  const first=a.link('Aurora');
  two.advance(1);
  const second=two.client('Daylight','email',true);
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  assert.ok(!a.send('read').me);
  assert.throws(()=>a.write('Old permission'),/profile/);
  two.advance(6*DAY);
  second.send('read');const again=two.client('Daylight');
  const renewed=again.link('Aurora');
  assert.equal(first.walletChanged,renewed.walletChanged);
  assert.throws(()=>again.link('Eclipse'),/seven days/);
  two.advance(DAY);
  assert.equal(two.client('Daylight').link('Eclipse').wallet,'Eclipse');
});

test('T01, T04, T12 sharing counts stay private and never enter the score',t=>{
  const {client}=setup(t);
  const a=client('Artist');
  const {id}=a.write('An imaginative walk through a garden in orbit.');
  const post=()=>a.send('read',{}, {post:id});
  const initial=post().post.score;
  a.send('share',{id});
  for(let i=0;i<2;i++){
    const guest=client();
    guest.send('referredVisit',{id});
    const {challenge}=guest.send('challenge',{ageConfirmed:true,name:'Stargazer',provider:'google'});
    guest.send('verify',{challenge:challenge.id,pin:challenge.pin,referred:id});
    assert.equal(guest.send('read',{}, {post:id}).referrals,undefined);
  }
  assert.deepEqual({...post().referrals},{shares:1,visits:2,joins:1});
  assert.deepEqual(post().post.score,initial);
});

test('T05 and T21 both follow directions clear, factual review and paged notices are author-bound',t=>{
  const {client,db}=setup(t);
  const a=client('North'),b=client('South');
  for(const [x,y] of [[a,b],[b,a]])x.send('follow',{id:y.me.id,active:true});
  for(const active of [true,false])a.send('block',{id:b.me.id,active});
  for(const [x,y] of [[a,b],[b,a]])assert.equal(x.send('read',{}, {creator:y.me.id}).creator.following,false);
  const id=a.write('Presale is live').receipt;
  assert.throws(()=>b.send('recheck',{id}),/decision/);
  assert.equal(a.send('recheck',{id},{page:'profile'}).queue[0].action,'hold');
  assert.throws(()=>a.send('recheck',{id}),/decision/);
  const insert=db.prepare('INSERT INTO inbox(person,kind,target,label,at,deliveries,receipt) VALUES(?,?,?,?,?,?,?)');
  for(let i=0;i<51;i++)insert.run(a.me.id,'security','/social/profile','Review',sunday,'{}','test-'+i);
  const q={page:'inbox'};
  const first=a.send('read',{},q);
  const ids=first.notices.map(n=>n.id);
  b.send('seen',{ids},q);
  assert.equal(a.send('read',{},q).notices.filter(n=>n.seen).length,0);
  const other=a.send('seen',{ids},{...q,notice:first.older});
  assert.equal(other.notices.length,1);assert.ok(other.unread);
  assert.equal(a.send('seen',{ids:[other.notices[0].id]},q).unread,false);
});

test('T01 distinct posts and responses at an identical time survive page breaks',t=>{
  const {client}=setup(t);
  const viewer=client(),created=[];
  for(let i=0;i<14;i++){
    const a=client('Reader'+i);
    for(let j=0;j<3;j++){
      created.push(a.write('Idea number '+(i*3+j)+' for the lunar relay tonight.',{parent:'lunar-relay'}).id);
    }
  }
  for(const q of [{post:'lunar-relay'},{tag:'pico',feed:'latest'},{feed:'latest'}]){
    const page=viewer.send('read',{},q);
    assert.ok(page.before&&page.after);
    const next=viewer.send('read',{}, {...q,before:page.before,after:page.after});
    const unique=page.posts.concat(next.posts).map(p=>p.id);
    assert.equal(unique.length,new Set(unique).size);
    assert.ok(created.every(id=>unique.includes(id)));
  }
});

test('T01 old private scores resolve directly without exposing another author or scrolling through history',t=>{
  const {client,db}=setup(t);
  const a=client('Writer');
  const {id}=a.write('An early observation from an improvised telescope.');
  const row=db.prepare('SELECT * FROM posts WHERE id=?').get(id);
  const revision=db.prepare('SELECT * FROM revisions WHERE post=?').get(id);
  for(let i=0;i<71;i++){
    const key='example-'+i;
    for(const [table,data] of [['posts',{...row,id:key,at:row.at+i+1}],['revisions',{...revision,post:key}]]){
      db.prepare('INSERT INTO '+table+' VALUES('+Object.values(data).map(()=>'?').join(',')+')').run(...Object.values(data));
    }
  }
  const q={page:'earn',score:id};
  assert.equal(a.send('read',{}, {page:'earn'}).mine.length,70);
  assert.equal(a.send('read',{},q).mine.at(-1).id,id);
  assert.deepEqual(client('Viewer').send('read',{},q).mine,[]);
});

test('T17 session expiry and cross-process recovery remove even an unsent private quote',t=>{
  const root=mkdtempSync(join(tmpdir(),'tenx-quoted-test-'));
  const file=join(root,'community.sqlite');
  const one=setup(t,file),two=setup(t,file),q={page:'earn'};
  const a=one.client('Review');
  const ledger=a.send('rehearse',{},q);
  const ids=[ledger.awards.find(line=>line.status==='unclaimed').id];
  a.link('Aurora');
  assert.ok(a.send('quote',{ids},q).quote);
  two.advance(1);
  const other=two.client('Review','email',true);
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const check=client=>{
    const read=client.send('read',{},q);
    assert.equal(read.me,null);
    assert.equal(read.quote,null);
    assert.equal(read.revisionKey,null);
    assert.equal(read.expires,null);
    assert.deepEqual(read.awards,[]);
    assert.equal(client.send('share',{id:'lunar-relay'}).revisionKey,null);
  };
  check(a);
  two.advance(1);
  other.link('Aurora');
  assert.ok(other.send('quote',{ids},q).quote);
  two.advance(DAY);
  check(other);
});
