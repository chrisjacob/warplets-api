import {randomUUID,randomInt} from 'node:crypto';
import cfg from '../community-v2.json' with {type:'json'};
import participation from '../participation-v3.json' with {type:'json'};
import {DAY,initial,insist,digest,trust,streak,valuation,start} from './rules.mjs';
import {weekStart,WEEK} from './earn.mjs';
import {defaults,notify} from './notices.mjs';

export const fixtureWallets=['Aurora','Comet','Eclipse'];
export const avatarCount=16;
// Project only the public preset. Older profiles have no selection, and
// SQLite's json_extract alone would treat a JSON boolean as a number.
export const avatarColumn=`CASE WHEN json_type(p.settings,'$.avatar')='integer'
  AND json_extract(p.settings,'$.avatar') BETWEEN 0 AND ${avatarCount-1}
  THEN json_extract(p.settings,'$.avatar') END AS avatar`;
// Keep recovery generations private and separate from the timestamp used by
// claim proofs. Old stores need no rewrite. The first recovery adds one indexed
// evidence row, including when two processes recover at the same millisecond.
const privateAccount=`SELECT p.*,${avatarColumn}, CASE WHEN p.recovered IS NOT NULL THEN
  (SELECT value FROM evidence WHERE key='recovery:'||p.id) END AS recoveryStamp
  FROM people p WHERE p.deleted=0`;
export const identity=(db,id)=>db.prepare(privateAccount+' AND p.id=?').get(id);
const byName=(db,name)=>db.prepare(privateAccount+' AND p.name=?').get(name);
export function account(db,name,provider,now,id=randomUUID()){
  const stats=initial(now);
  db.prepare('INSERT INTO people(id,name,provider,stats,settings) VALUES(?,?,?,?,?)')
    .run(id,name,provider,JSON.stringify(stats),JSON.stringify(defaults));
  return id;
}
export function counter(db,now,metric,segment='all'){
  db.prepare('INSERT INTO community_counts VALUES(?,?,?,1) ON CONFLICT(day,metric,segment) DO UPDATE SET total=total+1')
    .run(start(now),metric,segment);
}
// All challenges are fixtures. A separate cookie never creates a wallet session.
export function challenges(store){
  const pending=new Map();
  return {
    ask(person,b,now,sessionKey){
      insist(pending.size<500||[...pending.values()].some(v=>v.until<=now),'Verification is busy. Please retry later.');
      if(pending.size>=500)for(const [id,p] of pending)if(p.until<=now)pending.delete(id);
      const wallet=b.kind==='challengeWallet';
      const name=wallet?b.wallet:b.name?.trim();
      if(wallet){
        insist(person&&fixtureWallets.includes(name)&&b.disclosed===true,'Review the public wallet association.');
      }else{
        // Reconfirm for sign-in and recovery. No date of birth or location
        // is requested or stored. This demo cannot verify a person's age.
        insist(b.ageConfirmed===true,'Confirm you are at least '+participation.access.minimumAge+' years old.');
        insist(!person&&participation.access.methods.includes(b.provider)&&typeof name==='string'&&
          /^[a-z][a-z0-9_-]{2,19}$/i.test(name),'Use a fictional alias of 3–20 letters, numbers or dashes.');
      }
      const id=randomUUID(),pin=String(randomInt(100000,1000000)),until=now+300000;
      const message=wallet?'10X local preview · Associate sample '+name+' with '+person.name+
        ' publicly. No transaction or transfer. Challenge '+id:'Simulated '+(b.provider==='google'?'Google':'10X email')+' verification for '+name;
      const data={id,pin,until,message};
      // Pin both an existing profile and the absence of one. A code issued
      // before closure or registration cannot follow an alias to a new owner.
      const target=wallet?person:store&&byName(store,name);
      pending.set(id,{...data,issued:now,person:person?.id,name,wallet,provider:b.provider,recovery:b.recovery===true,
        target:target?.id,recovered:target?.recovered,stamp:target?.recoveryStamp,
        sessionKey:wallet?sessionKey:undefined,linked:person?.linked});
      return data;
    },
    verify(db,person,b,now,sessionKey){
      const proof=pending.get(b.challenge);
      pending.delete(b.challenge);
      insist(proof&&proof.issued<=now&&proof.until>now&&proof.pin===b.pin&&proof.person===person?.id,
        'Expired or invalid proof. Start again.');
      const existing=proof.wallet?identity(db,person.id):byName(db,proof.name);
      insist(proof.target===existing?.id&&proof.recovered===existing?.recovered&&proof.stamp===existing?.recoveryStamp,
        'The profile changed. Start a new proof.');
      if(proof.wallet){
        insist(proof.sessionKey===sessionKey&&proof.linked===existing.linked,
          'The profile changed. Start a new wallet proof.');
        person=existing;
        insist(b.approved===true,'Review the public association.');
        const next=proof.name;
        const stats=JSON.parse(person.stats);
        const changedAt=stats.walletChanged??person.linked;
        insist(!changedAt||person.wallet===next||now>=changedAt+cfg.walletCooldownDays*DAY,'Wait seven days before replacing this wallet.');
        insist(!db.prepare('SELECT 1 FROM people WHERE wallet=? AND id<>?').get(next,person.id),'This wallet is already linked.');
        const assigned=usage(db,'wallet:'+next,now);
        insist(!assigned||assigned===person.id,'This wallet has already benefited another creator this week.');
        stats.walletChanged=person.wallet===next?changedAt:now;
        db.prepare('UPDATE people SET wallet=?,linked=?,stats=? WHERE id=?').run(next,now,JSON.stringify(stats),person.id);
        db.prepare('INSERT INTO proof_history VALUES(?,?,?,?)').run(person.id,next,now,digest([proof.id,proof.message]));
        notify(db,person.id,'security','/social/profile','Sample wallet verified. Check your public details.',now,proof.id);
        return {id:person.id,created:false};
      }
      insist(!proof.recovery||existing,'Recovery requires an existing profile.');
      insist(!existing||(!existing.deleted&&existing.provider===proof.provider),'Use the original sign-in method or choose another alias.');
      const id=existing?.id??account(db,proof.name,proof.provider,now);
      if(existing&&proof.recovery){
        // Never let a clock rollback make an older wallet proof look newer.
        insist(now>=(existing.linked??0)&&now>=(existing.recovered??0),'Check the local clock and restart recovery.');
        db.prepare('UPDATE people SET recovered=? WHERE id=?').run(now,id);
        db.prepare('INSERT INTO evidence VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
          .run('recovery:'+id,randomUUID());
        notify(db,id,'security','/social/profile','Account recovered. Verify wallet control again before claiming.',now,proof.id);
      }
      counter(db,now,existing?'login':'registration');
      return {id,created:!existing,recovered:proof.recovery};
    }
  };
}
function usage(db,asset,now){
  return db.prepare('SELECT person FROM entitlement WHERE week=? AND asset=?').get(weekStart(now),asset)?.person;
}
function prices(db) {
  return JSON.parse(db.prepare("SELECT value FROM evidence WHERE key='prices'").get()?.value??'{}');
}
function positionInfo(wallet,refs,now,boost) {
  const positions=wallet?JSON.parse(wallet.positions):[];
  const discovery=valuation(positions,refs,now,boost);
  const sustained=!!(wallet&&wallet.sinceTime&&now-wallet.sinceTime>=30*DAY&&
    positions.some(p=>p.verified&&p.quantity>0&&p.at<=now&&now-p.at<15*60_000));
  return {positions,discovery,sustained};
}
export function holdings(db,person,now,boost=true){
  const wallet=person.wallet&&db.prepare('SELECT * FROM wallets WHERE id=?').get(person.wallet);
  const positions=positionInfo(wallet,wallet?prices(db):{},now,boost);
  const cards=wallet?db.prepare(`SELECT c.id,c.level,e.person FROM cards c
    LEFT JOIN entitlement e ON e.week=? AND e.asset='card:'||c.id
    WHERE c.owner=? AND c.active=1 ORDER BY c.level DESC,c.id LIMIT 100`)
    .all(weekStart(now),wallet.id).map(({id,level,person:owner})=>({
      id,level,status:!owner?'Available':owner===person.id?'Used by you':'Used elsewhere'
    })):[];
  const assigned=person.wallet&&usage(db,'wallet:'+person.wallet,now);
  const eligible=!assigned||assigned===person.id;
  let usable=eligible?cards.find(c=>c.status!=='Used elsewhere'):null;
  // The display page is not a holding cap. On the exceptional all-used page
  // resolve the first eligible lower Card in the active ownership index.
  if(eligible&&!usable&&cards.length===100){
    const extra=db.prepare(`SELECT c.id,c.level,e.person FROM cards c
      LEFT JOIN entitlement e ON e.week=? AND e.asset='card:'||c.id
      WHERE c.owner=? AND c.active=1 AND (e.person IS NULL OR e.person=?)
      ORDER BY c.level DESC,c.id LIMIT 1`).get(weekStart(now),wallet.id,person.id);
    if(extra)usable={id:extra.id,level:extra.level,status:extra.person?'Used by you':'Available'};
  }
  return {...positions,cards,usable,reset:weekStart(now)+WEEK};
}
export function snapshot(db,person,now,post){
  const {usable}=holdings(db,person,now);
  function assign(asset){
    db.prepare('INSERT OR IGNORE INTO entitlement VALUES(?,?,?,?)').run(weekStart(now),asset,person.id,post);
    insist(usage(db,asset,now)===person.id,'Weekly entitlement already in use.');
  }
  if(person.wallet)assign('wallet:'+person.wallet);
  if(usable)assign('card:'+usable.id);
  return {level:usable?.level??1,card:usable?.id??null,wallet:person.wallet};
}
function describe(person,now,h,highest) {
  const stats=streak(JSON.parse(person.stats),now);
  const {title,percent,limit,breakdown,penalty}=trust(stats,now,highest!=null,h.sustained);
  const result={id:person.id,name:person.name,avatar:person.avatar,wallet:person.wallet,streak:stats.streak,badges:stats.badges,
    title,percent,highest,discovery:h.discovery,positions:h.positions};
  return {result,limit,breakdown,penalty,stats};
}

// Read only each author's public fields. The indexed probes visit at most one
// active Card and four exact relationship keys per author. No per-Card checks
// or full follow-list scans on public reads. A block in either direction wins.
export function publicProfiles(db,ids,viewer,now,boost=true) {
  const distinct=[...new Set(ids)];
  const result=new Map();
  if(!distinct.length)return result;
  insist(distinct.length<=40,'Reduce the number of creators.');
  // Guests have no relationship state. Omit all four relation lookups
  // instead of issuing a probe for a NULL viewer on every author.
  const signedIn=viewer!=null;
  const social=signedIn?`,
      EXISTS(SELECT 1 FROM relations WHERE person=? AND kind='follow' AND other=p.id) AS following,
      EXISTS(SELECT 1 FROM relations WHERE person=? AND kind='mute' AND other=p.id) AS muted`:'';
  const blocks=signedIn?`
      AND NOT EXISTS(SELECT 1 FROM relations WHERE person=? AND kind='block' AND other=p.id)
      AND NOT EXISTS(SELECT 1 FROM relations WHERE person=p.id AND kind='block' AND other=?)`:'';
  const rows=db.prepare(`SELECT p.id,p.name,p.stats,p.wallet,w.positions,w.sinceTime,${avatarColumn},
      CASE WHEN w.id IS NOT NULL THEN
        (SELECT level FROM cards WHERE owner=w.id AND active=1 ORDER BY level DESC,id LIMIT 1)
      END AS highest${social}
    FROM people p LEFT JOIN wallets w ON w.id=p.wallet
    WHERE p.deleted=0 AND p.id IN (${distinct.map(()=>'?').join(',')})${blocks}`)
    .all(...(signedIn?[viewer,viewer,...distinct,viewer,viewer]:distinct));
  const refs=rows.some(r=>r.positions)?prices(db):{};
  for(const row of rows) {
    const financial=positionInfo(row.positions?row:null,refs,now,boost);
    const entry=describe(row,now,financial,row.highest).result;
    result.set(row.id,{...entry,following:!!row.following,muted:!!row.muted});
  }
  return result;
}

export function profile(db,person,now,self=false,boost=true){
  const h=holdings(db,person,now,boost);
  const {result,limit,breakdown,penalty,stats}=describe(person,now,h,h.cards[0]?.level??null);
  if(!self)return result;
  const used=db.prepare('SELECT count(*) AS n FROM slots WHERE person=? AND day=?').get(person.id,start(now)).n;
  const settings=JSON.parse(person.settings);
  delete settings.avatar;
  return {...result,...h,limit,breakdown,penalty,used,bank:stats.bank,settings,
    social:stats.social,walletChanged:stats.walletChanged??person.linked,linked:person.linked,recovered:person.recovered};
}
