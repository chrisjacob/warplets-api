import {randomUUID} from 'node:crypto';
import {insist,Refusal,start,digest} from './rules.mjs';
import {DAY,WEEK,settle,weekStart} from './earn.mjs';
import {createLedger,addSettlement,quoteClaims,startBatch,finishBatch,reportOutage,expireAwards,claimNotices,auditLedger} from './claims.mjs';
import {counter} from './identity.mjs';
import {notify} from './notices.mjs';
import {board,scoreForAuthor} from './publish.mjs';

// Bounded personal rehearsal. The synthetic awards never share a ledger with live funds.
function ledgerFor(db,id){
  const state=db.prepare('SELECT ledger FROM history WHERE person=?').get(id);
  if(!state)return createLedger();
  const ledger=JSON.parse(state.ledger);
  auditLedger(ledger);
  return ledger;
}
function examples(ledger,id,now){
  insist(!ledger.settlements.length,'Sample history already exists.');
  for(let i=16;i>1;i--){
    const week=weekStart(now)-i*WEEK;
    const post={id:'sample-'+i,creatorId:id,submittedAt:week+DAY,level:1,
      ai:{relevance:16,originality:23,value:18}};
    const budgets=Object.fromEntries(Array.from({length:10},(_,j)=>['token-'+(i+j),'100000']));
    const receipt=settle([post],week,budgets,week+9*DAY,{integrityChecked:true});
    addSettlement(ledger,receipt);
  }
  const t=now-5*DAY;
  for(const [i,offset,hours] of [[1,0,48],[2,36,24]]){
    reportOutage(ledger,{id:'interrupt-'+i,from:t+offset*3600000,to:t+(offset+hours)*3600000,
      token:'token-15',verified:true,platformWide:true});
  }
  expireAwards(ledger,now);
}
// One technical report per award and adjusted deadline. The reporter cannot
// supply an amount, destination, incident interval or discretionary score.
const issueKey=a=>'deadline-'+digest([a.creatorId,a.id,a.deadline]);
export function prizes(db,person,now,quote,score){
  const awards=person?ledgerFor(db,person.id):createLedger();
  const rows=person?db.prepare(`SELECT p.id,p.body,p.at,p.candidate,r.evidence FROM posts p INDEXED BY profile_stream
      JOIN revisions r ON r.post=p.id AND r.revision=p.revision
      WHERE p.person=? AND p.removed=0 ORDER BY p.at DESC,p.id LIMIT 70`).all(person.id):[];
  if(person&&typeof score==='string'&&score.length<=80&&!rows.some(p=>p.id===score)){
    const older=db.prepare(`SELECT p.id,p.body,p.at,p.candidate,r.evidence FROM posts p
      JOIN revisions r ON r.post=p.id AND r.revision=p.revision
      WHERE p.id=? AND p.person=? AND p.removed=0`).get(score,person.id);
    if(older)rows.push(older);
  }
  const mine=rows.map(p=>({
      id:p.id,text:JSON.parse(p.body).text.slice(0,320),submittedAt:p.at,
      card:JSON.parse(p.evidence).stamp.card,score:scoreForAuthor(JSON.parse(p.candidate),now)}));
  const lines=awards.awards.filter(a=>a.creatorId===person?.id);
  const keys=lines.map(issueKey);
  const reported=new Set(keys.length?db.prepare(
    'SELECT id,person,action FROM moderation WHERE id IN ('+keys.map(()=>'?').join(',')+')')
    .all(...keys).filter(r=>r.person===person.id&&['report','reviewed','escalated'].includes(r.action)).map(r=>r.id):[]);
  const current=person&&quote?.creatorId===person.id&&quote.wallet===person.wallet&&quote.validUntil>now;
  return {board:board(db,'week',weekStart(now)),daily:board(db,'day',start(now)),mine,
    awards:lines.map((a,i)=>reported.has(keys[i])?{...a,reported:true}:a),outages:awards.outages,quote:current?quote:null};
}
export function handlePrize(db,person,b,now,session){
  const creatorId=person.id,wallet=person.wallet;
  const ledger=ledgerFor(db,creatorId);
  try{
    if(b.kind==='claimIssue'){
      const line=ledger.awards.find(a=>a.id===b.id&&a.creatorId===creatorId);
      insist(line,'Open a current award to report an issue.');
      const result=db.prepare('INSERT OR IGNORE INTO moderation VALUES(?,?,?,?,?,?,?)').run(
        issueKey(line),creatorId,now,'report','Deadline review · '+line.token+' · week of '+
          new Date(line.week).toISOString().slice(0,10),'community.claims.1',
        JSON.stringify({award:line.id,deadline:line.deadline,incidents:line.incidents}));
      if(result.changes)counter(db,now,'report');
      return;
    }
    if(b.kind==='rehearse'){
      examples(ledger,creatorId,now);
      notify(db,creatorId,'rewards','/earn#claims','Your sample awards are ready to review.',now,creatorId+'-examples');
      if(claimNotices(ledger,creatorId,now).length)
        notify(db,creatorId,'expiry','/earn#claims','Review your adjusted deadlines.',now,creatorId+'-expiry');
    }else if(b.kind==='quote'){
      insist(wallet,'Verify a sample wallet before quoting.');
      const quote=quoteClaims(ledger,{creatorId,wallet,ids:b.ids,now});
      session.quote=quote;session.quoteId=randomUUID();return;
    }else if(b.kind==='claim'){
      insist(session.quote&&session.quoteId===b.quoteId,'Review a fresh quote.');
      insist(['pending','failed','confirmed'].includes(b.outcome),'Choose a simulated outcome.');
      const batch=startBatch(ledger,session.quote,b.index,{creatorId,wallet,now,approved:true,
        verifiedAt:person.linked,recoveredAt:person.recovered});
      if(b.outcome!=='pending')finishBatch(ledger,batch.id,b.outcome,now);
      if(b.outcome==='confirmed')counter(db,now,'claim');
    }else if(b.kind==='resolve'){
      insist(ledger.attempts.some(a=>a.id===b.batch&&a.creatorId===creatorId&&a.status==='pending'),'Review pending claims.');
      finishBatch(ledger,b.batch,'confirmed',now);
      counter(db,now,'claim');
    }else insist(b.kind==='expire','Unknown award action.');
    expireAwards(ledger,now);
    auditLedger(ledger);
    session.quote=null;
    db.prepare('INSERT INTO history VALUES(?,?) ON CONFLICT(person) DO UPDATE SET ledger=excluded.ledger WHERE ledger<>excluded.ledger')
      .run(creatorId,JSON.stringify(ledger));
  }catch(error){
    if(error instanceof Refusal)throw error;
    throw new Refusal('Recheck your selection, deadline and quote. A fresh sample wallet proof is required within five minutes.');
  }
}
