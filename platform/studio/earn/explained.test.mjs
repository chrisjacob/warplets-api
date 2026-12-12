import test from 'node:test';
import assert from 'node:assert/strict';
import {EarnLedger} from './cohort.mjs';
import {weeklyReportRequest} from './review.mjs';
import {earnDemo} from './demo.mjs';
import {reviewExercise} from './qa.mjs';
import {address,submission,start,stake,fixtureWeek,evaluation,qaAt,settleAt,reviewPlan} from './fixtures.mjs';

test('score breakdown follows the entry through reversed model answers, ranking, claims and replay',()=>{
  const ledger=new EarnLedger();
  ledger.open(fixtureWeek({influenceBps:2500}));
  const entries=[6,1,10].map((level,i)=>ledger.submit(submission(i,{level})));
  const plan=reviewPlan(entries);
  const results=ledger.jobs(plan).map((job,i)=>evaluation(job,[25,80,19][i])).reverse();
  const {reviewDigest}=ledger.review({...plan,results});
  ledger.approve({id:'ready',operator:'qa',at:qaAt,start,reviewDigest});
  assert.throws(()=>ledger.explainedReport(start),/settled week/);
  ledger.settle({start,at:settleAt,reviewDigest,proofs:[0,1].map(i=>stake(settleAt,address(i)))});
  const full=ledger.explainedReport(start);
  assert.deepEqual(full.breakdown.map(row=>[row.raw,row.level,row.rankScaled,row.points]),
    [[80,1,800000,80],[25,6,562500,150]]);
  assert.deepEqual(full.breakdown.map(row=>[row.relevance,row.originality,row.community,row.impact]),
    [[25,35,20,0],[25,0,0,0]]);
  assert.throws(()=>full.breakdown[0].awards[0]='0',TypeError);
  const wallet=address(0),amount=ledger.balance(wallet,'10X');
  assert.equal(full.breakdown[1].awards[0],String(amount));
  ledger.claim({id:'claim',at:settleAt,sessionWallet:wallet,wallet,meme:'10X',amount});
  assert.deepEqual(EarnLedger.replay(ledger.journal(),ledger.checkpoint()).explainedReport(start),full);
  assert.doesNotMatch(JSON.stringify(full),/post-|wallet|author|quote|jobId|SYNTHETIC|integrity|evidence|untrusted|reason/i);
  const draft=ledger.draftRequest(start);
  assert.deepEqual(JSON.parse(draft.input[0].content[0].text).aggregates,ledger.report(start));
  assert.doesNotMatch(JSON.stringify(draft),/breakdown|rankScaled|community":|originality/);
});

test('only numeric final results appear and they exhaust each awarded budget exactly',()=>{
  const qa=reviewExercise().report;
  assert.deepEqual(qa.breakdown.map(r=>r.raw),[79,23]);
  for(const report of [qa,earnDemo()]) {
    assert.equal(report.breakdown.length,report.winners);
    for (const [i,budget] of report.budgets.entries()) {
      let total=0n;
      for(const row of report.breakdown) {
        assert.deepEqual(Object.keys(row).sort(),['awards','community','impact','level','originality','points','rankScaled','raw','relevance']);
        assert.equal(row.awards.length,report.budgets.length);
        assert.equal(BigInt(row.awards[i]),BigInt(budget.accrued)*BigInt(row.points)/BigInt(report.denominator));
        total+=BigInt(row.awards[i]);
      }
      assert.equal(total,BigInt(budget.paid));
    }
  }
});

test('draft rejects expanded rows, private fields and malformed or unbalanced aggregates',()=>{
  const full=earnDemo();
  assert.throws(()=>weeklyReportRequest(full));
  const {breakdown,...report}=full;
  const [first]=report.budgets;
  assert.doesNotThrow(()=>weeklyReportRequest(report));
  for(const patch of [{wallet:'private'},{model:'unknown'},{winners:'1'}, {reviewDigest:'missing'},
    {budgets:[{...first,link:'private'}]}, {budgets:[{...first,paid:'10'}]},
    {budgets:[{...first,paid:'secret'}]}, {budgets:[{...first,meme:{wallet:'private'}}]}])
    assert.throws(()=>weeklyReportRequest({...report,...patch}));
});
