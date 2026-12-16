import {randomUUID} from 'node:crypto';
import cfg from '../community-v2.json' with {type:'json'};
import {DAY,WEEK,weekStart,leaderboard,scorePost} from './earn.mjs';
import {start,submission,screen,evaluate,clean,insist,digest,streak,notice,safeLink} from './rules.mjs';
import {identity,snapshot,profile,counter,avatarColumn} from './identity.mjs';
import {notify} from './notices.mjs';

export const postById=(db,id)=>db.prepare('SELECT * FROM posts WHERE id=? AND removed=0').get(id);
// Reports, attribution and response admission only need this live reference.
export const postReference=(db,id)=>db.prepare('SELECT id,person,revision FROM posts WHERE id=? AND removed=0').get(id);
export const relation=(db,person,kind,other)=>!!person&&!!db.prepare(
  'SELECT 1 FROM relations WHERE person=? AND kind=? AND other=?').get(person,kind,other);
export const blocked=(db,a,b)=>!!a&&!!b&&(relation(db,a,'block',b)||relation(db,b,'block',a));
export const mine=(db,id,person)=>{
  const p=postById(db,id);
  insist(p&&p.person===person,'Post unavailable.');return p;
};
export function candidates(db,person,from,until){
  return db.prepare('SELECT candidate FROM posts INDEXED BY profile_stream WHERE person=? AND removed=0 AND at>=? AND at<? ORDER BY at DESC,id LIMIT 71')
    .all(person,from,until).map(p=>JSON.parse(p.candidate));
}
// Re-evaluate at most one creator-week per change. Never rank all posts on a read.
function refresh(db,person,at,now){
  const week=weekStart(at),day=start(at);
  const entries=candidates(db,person,week,week+WEEK);
  insist(entries.length<=70,'Cohort needs review.');
  for(const [period,from] of [['week',week],['day',day]]){
    const row=leaderboard(entries,now,{[period]:from})[0];
    if(!row){
      db.prepare('DELETE FROM standings WHERE period=? AND start=? AND person=?').run(period,from,person);
      continue;
    }
    const post=entries.find(x=>x.id===row.rankPostId),score=scorePost(post,now);
    db.prepare(`INSERT INTO standings VALUES(?,?,?,?,?,?,?,?,?)
      ON CONFLICT(period,start,person) DO UPDATE SET score=excluded.score,ai=excluded.ai,originality=excluded.originality,
      at=excluded.at,post=excluded.post,entry=excluded.entry WHERE entry<>excluded.entry OR ai<>excluded.ai
      OR originality<>excluded.originality OR at<>excluded.at`)
      .run(period,from,person,row.rankScore,score.ai,score.originality,post.submittedAt,post.id,JSON.stringify(row));
  }
}
export function board(db,period,from){
  return db.prepare(`SELECT s.entry,p.name,${avatarColumn},substr(json_extract(t.body,'$.text'),1,120) AS text FROM standings s
    JOIN people p ON p.id=s.person JOIN posts t ON t.id=s.post
    WHERE s.period=? AND s.start=? ORDER BY s.score DESC,s.ai DESC,s.originality DESC,s.at,s.post LIMIT 100`)
    .all(period,from).map(({entry,name,avatar,text},i)=>({...JSON.parse(entry),rank:i+1,name,avatar,text}));
}
export function moderate(db,person,at,action,reason,payload){
  const id=randomUUID();
  db.prepare('INSERT INTO moderation VALUES(?,?,?,?,?,?,?)')
    .run(id,person,at,action,reason,'local-screen.1 / offline-rubric.1',JSON.stringify(payload));
  counter(db,at,({approve:'approved',correct:'correction'})[action]??action);
  return id;
}
export function copyLinks(values){
  insist(Array.isArray(values)&&values.length<=4,'Add up to four copies.');
  return [...new Set(values.map(link=>safeLink(link,true)))];
}
function updateParent(db,parentId,creator,now){
  const parent=postById(db,parentId);
  if(!parent||creator===parent.person)return;
  const c=JSON.parse(parent.candidate);
  const cap=cfg.earn.weights[5];
  const before=c.responses.length;
  if(before===cap&&!c.responses.includes(creator))return;
  const match=db.prepare(`SELECT 1 FROM posts INDEXED BY reply_creator
    WHERE parent=? AND removed=0 AND person=? AND at>=? AND at<?
    AND coalesce(json_extract(candidate,'$.parentRevision'),1)=?
    AND json_extract(candidate,'$.meaningful')=1 LIMIT 1`).get(parentId,creator,parent.at,parent.at+DAY,parent.revision);
  if(before<=cap&&!!match===c.responses.includes(creator))return;
  if(before>=cap) {
    // Up to two UTC days can intersect a scoring window. Even if one creator
    // uses all their daily slots twice, these rows cover five authors plus self.
    const bound=2*Math.max(...cfg.trust.tiers.map(row=>row[2]))*(cap+1);
    const rows=db.prepare(`SELECT person FROM posts INDEXED BY meaningful_replies
      WHERE parent=? AND parent IS NOT NULL AND removed=0 AND json_extract(candidate,'$.meaningful')=1
        AND coalesce(json_extract(candidate,'$.parentRevision'),1)=? AND at>=? AND at<?
      ORDER BY at,id LIMIT ?`).all(parentId,parent.revision,parent.at,parent.at+DAY,bound);
    c.responses=[...new Set(rows.map(row=>row.person).filter(id=>id!==parent.person))].slice(0,cap);
  }else if(match)c.responses.push(creator);
  else c.responses=c.responses.filter(id=>id!==creator);
  db.prepare('UPDATE posts SET candidate=? WHERE id=?').run(JSON.stringify(c),parentId);
  if(Math.min(cap,before)!==c.responses.length)refresh(db,parent.person,parent.at,now);
}

export function publish(db,person,b,now,controls={}){
  const old=b.edit?mine(db,b.edit,person.id):null;
  if(old){
    insist(old.revision===b.revision,'A newer revision exists. Reopen the post.');
    insist(now>=old.original&&now<old.original+cfg.publishing.editMinutes*60000,'The original edit window has closed.');
  }
  const parentId=old?old.parent:b.parent||null;
  const parent=parentId&&postReference(db,parentId);
  insist(!parentId||(parent&&!blocked(db,person.id,parent.person)),'This response is unavailable.');
  const native=submission(b);
  for(const id of native.media)insist(db.prepare('SELECT 1 FROM images WHERE id=? AND owner=?').get(id,person.id),'Upload your own media.');
  const copies=old?JSON.parse(old.copies):copyLinks(b.copies??[]);
  const author=profile(db,person,now,true);
  insist(author.used<author.limit||old&&start(old.at)===start(now),'Daily allowance reached. Try after 00:00 UTC.');
  const fingerprint=digest(clean(native.text));
  const duplicate=db.prepare('SELECT id FROM posts WHERE fingerprint=? AND removed=0 AND id<>? LIMIT 1')
    .get(fingerprint,old?.id??'');
  const candidateId=old?.id??b.seedId??randomUUID();
  const revision=(old?.revision??0)+1;
  const record={...native,copies,parent:parentId,edit:old?.id??null,revision,cc0:notice};
  let [action,reason]=screen(native,duplicate);
  if(action==='approve'&&(controls.paused||controls.moderationAvailable===false||
      db.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM moderation WHERE at>=? LIMIT 201)').get(now-60000).n>=200)){
    action='queued';reason='Local assessment paused. Your submission is saved for later review.';
  }
  const receipt=moderate(db,person.id,now,action,reason,action==='approve'?{hash:digest(record)}:record);
  if(action!=='approve')return {action,reason,receipt};
  const ai=evaluate(native);
  const stamp=ai.relevance+ai.originality+ai.value>=cfg.earn.quality?snapshot(db,person,now,candidateId):
    {level:1,card:null,wallet:null};
  const candidate={id:candidateId,creatorId:person.id,submittedAt:now,revision,level:stamp.level,ai,
    views:[],likes:[],likeCount:0,responses:[],parentRevision:parent?.revision??null,meaningful:clean(native.text).split(' ').length>=6};
  const body=JSON.stringify(native);
  const evidence={notice,at:now,receipt,stamp,rules:cfg.version,model:'offline-rubric.1',parent:parentId};
  db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?,?)').run(candidateId,revision,now,person.id,body,notice,
    JSON.stringify(evidence),digest([person.id,record,evidence]));
  db.prepare(`INSERT INTO posts(id,person,original,at,revision,parent,body,copies,candidate,fingerprint)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,revision=excluded.revision,
    body=excluded.body,candidate=excluded.candidate,fingerprint=excluded.fingerprint,likes=0,views=0`)
    .run(candidateId,person.id,old?.original??now,now,revision,parentId,body,JSON.stringify(copies),JSON.stringify(candidate),fingerprint);
  if(old){
    db.prepare('DELETE FROM topics WHERE post=?').run(candidateId);
    db.prepare('DELETE FROM attachments WHERE post=?').run(candidateId);
  }
  for(const id of native.media)db.prepare('INSERT INTO attachments VALUES(?,?)').run(candidateId,id);
  for(const tag of native.tags)db.prepare('INSERT INTO topics VALUES(?,?,?)').run(tag,candidateId,now);
  db.prepare('INSERT INTO slots VALUES(?,?,?) ON CONFLICT(person,post) DO UPDATE SET day=excluded.day WHERE day<>excluded.day')
    .run(person.id,candidateId,start(now));
  if(old&&start(old.at)!==start(now))refresh(db,person.id,old.at,now);
  refresh(db,person.id,now,now);
  const before=JSON.parse(person.stats);
  // A material edit can move the only qualifying post of the previous day.
  // Restore its pre-grant snapshot when no other contribution supports it.
  const changedDay=!!old&&start(old.at)!==start(now);
  let state=before;
  const anchor=before.last===start(old?.at)?before.dayOrigin:before.previousOrigin;
  const moved=changedDay&&anchor&&anchor.for===start(old.at)&&
    !db.prepare('SELECT 1 FROM slots WHERE person=? AND day=? LIMIT 1').get(person.id,start(old.at));
  if(moved){
    const {for:day,...fields}=anchor;
    state={...before,...fields,previousOrigin:null,dayOrigin:null};
    const undo=db.prepare("UPDATE community_counts SET total=max(0,total-1) WHERE day=? AND metric=? AND segment='all'");
    undo.run(day,'publishedCreator');
    undo.run(day,fields.days?'returnCreator':'firstCreator');
    if(!fields.days&&before.last===start(now)){
      undo.run(start(now),'returnCreator');counter(db,now,'firstCreator');
    }
  }
  const stats=streak(state,now,true);
  if(state.last!==stats.last){
    // At most two UTC days can intersect a single 15-minute edit window.
    const {last,days,bank,month,streak:count,longest,badges,penalty}=state;
    stats.previousOrigin=state.dayOrigin??null;
    stats.dayOrigin={for:stats.last,last,days,bank,month,streak:count,longest,badges,penalty};
  }
  if(!old){
    stats.quality+=candidate.meaningful?1:0;
    // Trial standing curve: one constructive response day at most. Separate
    // from raw engagement, priced holdings and the protected-day balance.
    if(parent&&candidate.meaningful&&parent.person!==person.id&&stats.contributed!==start(now)){
      stats.standing=Math.min(15,stats.standing+1);
      stats.contributed=start(now);
    }
    counter(db,now,'published',native.tags.includes('nova')?(native.tags.length>1?'mixed':'new'):'historical');
    if(native.tags.length>1)counter(db,now,'crossover');
  }
  if(before.last!==stats.last){
    counter(db,now,'publishedCreator');
    counter(db,now,state.days?'returnCreator':'firstCreator');
  }
  db.prepare('UPDATE people SET stats=? WHERE id=?').run(JSON.stringify(stats),person.id);
  for(const n of stats.badges)if(!before.badges.includes(n))
    notify(db,person.id,'milestones','/social/profile',n+' days of creating together.',now,person.id+'-streak-'+n);
  if(parent){
    if(!old){
      counter(db,now,'response');
      db.prepare('UPDATE posts SET replies=replies+1 WHERE id=?').run(parentId);
      if(parent.person!==person.id&&!relation(db,parent.person,'mute',person.id))
        notify(db,parent.person,'responses','/social/post/'+candidateId,person.name+' responded to your post.',now,candidateId);
    }
    updateParent(db,parentId,person.id,now);
  }
  notify(db,person.id,'results','/social/post/'+candidateId,'Your '+(old?'revision':'post')+' is published. View your assessment.',now,receipt);
  return {action,id:candidateId,receipt};
}
export function remove(db,person,id,now){
  const p=mine(db,id,person);
  db.prepare('UPDATE posts SET removed=1 WHERE id=?').run(id);
  db.prepare('DELETE FROM topics WHERE post=?').run(id);
  if(p.parent){
    db.prepare('UPDATE posts SET replies=max(0,replies-1) WHERE id=?').run(p.parent);
    updateParent(db,p.parent,person,now);
  }
  refresh(db,person,p.at,now);
}
// The current curve reaches its maximum at 57 eligible Likes. Keep enough
// genuine IDs to reproduce that component, plus the exact sample intersection.
// All reversible memberships stay in reactions, indexed by post and revision.
const saturation=Math.ceil(cfg.earn.weights[3]**2/4);
export function scoreForAuthor(candidate,now){
  const score=scorePost(candidate,now);
  return {...score,eligibleLikes:candidate.likeCount??score.eligibleLikes};
}
function trackLike(db,p,c,person,undo) {
  c.likeCount=(c.likeCount??c.likes.length)+(undo?-1:1);
  const likes=new Set(c.likes);
  if(undo)likes.delete(person);
  else if(likes.size<saturation||c.views.includes(person))likes.add(person);
  if(likes.size<Math.min(saturation,c.likeCount)||likes.size>saturation+cfg.earn.viewers) {
    const sample=c.views.filter(id=>likes.has(id));
    const reserve=db.prepare(`SELECT person FROM reactions WHERE post=? AND revision=? AND kind='like'
      ORDER BY person LIMIT ?`).all(p.id,p.revision,saturation);
    c.likes=[...new Set([...sample,...reserve.map(row=>row.person)])];
  }else c.likes=[...likes];
}
export function interact(db,person,b,now){
  // No interaction needs article content or media. Once the scoring window
  // closes, the social count remains reversible without decoding or writing
  // the frozen candidate.
  const p=db.prepare(`SELECT id,person,at,revision,
    CASE WHEN at<=? AND at>? THEN candidate END AS candidate
    FROM posts WHERE id=? AND removed=0`).get(now,now-DAY,b.id);
  insist(p&&!blocked(db,person.id,p.person)&&b.revision===p.revision,'Reopen this post to see its current revision.');
  if(p.person===person.id){
    insist(b.kind==='view','You cannot Like your own work.');return;
  }
  const like=b.kind==='like';
  const args=[p.id,p.revision,b.kind,person.id];
  const undo=like&&b.active===false;
  const open=now>=p.at&&now<p.at+DAY;
  const c=open?JSON.parse(p.candidate):null;
  if(!like&&(!open||c.views.length>=cfg.earn.viewers))return;
  const changed=undo?db.prepare('DELETE FROM reactions WHERE post=? AND revision=? AND kind=? AND person=?').run(...args):
    db.prepare('INSERT OR IGNORE INTO reactions VALUES(?,?,?,?,?)').run(...args,now);
  if(!changed.changes)return;
  if(!open){
    if(!undo)counter(db,now,b.kind);
    db.prepare('UPDATE posts SET likes=likes+? WHERE id=?').run(undo?-1:1,p.id);
    return;
  }
  const previous=scorePost(c,now).raw;
  if(like)trackLike(db,p,c,person.id,undo);
  else{
    c.views.push(person.id);
    // A reader can Like from a listing before opening the full post.
    if(c.likeCount>c.likes.length&&!c.likes.includes(person.id)&&db.prepare(
      "SELECT 1 FROM reactions WHERE post=? AND revision=? AND kind='like' AND person=?"
    ).get(p.id,p.revision,person.id))c.likes.push(person.id);
  }
  if(!undo)counter(db,now,b.kind);
  db.prepare('UPDATE posts SET likes=likes+?,views=views+?,candidate=? WHERE id=?')
    .run(like?(undo?-1:1):0,like?0:1,JSON.stringify(c),p.id);
  if(scorePost(c,now).raw!==previous)refresh(db,p.person,p.at,now);
}
