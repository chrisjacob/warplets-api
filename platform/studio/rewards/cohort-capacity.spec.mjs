// Optional local volume rehearsal. All evidence and scoring are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openCombinedJournal} from './journal.mjs';
import {DAY} from '../economics.mjs';
import {submission,stake,start,reviewPlan,evaluation,qaAt,settleAt,close,address} from '../earn/fixtures.mjs';

const volume=process.env.STUDIO_VOLUME;
const count=volume==='70000'?70_000:volume==='10000'?10_000:4200, meme='10X';
const wallets=Math.min(count,10_000);
const progress=stage=>console.log(JSON.stringify({stage,entries:count,wallets,peakKiB:process.resourceUsage().maxRSS}));
test('large weekly QA and settlement each remain one replayable decision',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  let j=openCombinedJournal(db);
  let n=0;
  const frame=(at,kind,body)=>({kind,at,slot:at,order:n,eventId:'obs'+n++,...body});
  const earn=(action,body)=>({kind:'earn',order:n,eventId:'obs'+n++,slot:body.at,action,body});
  const input=[
    earn('open',{at:start,start}),
    frame(start,'open',{id:meme,priceLamports:10000000n,founding:true,opensAt:start}),
    frame(start,'launch',{id:meme,successful:true}),
  ];
  for(let i=0;i<wallets;i++) {
    const wallet=address(i),amount=stake(start,wallet).units;
    input.push(frame(start,'credit',{wallet,meme,amount,source:'received',evidence:'in'+i}),
      frame(start,'stake',{wallet,meme,amount}));
  }
  const apply=events=>{
    const answers=[];
    for (let i=0;i<events.length;i+=500) answers.push(...j.append(events.slice(i,i+500)).receipts);
    return answers;
  };
  apply(input);
  input.length=0;
  const entries=[];
  for (let day=0;day<count/wallets;day++) {
    for (let offset=0;offset<wallets;offset+=500) {
      const batch=[];
      for(let i=offset;i<Math.min(wallets,offset+500);i++) {
        const post=submission(i+day*wallets,{wallet:address(i),at:start+60+day*DAY});
        post.link.authorId=post.post.authorId=String(i+1);
        delete post.cards;
        batch.push(earn('submit',post));
      }
      entries.push(...apply(batch).map(r=>r.result));
    }
    progress('admitted-day-'+(day+1));
  }
  assert.equal(entries.length,count);
  j.append([earn('open',{at:close,start:close})]);
  const plan=reviewPlan(entries);
  const results=j.jobs(plan).map(job=>evaluation(job));
  const review=earn('review',{...plan,results});
  progress('prepared');
  const snapshot=j.checkpoint();
  assert.throws(()=>j.append([review,review]),/single event/);
  assert.deepEqual(j.checkpoint(),snapshot);
  db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON studio_reward_pages WHEN NEW.part=2 BEGIN SELECT RAISE(ABORT,'offline'); END");
  assert.throws(()=>j.append([review]),/offline/);
  assert.throws(()=>j.checkpoint(),/Reopen/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM studio_reward_pages').get().n,0);
  db.exec('DROP TRIGGER interrupt');
  progress('rolled-back');
  j=null;
  j=openCombinedJournal(db,{expectedHead:snapshot.head});
  assert.deepEqual(j.checkpoint(),snapshot);
  const receipt=j.append([review]);
  const {reviewDigest,scores}=receipt.receipts[0].result;
  assert.equal(scores.length,count);
  assert.equal(receipt.count,snapshot.count+1);
  assert.deepEqual(j.append([review]),receipt);
  j.append([earn('approve',{id:'approval',start,operator:'review',at:qaAt,reviewDigest})]);
  progress('reviewed');
  const proofs=Array.from({length:wallets},(_,i)=>stake(settleAt,address(i)));
  const settle=earn('settle',{at:settleAt,start,reviewDigest,proofs});
  const paid=j.append([settle]);
  const stored=db.prepare('SELECT seq,COUNT(*) AS pages,SUM(length(payload)) AS bytes FROM studio_reward_pages GROUP BY seq ORDER BY seq').all();
  assert.deepEqual(stored.map(row=>row.seq),[receipt.count,paid.count]);
  assert.ok(stored.every(row=>row.bytes>1_048_576 && row.pages>4));
  const report=j.report(start);
  assert.equal(report.submissions,count);
  assert.equal(report.winners,100);
  const scored=j.explainedReport(start);
  assert.equal(scored.breakdown.length,100);
  assert.equal(scored.breakdown.reduce((s,r)=>s+r.points,0),report.points);
  assert.equal(scored.breakdown.reduce((s,r)=>s+BigInt(r.awards[0]),0n),BigInt(report.budgets[0].paid));
  progress('settled');
  j=null;
  const restored=openCombinedJournal(db,{expectedHead:paid.head});
  assert.deepEqual(restored.report(start),report);
  assert.deepEqual(restored.explainedReport(start),scored);
  assert.deepEqual(restored.append([settle]),paid);
  assert.equal(restored.checkpoint().head,paid.head);
  assert.equal(restored.report(start).settlementDigest,report.settlementDigest);
  const row=db.prepare('SELECT payload FROM studio_reward_pages WHERE seq=? AND part=0').get(paid.count);
  const wrong=row.payload.slice();
  wrong[0]^=1;
  db.prepare('UPDATE studio_reward_pages SET payload=? WHERE seq=? AND part=0').run(wrong,paid.count);
  assert.throws(()=>restored.append([settle]),/changed cohort/);
  progress('restored');
  t.diagnostic(JSON.stringify({count,wallets,stored,events:paid.count,winners:report.winners}));
});
