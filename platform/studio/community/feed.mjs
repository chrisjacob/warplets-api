import {topics,recommend,clean,topicFilter} from './rules.mjs';
import participation from '../participation-v3.json' with {type:'json'};
import {profile,publicProfiles,avatarColumn} from './identity.mjs';
import {scoreForAuthor} from './publish.mjs';
import {prizes} from './prizes.mjs';

// A preview needs one code point beyond the 350-character boundary. Cap
// long ordinary bodies before SQLite hands them to JS. With escaped Unicode
// (including a NUL or lone surrogate), defer to JSON.parse for exact fidelity.
// Small bodies avoid the JSON work. Ranking still needs the full template.
const previewBody=`CASE WHEN length(CAST(p.body AS BLOB))>1400 AND instr(p.body,'\\u')=0
  THEN json_set(p.body,'$.text',substr(json_extract(p.body,'$.text'),1,351))
  ELSE p.body END`;

export function readCommunity(db,who,q,now,controls,session){
  const boost=participation.stake.discovery&&controls.boost!==false;
  const me=who&&profile(db,who,now,true,boost);
  const self=me?.id;
  const profiles=ids=>publicProfiles(db,ids,self,now,boost);

  const data={now,me,topics,releaseTags:true,avatarPresets:true,boost,paused:!!controls.paused,posts:[],notices:[],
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
    data.controls=db.prepare(`SELECT r.kind,p.id,p.name,${avatarColumn} FROM relations r JOIN people p ON p.id=r.other
      WHERE p.deleted=0 AND r.person=? AND r.kind IN ('mute','block') LIMIT 50`).all(self);
    if(q.page==='inbox')return data;
  }
  // Project only the feed shape. Scoring evidence can dwarf the body on
  // popular posts. Keep it inside SQLite unless the viewer owns this row.
  // Check Likes on the selected revision, without fetching post IDs again.
  const creator=q.page==='profile'?self:q.creator;
  const ranked=!q.post&&!creator&&(!q.feed||q.feed==='you');
  const select=body=>`SELECT p.id,p.person,p.at,p.original,p.revision,p.parent,${body} AS body,p.copies,p.likes,p.views,p.replies`+
    (self?`,CASE WHEN p.person=? THEN p.candidate END AS candidate,
      EXISTS(SELECT 1 FROM reactions r WHERE r.post=p.id AND r.revision=p.revision
        AND r.kind='like' AND r.person=?) AS liked`:'');
  const args=self?[self,self]:[];
  const columns=select(ranked?'p.body':previewBody);
  const available=' FROM posts p WHERE p.removed=0';
  const live=columns+available;
  let creators;
  function visible(row,direct=false){
    const author=row&&creators.get(row.person);
    return author&&(direct||!author.muted);
  }
  function present(p,full=false){
    const body=typeof p.body==='string'?JSON.parse(p.body):p.body;
    // Count up to 351 Unicode code points (including newlines). Keep 330
    // only when over the limit, without allocating an array for a full article.
    const preview=!full&&body.text.length>350&&/^(.{330}).{21}/su.exec(body.text);
    if(preview){
      body.text=preview[1];
      body.excerpt=true;
    }
    return {...body,id:p.id,author:creators.get(p.person),at:p.at,original:p.original,revision:p.revision,parent:p.parent,
      likes:p.likes,liked:!!p.liked,replies:p.replies,copies:JSON.parse(p.copies),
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
    const single=db.prepare(select('p.body')+available+' AND p.id=?');
    const p=single.get(...args,q.post);
    if(!p)return data;
    const source=p.parent&&single.get(...args,p.parent);
    const replies=windowed(live+' AND p.parent=?',[...args,p.id],32);
    creators=profiles([p,source,...replies].filter(Boolean).map(row=>row.person));
    if(!visible(p,true))return data;
    data.post=present(p,true);
    if(self===p.person)data.referrals=db.prepare('SELECT shares,visits,joins FROM attribution WHERE post=?').get(p.id)
      ??{shares:0,visits:0,joins:0};
    if(visible(source,true))data.parent=present(source);
    data.posts=replies.filter(row=>visible(row)).map(p=>present(p));
    return data;
  }
  if(q.page==='compose')return data;
  const tag=topicFilter(q);
  let rows;
  if(creator){
    rows=windowed(live+' AND p.person=?',[...args,creator],40);
  }else if(tag){
    rows=windowed(columns+' FROM topics t JOIN posts p ON t.post=p.id WHERE t.tag=?',[...args,tag],40,'t.at','t.post');
  }else rows=windowed(live,args,40);
  const ids=rows.map(row=>row.person);
  if(creator)ids.push(creator);
  creators=profiles(ids);
  if(creator){
    data.creator=creators.get(creator);
    if(!data.creator)return data;
  }
  const filtered=rows.filter(p=>visible(p)&&(q.feed!=='following'||creators.get(p.person).following));
  const limit=q.page==='home'?3:40;
  let posts=filtered;
  if(ranked){
    posts=recommend(filtered.map(p=>{
      const body=JSON.parse(p.body);
      return {...p,body,creatorId:p.person,
        newcomer:p.views<10,template:clean(body.text).slice(0,64),
        priority:(1+Math.log2(1+p.likes+p.replies))/(1+Math.max(0,now-p.at)/86400000),
        weight:creators.get(p.person).discovery.weight};
    }),limit);
  }
  data.posts=posts.slice(0,limit).map(p=>present(p));
  return data;
}
