// Optional local volume rehearsal. All evidence and scoring are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {openCombinedJournal} from './journal.mjs';
import {DAY} from '../economics.mjs';
import {submission,stake,start,reviewPlan,evaluation,qaAt,settleAt,close,address} from '../earn/fixtures.mjs';

const count=process.env.STUDIO_VOLUME==='10000'?10_000:4200, meme='10X';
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
  const posts=[];
  for(let i=0;i<count;i++) {
    const post=submission(i,{at:start+DAY});
    delete post.cards;
    const {wallet}=post,amount=post.stake.units;
    input.push(frame(start,'credit',{wallet,meme,amount,source:'received',evidence:'in'+i}),
      frame(start,'stake',{wallet,meme,amount}));
    posts.push(post);
  }
  const apply=events=>{
    const answers=[];
    for (let i=0;i<events.length;i+=500) answers.push(...j.append(events.slice(i,i+500)).receipts);
    return answers;
  };
  apply(input);
  const entries=apply(posts.map(p=>earn('submit',p))).map(r=>r.result);
  j.append([earn('open',{at:close,start:close})]);
  const plan=reviewPlan(entries);
  const results=j.jobs(plan).map(job=>evaluation(job));
  const review=earn('review',{...plan,results});
  const snapshot=j.checkpoint();
  assert.throws(()=>j.append([review,review]),/single event/);
  assert.deepEqual(j.checkpoint(),snapshot);
  db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON studio_reward_pages WHEN NEW.part=2 BEGIN SELECT RAISE(ABORT,'offline'); END");
  assert.throws(()=>j.append([review]),/offline/);
  assert.throws(()=>j.checkpoint(),/Reopen/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM studio_reward_pages').get().n,0);
  db.exec('DROP TRIGGER interrupt');
  j=openCombinedJournal(db,{expectedHead:snapshot.head});
  assert.deepEqual(j.checkpoint(),snapshot);
  const receipt=j.append([review]);
  const {reviewDigest,scores}=receipt.receipts[0].result;
  assert.equal(scores.length,count);
  assert.equal(receipt.count,snapshot.count+1);
  assert.deepEqual(j.append([review]),receipt);
  j.append([earn('approve',{id:'approval',start,operator:'review',at:qaAt,reviewDigest})]);
  const proofs=Array.from({length:count},(_,i)=>stake(settleAt,address(i)));
  const settle=earn('settle',{at:settleAt,start,reviewDigest,proofs});
  const paid=j.append([settle]);
  const stored=db.prepare('SELECT seq,COUNT(*) AS pages,SUM(length(payload)) AS bytes FROM studio_reward_pages GROUP BY seq ORDER BY seq').all();
  assert.deepEqual(stored.map(row=>row.seq),[receipt.count,paid.count]);
  assert.ok(stored.every(row=>row.bytes>1_048_576 && row.pages>4));
  const report=j.report(start);
  assert.equal(report.submissions,count);
  assert.equal(report.winners,100);
  const restored=openCombinedJournal(db,{expectedHead:paid.head});
  assert.deepEqual(restored.report(start),report);
  assert.deepEqual(restored.append([settle]),paid);
  assert.equal(restored.checkpoint().head,paid.head);
  assert.equal(restored.report(start).settlementDigest,report.settlementDigest);
  const row=db.prepare('SELECT payload FROM studio_reward_pages WHERE seq=? AND part=0').get(paid.count);
  const wrong=row.payload.slice();
  wrong[0]^=1;
  db.prepare('UPDATE studio_reward_pages SET payload=? WHERE seq=? AND part=0').run(wrong,paid.count);
  assert.throws(()=>restored.append([settle]),/changed cohort/);
  t.diagnostic(JSON.stringify({count,stored,events:paid.count,winners:report.winners}));
});
