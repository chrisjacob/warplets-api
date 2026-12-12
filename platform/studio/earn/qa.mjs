// Offline exercise with fabricated observations and model answers.
// No live provider activity, wallet session or human approval.
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {canonicalJson} from '../../security/canonical.mjs';
import {requireInput as check} from '../access/validation.mjs';
import {openCombinedJournal} from '../rewards/journal.mjs';
import {DAY} from '../economics.mjs';
import {evaluation,submission,reviewPlan,stake,start,close,qaAt,settleAt} from './fixtures.mjs';
import {BENCHMARK,MINI,weeklyReportRequest} from './review.mjs';
import {bundleDigest,requestPin,inspectBatch,compareBatches} from './captures.mjs';

export function syntheticRow(job,raw,blobs) {
  const assessment=evaluation(job,raw).assessment;
  const recording=canonicalJson({
    id:'fixture-'+job.jobId,model:job.model,status:'completed',error:null,incomplete_details:null,
    output:[{type:'message',role:'assistant',status:'completed',
      content:[{type:'output_text',text:canonicalJson(assessment)}]}],
    usage:{input_tokens:100,output_tokens:80,total_tokens:180},
  });
  return {jobId:job.jobId,requestDigest:requestPin(job,blobs),recording};
}
function sample(journal,plan,scores) {
  const jobs=journal.jobs(plan);
  check(jobs.length===scores.length,'Missing fixture response');
  const rows=jobs.map((job,i)=>syntheticRow(job,scores[i]));
  return inspectBatch(jobs,rows,bundleDigest(rows));
}

export function reviewExercise() {
  const db=new DatabaseSync(':memory:');
  try {
    let journal=openCombinedJournal(db),seq=0;
    function record(observation) {
      const at=observation.kind==='earn'?observation.body.at:observation.at;
      const order=++seq;
      const event={eventId:'fixture'+seq,slot:at,order,...observation};
      return journal.append([event]).receipts[0].result;
    }
    const act=(action,body)=>record({kind:'earn',action,body});
    const resume=()=>{journal=openCombinedJournal(db,{expectedHead:journal.checkpoint().head});};
    const meme='10X';
    const {policy}=act('open',{at:start,start});
    record({kind:'open',at:start,id:meme,opensAt:start,founding:true,priceLamports:10_000_000n});
    record({kind:'launch',at:start,id:meme,successful:true});
    const posts=[1,2,3,4].map(i=>submission(i,{at:start+DAY}));
    for(const post of posts) {
      const {wallet,stake:{units:amount}}=post;
      delete post.cards;
      record({kind:'credit',at:start,wallet,meme,amount,source:'received',evidence:post.id});
      record({kind:'stake',at:start,wallet,meme,amount});
    }
    const entries=posts.map(post=>act('submit',post));
    // A removal is excluded before any assessment. The third participant
    // qualifies at entry but withdraws before the final stake observation.
    record({kind:'unstake',at:start+DAY*3,wallet:posts[2].wallet,meme,amount:posts[2].stake.units});
    act('open',{at:close,start:close});
    const plan=reviewPlan(entries,{model:MINI});
    plan.signals[3].integrity='removed';
    const initial=sample(journal,plan,[80,19,54]);
    const alternate=sample(journal,{...plan,model:BENCHMARK},[78,22,54]);
    const comparison=compareBatches(initial,alternate,policy.threshold);
    const review=(p,{captureDigest,results})=>act('review',{...p,captureDigest,results});
    const first=review(plan,initial);
    const issue={id:'case1',at:qaAt,start,submissionId:posts[1].id,wallet:posts[1].wallet,
      kind:'technical',evidence:'fixture-capture-error'};
    act('reportIssue',issue);
    resume();
    const next={...plan,at:qaAt,round:2,promptVersion:'v2',reason:'corrected-capture',
      signals:plan.signals.map((row,i)=>i===1?{...row,organicBps:8200}:row)};
    const second=review(next,sample(journal,next,[79,23,54]));
    check(first.reviewDigest!==second.reviewDigest,'Missing revised QA cut');
    const resolution=act('resolveIssue',{at:qaAt,start,id:issue.id,operator:'qa',resolution:'rerun',evidence:'fixture-corrected'});
    const {reviewDigest}=second;
    act('approve',{at:qaAt,start,id:'approve',operator:'qa',reviewDigest});
    resume();
    const proofs=posts.slice(0,3).map(({wallet})=>
      stake(settleAt,wallet,meme,journal.stakeBalance(meme,wallet,settleAt).weight));
    const result=act('settle',{at:settleAt,start,reviewDigest,proofs});
    check(result.winners.length===2 && result.winners.every(w=>w.wallet!==posts[2].wallet),
      'Invalid final roster');
    resume();
    const report=journal.report(start);
    const request=weeklyReportRequest(report);
    check(request.tools.length===0 && request.store===false && request.tool_choice==='none',
      'Unexpected model capability');
    const publicFields=JSON.parse(request.input[0].content[0].text).aggregates;
    check(canonicalJson(publicFields)===canonicalJson(report),'Report drift');
    // This synthetic example exposes only the final ranked numeric scores.
    // The draft above is deliberately aggregate-only.
    const reviewed=second.scores.filter(score=>score.valid && score.raw>=policy.threshold).length;
    return {simulation:true,executable:false,providerCalled:false,comparison,reviewRounds:second.round,
      integrityExclusions:entries.length-initial.results.length,assessed:initial.results.length,
      stakeExclusions:reviewed-result.winners.length,correctedIssues:Number(resolution.resolution==='rerun'),
      report:journal.explainedReport(start)};
  } finally {
    db.close();
  }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  console.log(JSON.stringify(reviewExercise(),null,2));
