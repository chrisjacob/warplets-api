import {topics,recommend,clean,insist} from './rules.mjs';
import participation from '../participation-v3.json' with {type:'json'};
import {profile,publicProfiles} from './identity.mjs';
import {postById,scoreForAuthor} from './publish.mjs';
import {prizes} from './prizes.mjs';

export function readCommunity(db,who,q,now,controls,session){
  const boost=participation.stake.discovery&&controls.boost!==false;
  const me=who&&profile(db,who,now,true,boost);
  const self=me?.id;
  const profiles=ids=>publicProfiles(db,ids,self,now,boost);
  let creators,liked;
  function prepare(rows,creator){
    const ids=rows.map(p=>p.person);
    if(creator)ids.push(creator);
    creators=profiles(ids);
    // Match this exact revision. A Like on an older revision must stay there.
    const posts=rows.filter(row=>creators.has(row.person)).map(p=>p.id);
    liked=new Set(self&&posts.length ? db.prepare(`SELECT p.id FROM posts p
      WHERE p.id IN (${posts.map(()=>'?').join(',')}) AND EXISTS(
        SELECT 1 FROM reactions r WHERE r.post=p.id AND r.revision=p.revision AND r.kind='like' AND r.person=?
      )`).all(...posts,self).map(row=>row.id):[]);
  }
  const data={now,me,topics,boost,paused:!!controls.paused,posts:[],notices:[],
    unread:self?!!db.prepare('SELECT 1 FROM inbox WHERE person=? AND seen=0 LIMIT 1').get(self):false};
  if(q.page==='earn')return {...data,...prizes(db,who,now,
    who&&session?.quote&&{...session.quote,id:session.quoteId},q.score)};
  if(q.page==='wallet'){
    if(typeof q.wallet==='string'){
      const id=db.prepare('SELECT id FROM people WHERE wallet=? AND deleted=0').get(q.wallet)?.id;
      data.owner=id?profiles([id]).get(id)??null:null;
    }
    return data;
  }
  if(q.page==='inbox'||q.page==='profile'){
    if(!self)return data;
    const cursor=Number.isSafeInteger(q.notice)&&q.notice>0?q.notice:Number.MAX_SAFE_INTEGER;
    const inbox=db.prepare('SELECT id,kind,label,target,at,seen,deliveries FROM inbox WHERE person=? AND id<? ORDER BY id DESC LIMIT 51')
      .all(self,cursor);
    if(inbox.length>50)data.older=inbox[49].id;
    data.notices=inbox.slice(0,50).map(n=>({...n,deliveries:JSON.parse(n.deliveries)}));
    data.queue=db.prepare(`SELECT id,action,at,reason FROM moderation INDEXED BY moderation_visible_v2 WHERE person=? AND action IN ('hold','queued','block','report','correct','reviewed','escalated')
      ORDER BY at DESC LIMIT 20`).all(self);
    data.controls=db.prepare(`SELECT r.kind,p.id,p.name FROM relations r JOIN people p ON p.id=r.other
      WHERE p.deleted=0 AND r.person=? AND r.kind IN ('mute','block') LIMIT 50`).all(self);
    if(q.page==='inbox')return data;
  }
  function visible(row,direct=false){
    const author=row&&creators.get(row.person);
    return author&&(direct||!author.muted);
  }
  function present(p,full=false){
    const body=JSON.parse(p.body);
    // Keep the original revision intact. Only the canonical view and editor
    // need the full article. Never cut an emoji in half in a feed preview.
    if(!full&&body.text.length>350){
      const letters=Array.from(body.text);
      if(letters.length>350){
        body.text=letters.slice(0,330).join('');
        body.excerpt=true;
      }
    }
    return {...body,id:p.id,author:creators.get(p.person),at:p.at,original:p.original,revision:p.revision,parent:p.parent,
      likes:p.likes,liked:liked.has(p.id),replies:p.replies,copies:JSON.parse(p.copies),
      score:self===p.person?scoreForAuthor(JSON.parse(p.candidate),now):null};
  }
  // Indexed time and ID ranges keep even large identical-time batches bounded.
  function windowed(select,args,limit,field='at',key='id'){
    const before=Number.isSafeInteger(q.before)&&q.before>0?q.before:now+1;
    const run=(range,extra,n)=>db.prepare(select+' AND '+range+' ORDER BY '+field+' DESC,'+key+' LIMIT ?').all(...args,...extra,n);
    const tied=typeof q.after==='string'&&q.after.length<=80?
      run(field+'=? AND '+key+'>?',[before,q.after],limit):[];
    const rows=tied.length===limit?tied:tied.concat(run(field+'<?',[before],limit-tied.length));
    if(rows.length===limit){data.before=rows.at(-1).at;data.after=rows.at(-1).id;}
    return rows;
  }
  if(q.post){
    const p=postById(db,q.post);
    if(!p)return data;
    const source=p.parent&&postById(db,p.parent);
    const replies=windowed('SELECT * FROM posts WHERE parent=? AND removed=0',[p.id],32);
    prepare([p,source,...replies].filter(Boolean));
    if(!visible(p,true))return data;
    data.post=present(p,true);
    if(self===p.person)data.referrals=db.prepare('SELECT shares,visits,joins FROM attribution WHERE post=?').get(p.id)
      ??{shares:0,visits:0,joins:0};
    if(visible(source,true))data.parent=present(source);
    data.posts=replies.filter(row=>visible(row)).map(p=>present(p));
    return data;
  }
  if(q.page==='compose')return data;
  const tag=q.tag;
  if(tag)insist(Object.hasOwn(topics,tag),'Choose an existing topic.');
  const creator=q.page==='profile'?self:q.creator;
  let rows;
  if(creator){
    rows=windowed('SELECT * FROM posts WHERE person=? AND removed=0',[creator],40);
  }else if(tag){
    rows=windowed('SELECT p.* FROM topics t JOIN posts p ON t.post=p.id WHERE t.tag=?',[tag],40,'t.at','t.post');
  }else rows=windowed('SELECT * FROM posts WHERE removed=0',[],40);
  prepare(rows,creator);
  if(creator){
    data.creator=creators.get(creator);
    if(!data.creator)return data;
  }
  const filtered=rows.filter(p=>visible(p)&&(q.feed!=='following'||creators.get(p.person).following));
  let posts=filtered;
  if(!creator&&(!q.feed||q.feed==='you')){
    posts=recommend(filtered.map(p=>({...p,creatorId:p.person,
      newcomer:p.views<10,template:clean(JSON.parse(p.body).text).slice(0,64),
      priority:(1+Math.log2(1+p.likes+p.replies))/(1+Math.max(0,now-p.at)/86400000),
      weight:creators.get(p.person).discovery.weight})),40);
  }
  data.posts=posts.slice(0,q.page==='home'?3:40).map(p=>present(p));
  return data;
}
