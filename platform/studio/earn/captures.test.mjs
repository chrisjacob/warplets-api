import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalJson} from '../../security/canonical.mjs';
import {sha256Sync} from '../../security/node-crypto.mjs';
import {EarnLedger} from './cohort.mjs';
import {fixturePng} from './image.mjs';
import {fixtureWeek,submission,reviewPlan} from './fixtures.mjs';
import {BENCHMARK} from './review.mjs';
import {bundleDigest,inspectBatch,compareBatches} from './captures.mjs';
import {syntheticRow,reviewExercise} from './qa.mjs';

function demo(image=false) {
  const l=new EarnLedger();
  l.open(fixtureWeek());
  const blobs=new Map();
  const entries=[1,2].map(i=>{
    const post=submission(i);
    if(i===1 && image) {
      const data=fixturePng(2,1,Uint8Array.of(1,2,3,4,5,6));
      const hash=sha256Sync(data);
      blobs.set(hash,data);
      post.post.images=[hash];
    }
    return l.submit(post);
  });
  const plan=reviewPlan(entries);
  const jobs=l.jobs(plan);
  const rows=jobs.map((job,i)=>syntheticRow(job,50+i,blobs));
  const inspect=items=>inspectBatch(jobs,items,bundleDigest(items),blobs);
  return {l,blobs,plan,jobs,rows,inspect};
}

test('full cohort QA, factual evidence correction, settlement and report replay stay synthetic and private',()=>{
  const result=reviewExercise();
  assert.deepEqual(result,reviewExercise());
  assert.equal(result.providerCalled,false);
  assert.equal(result.executable,false);
  assert.equal(result.comparison.thresholdChanges,1);
  assert.equal(result.report.points,102);
  assert.equal(result.report.submissions,4);
  assert.equal(result.report.winners,2);
  assert.equal(result.report.promptVersion,'v2');
  assert.equal(result.report.denominator,10_000);
  const [budget]=result.report.budgets;
  assert.equal(BigInt(budget.paid)+BigInt(budget.toBurn),BigInt(budget.accrued));
  assert.doesNotMatch(JSON.stringify(result),/wallet|assetId|authorId|evidence|organicBps|post-|capture-error|jobId|https:|fixture-/);
});

test('only a complete independently pinned transcript binds the current jobs including image bytes',()=>{
  const {jobs,blobs,rows,inspect}=demo(true);
  const pin=bundleDigest(rows);
  const report=inspect(rows);
  assert.deepEqual(report.scores.map(s=>s.raw),[50,51]);
  assert.equal(report.inputTokens,200);
  assert.equal(report.outputTokens,160);
  assert.ok(Object.isFrozen(report.results[0].assessment));
  assert.throws(()=>inspectBatch(jobs,rows,'0'.repeat(64),blobs),/pin/);
  assert.throws(()=>inspectBatch(jobs,rows,pin),/image/);
  assert.throws(()=>inspect(rows.slice(1)),/every/);
  assert.throws(()=>inspect([rows[1],rows[0]]),/request/);
  assert.throws(()=>inspect([rows[0],rows[0]]),/request/);
  const modified=structuredClone(rows);
  modified[0].recording=modified[0].recording.replace('input_tokens":100','input_tokens":101').replace('total_tokens":180','total_tokens":181');
  assert.throws(()=>inspectBatch(jobs,modified,pin,blobs),/pin/);
  const other=demo();
  assert.throws(()=>compareBatches(report,other.inspect(other.rows),20),/identical/);
  assert.throws(()=>inspectBatch(jobs.map(job=>({...job,prompt:'altered'})),rows,pin,blobs),/request/);
});

test('a renewed transport digest alone cannot admit malformed or unrelated answers',()=>{
  const {rows,inspect}=demo();
  for(const alter of [
    r=>r.model=BENCHMARK, r=>r.id=JSON.parse(rows[1].recording).id, r=>r.status='incomplete',
    r=>r.error='provider failed', r=>r.incomplete_details={}, r=>r.usage.total_tokens++,
    r=>r.output[0].content[0].type='refusal', r=>r.output[0].content.push({type:'text'}),
    r=>r.output.push({type:'function_call'}), r=>r.output[0].role='user',r=>r.output[0].status='in_progress',
    r=>r.output[0].content[0].text='{"valid":false,"valid":true}',
    r=>r.output[0].content[0].text+='#', r=>r.output[0].content[0].text=' '.repeat(32_769),
    r=>r.output[0].content[0].text=r.output[0].content[0].text.replace('SYNTHETIC','invented'),
    r=>r.output[0].content[0].text=r.output[0].content[0].text.replace('"relevance":25','"relevance":26'),
  ]) {
    const value=JSON.parse(rows[0].recording);
    alter(value);
    assert.throws(()=>inspect([{...rows[0],recording:canonicalJson(value)},rows[1]]));
  }
});

test('same scores with a different recording identity require a different QA approval',()=>{
  function commit(change) {
    const {l,plan,rows,inspect}=demo();
    if(change)rows[0].recording=rows[0].recording.replace('fixture-','second-');
    const {results,captureDigest}=inspect(rows);
    assert.throws(()=>l.review({...plan,results,captureDigest:'bad'}),/digest/);
    return l.review({...plan,results,captureDigest});
  }
  const a=commit(false),b=commit(true);
  assert.deepEqual(a.scores,b.scores);
  assert.notEqual(a.reviewDigest,b.reviewDigest);
});
