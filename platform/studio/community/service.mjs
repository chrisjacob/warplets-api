import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {json} from '../../server/responses.mjs';
import {DAY,insist,Refusal,notice,digest} from './rules.mjs';
import {identity,counter,challenges,fixtureWallets,avatarCount} from './identity.mjs';
import {postReference,publish,remove,interact,blocked,moderate,mine,copyLinks} from './publish.mjs';
import {handlePrize} from './prizes.mjs';
import {auditLedger} from './claims.mjs';
import {pixelsToPNG} from './media.mjs';
import {preferences} from './notices.mjs';
import {readCommunity} from './feed.mjs';
import {populate} from './seed.mjs';

export function transaction(db,fn){
  db.exec('BEGIN IMMEDIATE');
  try{const value=fn();db.exec('COMMIT');return value;}
  catch(error){db.exec('ROLLBACK');throw error;}
}

const pixelChunk=28000;
const compactActions=new Set(['view','share','referredVisit','pixels','textPart']);

// The article buffer and non-final RGB slices live only in the signed-in
// session. Avoid a SQLite writer reservation while they are in transit.
// Every part still checks the durable profile generation. A final image
// always needs a transaction, including a single-slice image.
function stagingOnly(b){
  if(b.kind==='textPart')return true;
  if(b.kind!=='pixels')return false;
  return Number.isSafeInteger(b.index)&&b.index>=0&&Number.isInteger(b.width)&&Number.isInteger(b.height)&&
    (b.index+1)*pixelChunk<4*b.width*b.height;
}

function action(db,who,b,now,controls,session){
  const id=who.id;
  switch(b.kind){
    case 'textPart':{
      insist(typeof b.part==='string'&&b.part.length>0&&b.part.length<=4000&&Number.isInteger(b.index)&&
        typeof b.upload==='string'&&/^[0-9a-f-]{36}$/.test(b.upload),'Check article text.');
      if(b.index===0)session.article={id:b.upload,text:'',next:0,until:now+120000};
      const draft=session.article;
      insist(draft?.id===b.upload&&draft.next===b.index&&draft.until>now&&b.index<6,'Restart this article upload.');
      draft.next++;draft.text+=b.part;
      return {part:b.index};
    }
    case 'publish': {
      if(b.upload){
        const draft=session.article;
        insist(draft?.id===b.upload&&draft.next===b.parts&&draft.until>now,'Recheck the saved article.');
        b.text=draft.text;session.article=null;
      }
      insist(!Object.hasOwn(b,'seedId'),'Use a generated ID.');
      const result=publish(db,who,b,now,controls);
      if(result.action==='approve'&&b.retry){
        db.prepare("UPDATE moderation SET action='retried' WHERE id=? AND person=? AND action='queued'").run(b.retry,id);
      }
      return result;
    }
    case 'recheck':{
      const row=db.prepare("SELECT payload FROM moderation WHERE id=? AND person=? AND action IN ('block','correct')").get(b.id,id);
      insist(row&&JSON.parse(row.payload).text,'Only an original moderation decision can be checked.');
      db.prepare("UPDATE moderation SET action='hold',reason=? WHERE id=?")
        .run('Factual review requested. Publication is still on hold.',b.id);
      break;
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
        if(b.kind==='block'){
          const unfollow=db.prepare("DELETE FROM relations WHERE person=? AND kind='follow' AND other=?");
          unfollow.run(id,b.id);unfollow.run(b.id,id);
        }
      }else db.prepare('DELETE FROM relations WHERE person=? AND kind=? AND other=?').run(id,b.kind,b.id);
      break;
    }
    case 'report':{
      const p=postReference(db,b.id);
      insist(p&&['Rights','Impersonation','Safety','Factual error','Technical issue'].includes(b.reason),'Choose a factual report.');
      const receipt=moderate(db,id,now,'report',b.reason,{post:p.id,revision:p.revision});
      return {receipt};
    }
    case 'seen':{
      // Acknowledge the displayed page only. Never mark a newer security notice by accident.
      const ids=b.ids;
      insist(Array.isArray(ids)&&ids.length>0&&ids.length<=50&&ids.every(Number.isSafeInteger),'Choose the visible notices.');
      db.prepare('UPDATE inbox SET seen=1 WHERE person=? AND seen=0 AND id IN ('+ids.map(()=>'?').join(',')+')').run(id,...ids);
      break;
    }
    case 'avatar':{
      insist(Number.isInteger(b.avatar)&&b.avatar>=0&&b.avatar<avatarCount,'Choose an available avatar.');
      if(who.avatar!==b.avatar)db.prepare("UPDATE people SET settings=json_set(settings,'$.avatar',CAST(? AS INTEGER)) WHERE id=?")
        .run(b.avatar,id);
      break;
    }
    case 'preferences':
      db.prepare('UPDATE people SET settings=json_patch(settings,?) WHERE id=?').run(JSON.stringify(preferences(b.settings)),id);
      break;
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
        typeof chunk==='string'&&chunk.length>0&&chunk.length<=pixelChunk&&/^[A-Za-z0-9+/]+$/.test(chunk),
        'Check your image dimensions and pixel data.');
      if(index===0)session.upload={width,height,next:0,data:'',expires:now+120000};
      const upload=session.upload;
      insist(upload&&upload.width===width&&upload.height===height&&upload.next===index&&now<upload.expires&&
        chunk.length===Math.min(pixelChunk,4*width*height-upload.data.length),'Restart this image upload.');
      upload.data+=chunk;upload.next++;
      if(upload.data.length<4*width*height)return {part:index};
      session.upload=null;
      b.data=upload.data;
    }
    // Only regenerated pixels may become local display assets.
    case 'image':{
      insist(!controls.paused,'Media is paused. Keep your local draft.');
      insist(db.isTransaction,'Restart this image upload.');
      insist(db.prepare('SELECT count(*) AS n FROM (SELECT 1 FROM images WHERE owner=? AND at>? LIMIT 40)').get(id,now-DAY).n<40,'Image allowance reached for today.');
      const png=pixelsToPNG(b.width,b.height,b.data);
      const key=digest([id,b.data,b.width,b.height]);
      db.prepare('INSERT OR IGNORE INTO images VALUES(?,?,?,?)').run(key,id,png,now);
      return {image:key};
    }
    case 'rehearse':case 'claimIssue':case 'quote':case 'claim':case 'resolve':case 'expire':
      handlePrize(db,who,b,now,session);break;
    case 'deleteAccount':{
      insist(b.confirm===who.name,'Confirm your alias to close the profile.');
      const record=db.prepare('SELECT ledger FROM history WHERE person=?').get(id);
      if(record){
        const ledger=JSON.parse(record.ledger);
        auditLedger(ledger);
        insist(!ledger.attempts.some(a=>a.creatorId===id&&a.status==='pending'),
          'A claim is pending. Open Earn, go to Claims and choose Reconcile batch before closing this profile.');
      }
      // Keep the private history and CC0 receipts. Withdraw at most 50 posts
      // at once and require a continuation only when another row exists.
      const rows=db.prepare('SELECT id FROM posts WHERE person=? AND removed=0 LIMIT 51').all(id);
      for(const row of rows.slice(0,50))remove(db,id,row.id,now);
      if(rows.length>50)return {more:true};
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
  const sessions=new Map(),proofs=challenges(db);
  function handle(token,b,t=now()){
    const run=()=>{
      const session=sessions.get(token);
      const account=session&&session.until>t?identity(db,session.id):null;
      const who=account&&account.recovered===session.recovered&&account.recoveryStamp===session.stamp?account:null;
      // Invalidate cached drafts and quotes even on a read. A different
      // local process may have recovered or closed this profile.
      if(session&&!who)sessions.delete(token);
      if(session?.article?.until<=t)session.article=null;
      if(session?.upload?.expires<=t)session.upload=null;
      const q=b.context??{};
      let next=token,output={},actor=who;

      if(b.kind!=='read'){
        insist((b.revisionKey??null)===(who?session.key:null),'The profile changed. Reload before continuing.');
        if(['challenge','challengeWallet'].includes(b.kind)){
          output={challenge:proofs.ask(who,b,t,who?session.key:undefined)};
        }else if(b.kind==='verify'){
          const {id,created,recovered}=proofs.verify(db,who,b,t,who?session.key:undefined);
          if(!who){
            for(const [key,old] of sessions)if(old.until<=t||(recovered&&old.id===id))sessions.delete(key);
            insist(sessions.size<512,'Local sessions full. Sign out of unused sessions.');
            actor=identity(db,id);
            next=randomUUID();
            sessions.set(next,{id,key:randomUUID(),until:t+DAY,recovered:actor.recovered,stamp:actor.recoveryStamp});
            if(typeof b.referred==='string'&&created&&postReference(db,b.referred)){
              const result=db.prepare('UPDATE attribution SET joins=joins+1 WHERE post=? AND visits>joins').run(b.referred);
              if(result.changes)counter(db,t,'referredJoin');
            }
          }else {session.quote=null;actor=identity(db,id);}
        }else if(b.kind==='logout'){
          sessions.delete(token);actor=null;next='';
        }else if(b.kind==='share'||b.kind==='referredVisit'){
          insist(postReference(db,b.id),'Post unavailable.');
          counter(db,t,b.kind);
          const sharing=b.kind==='share';
          db.prepare('INSERT INTO attribution(post,shares,visits) VALUES(?,?,?) ON CONFLICT(post) DO UPDATE SET shares=shares+excluded.shares,visits=visits+excluded.visits')
            .run(b.id,sharing?1:0,sharing?0:1);
        }else{
          insist(who,'Create a free profile to continue.');
          output=action(db,who,b,t,controls,session);
          // Compact acknowledgements never include a refreshed profile.
          if(!compactActions.has(b.kind))actor=identity(db,who.id);
          if(!actor){
            for(const [key,old] of sessions)if(old.id===who.id)sessions.delete(key);
            next='';
          }
        }
      }
      if(compactActions.has(b.kind))
        return {token:next,data:{compact:true,revisionKey:sessions.get(next)?.key??null,...output}};
      const latest=sessions.get(next);
      const data=readCommunity(db,actor,q,t,controls,latest);
      return {token:next,data:{...data,...output,revisionKey:actor?latest.key:null,expires:actor?latest.until:null,notice,fixtureWallets}};
    };
    return b.kind==='read'||stagingOnly(b)?run():transaction(db,run);
  }
  async function http(request,url){
    const cookie='tenx_community_'+url.port+'=';
    const token=(request.headers.get('cookie')??'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie))?.slice(cookie.length);
    if(request.method==='GET'){
      const view=/^\/api\/studio\/community\/(home|earn)$/.exec(url.pathname);
      if(view)return json(handle(token,{kind:'read',context:{page:view[1]}}).data);
      const image=/^\/api\/studio\/community\/image\/([a-f0-9]{64})$/.exec(url.pathname);
      const row=image&&db.prepare(`SELECT png FROM images WHERE id=? AND EXISTS
        (SELECT 1 FROM attachments a INDEXED BY image_visibility CROSS JOIN posts p ON p.id=a.post
          WHERE a.image=? AND p.removed=0)`).get(image[1],image[1]);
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
