import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {json} from '../../server/api.mjs';
import {DAY,insist,Refusal,notice,digest} from './rules.mjs';
import {identity,counter,challenges,fixtureWallets} from './identity.mjs';
import {postById,publish,remove,interact,blocked,moderate,mine,copyLinks} from './publish.mjs';
import {handlePrize} from './prizes.mjs';
import {pixelsToPNG} from './media.mjs';
import {preferences} from './notices.mjs';
import {readCommunity} from './feed.mjs';
import {populate} from './seed.mjs';

export function transaction(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{const value=fn();db.exec('COMMIT');return value;}
  catch(error){db.exec('ROLLBACK');throw error;}
}

function action(db,who,b,now,controls,session){
  const id=who.id;
  switch(b.kind){
    case 'publish': {
      insist(!Object.hasOwn(b,'seedId'),'Use a generated ID.');
      const result=publish(db,who,b,now,controls);
      if(result.action==='approve'&&b.retry){
        db.prepare("UPDATE moderation SET action='retried' WHERE id=? AND person=? AND action='queued'").run(b.retry,id);
      }
      return result;
    }
    case 'queued': {
      const record=db.prepare("SELECT payload FROM moderation WHERE id=? AND person=? AND action='queued'").get(b.id,id);
      insist(record,'This draft is no longer in the queue.');
      return {draft:JSON.parse(record.payload)};
    }
    case 'copies':
      mine(db,b.id,id);
      db.prepare('UPDATE posts SET copies=? WHERE id=?').run(JSON.stringify(copyLinks(b.copies)),b.id);break;
    case 'remove':remove(db,id,b.id,now);break;
    case 'like':case 'view':interact(db,who,b,now);break;
    case 'follow':case 'block':case 'mute':{
      insist(identity(db,b.id)&&b.id!==id,'Choose another profile.');
      if(b.kind==='follow')insist(!blocked(db,id,b.id),'Profile unavailable.');
      if(b.active){
        const result=db.prepare('INSERT OR IGNORE INTO relations VALUES(?,?,?)').run(id,b.id,b.kind);
        if(result.changes&&b.kind==='follow')counter(db,now,'follow');
        if(b.kind==='block')db.prepare("DELETE FROM relations WHERE person=? AND kind='follow' AND other=?").run(id,b.id);
      }else db.prepare('DELETE FROM relations WHERE person=? AND kind=? AND other=?').run(id,b.kind,b.id);
      break;
    }
    case 'report':{
      const p=postById(db,b.id);
      insist(p&&['Rights','Impersonation','Safety','Factual error','Technical issue'].includes(b.reason),'Choose a factual report.');
      const receipt=moderate(db,id,now,'report',b.reason,{post:p.id,revision:p.revision});
      return {receipt};
    }
    case 'seen':
      db.prepare('UPDATE inbox SET seen=1 WHERE person=? AND seen=0 AND id IN (SELECT id FROM inbox WHERE person=? ORDER BY at DESC,id DESC LIMIT 50)').run(id,id);
      break;
    case 'preferences':db.prepare('UPDATE people SET settings=? WHERE id=?').run(JSON.stringify(preferences(b.settings)),id);break;
    case 'socialProof':{
      insist(b.consent===true,'Review this separate social identity proof.');
      const stats=JSON.parse(who.stats);
      stats.social=!!b.active;
      db.prepare('UPDATE people SET stats=? WHERE id=?').run(JSON.stringify(stats),id);break;
    }
    case 'pixels':{
      insist(!controls.paused,'Media is paused. Keep your local draft.');
      const {width,height,index,chunk}=b;
      insist([width,height].every(n=>Number.isInteger(n)&&n>=1&&n<=320)&&Number.isInteger(index)&&
        typeof chunk==='string'&&chunk.length<=28000,'Check your image dimensions.');
      if(index===0)session.upload={width,height,next:0,data:'',expires:now+120000};
      const upload=session.upload;
      insist(upload&&upload.width===width&&upload.height===height&&upload.next===index&&now<upload.expires&&
        chunk.length===Math.min(28000,4*width*height-upload.data.length),'Restart this image upload.');
      upload.data+=chunk;upload.next++;
      if(upload.data.length<4*width*height)return {part:index};
      session.upload=null;
      b.data=upload.data;
    }
    // Only regenerated pixels may become local display assets.
    case 'image':{
      insist(!controls.paused,'Media is paused. Keep your local draft.');
      const png=pixelsToPNG(b.width,b.height,b.data);
      const key=digest([id,b.data,b.width,b.height]);
      insist(db.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM images WHERE owner=? AND at>? LIMIT 40)').get(id,now-DAY).n<40,'Image allowance reached for today.');
      db.prepare('INSERT OR IGNORE INTO images VALUES(?,?,?,?)').run(key,id,png,now);
      return {image:key};
    }
    case 'rehearse':case 'claimIssue':case 'quote':case 'claim':case 'resolve':case 'expire':
      handlePrize(db,who,b,now,session);break;
    case 'deleteAccount':{
      insist(b.confirm===who.name,'Confirm your alias to close the profile.');
      // The local history and CC0 receipts are retained, but publication and sessions are withdrawn.
      const rows=db.prepare('SELECT id FROM posts WHERE person=? AND removed=0 LIMIT 50').all(id);
      for(const row of rows)remove(db,id,row.id,now);
      if(rows.length===50)return {more:true};
      db.prepare("UPDATE people SET deleted=1,name=?,wallet=NULL,provider='closed' WHERE id=?").run('closed-'+id,id);
      db.prepare('DELETE FROM relations WHERE person=?').run(id);
      db.prepare('DELETE FROM inbox WHERE person=?').run(id);
      db.prepare('DELETE FROM images WHERE owner=?').run(id);
      return {closed:true};
    }
    default:throw new Refusal('Choose an available community action.');
  }
  return {};
}

// Local fixtures only. No external accounts, email addresses, keys, provider calls,
// production bindings, scheduled work or payment authority. Explicit session binding
// protects a second tab against actions initiated before an account switch.
export function community(file=':memory:',now=Date.now,controls={}){
  const db=new DatabaseSync(file);
  db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
  transaction(db,()=>populate(db,now()));
  const sessions=new Map(),proofs=challenges();
  function handle(token,b,t=now()){
    const session=sessions.get(token);
    const who=session&&session.until>t?identity(db,session.id):null;
    const q=b.context??{};
    let next=token,output={},actor=who;
    const run=()=>{
      if(b.kind!=='read'){
        insist((b.revisionKey??null)===(who?session.key:null),'The profile changed. Reload before continuing.');
        if(['challenge','challengeWallet'].includes(b.kind)){
          output={challenge:proofs.ask(who,b,t)};
        }else if(b.kind==='verify'){
          const id=proofs.verify(db,who,b,t);
          if(!who){
            for(const [key,old] of sessions)if(old.until<=t)sessions.delete(key);
            insist(sessions.size<512,'Local sessions full. Sign out of unused sessions.');
            actor=identity(db,id);
            if(actor.recovered===t)for(const [key,old] of sessions)if(old.id===id)sessions.delete(key);
            next=randomUUID();sessions.set(next,{id,key:randomUUID(),until:t+DAY});
            if(b.referred===true&&actor&&JSON.parse(actor.stats).joined===t)counter(db,t,'referredJoin');
          }else {session.quote=null;actor=identity(db,id);}
        }else if(b.kind==='logout'){
          sessions.delete(token);actor=null;next='';
        }else if(b.kind==='share'||b.kind==='referredVisit'){
          insist(postById(db,b.id),'Post unavailable.');counter(db,t,b.kind);
        }else{
          insist(who,'Create a free profile to continue.');
          output=action(db,who,b,t,controls,session);
          actor=identity(db,who.id);
          if(!actor){sessions.delete(token);next='';}
        }
      }
      if(['view','share','referredVisit','pixels'].includes(b.kind))
        return {token:next,data:{compact:true,revisionKey:sessions.get(next)?.key??null,...output}};
      const latest=sessions.get(next);
      const data=readCommunity(db,actor,q,t,controls,latest);
      return {token:next,data:{...data,...output,revisionKey:actor?latest.key:null,notice,fixtureWallets}};
    };
    return b.kind==='read'?run():transaction(db,run);
  }
  async function http(request,url){
    const cookie='tenx_community_'+url.port+'=';
    const token=(request.headers.get('cookie')??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie))?.slice(cookie.length);
    if(request.method==='GET'){
      const view=/^\/api\/studio\/community\/(home|earn)$/.exec(url.pathname);
      if(view)return json(handle(token,{kind:'read',context:{page:view[1]}}).data);
      const image=/^\/api\/studio\/community\/image\/([a-f0-9]{64})$/.exec(url.pathname);
      const row=image&&db.prepare(`SELECT png FROM images WHERE id=? AND EXISTS
        (SELECT 1 FROM attachments a JOIN posts p ON p.id=a.post WHERE a.image=? AND p.removed=0)`).get(image[1],image[1]);
      return row?new Response(row.png,{headers:{'content-type':'image/png','cache-control':'no-store',
        'x-content-type-options':'nosniff','content-security-policy':"default-src 'none'"}}):json({},404);
    }
    if(url.pathname!=='/api/studio/community'||request.method!=='POST')return json({},405);
    if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')?.split(';')[0]!=='application/json')return json({},403);
    try{
      const b=await request.json();
      insist(b&&typeof b.kind==='string','Invalid request.');
      const result=handle(token,b);
      return json(result.data,200,result.token!==token?{'set-cookie':cookie+result.token+
        '; Path=/api/studio/community; HttpOnly; SameSite=Strict; Max-Age='+(result.token?86400:0)}:{});
    }catch(error){
      return json({message:error instanceof Refusal?error.message:'Could not apply this request. Check your input or try again.'},400);
    }
  }
  return {db,handle,http,close:()=>db.close()};
}
