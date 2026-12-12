// Replay normalized, private, offline model evidence. No model client,
// outbound connection, tools, claim authority or direct settlement path.
import {freeze} from '../../ai-review/review-core.mjs';
import {canonicalJson} from '../../security/canonical.mjs';
import {digest,fields,id,integer,requireInput as check} from '../access/validation.mjs';
import {responsesRequest,evaluateCohort} from './review.mjs';

const scope='studio.earn.responses.v1';

// A local recording has one canonical spelling. Ambiguous keys, fractional
// numbers and trailing input cannot disappear during a parse / stringify cycle.
function parse(text,maxBytes) {
  check(typeof text==='string' && Buffer.byteLength(text)<=maxBytes && text.isWellFormed(),
    'Invalid recording size or encoding');
  let data;
  try { data=JSON.parse(text); } catch { throw new Error('Malformed recording'); }
  check(canonicalJson(data)===text,'Expected a canonical recording');
  return data;
}

export function requestPin(job,blobs=new Map()) {
  return digest([scope,job.jobId,responsesRequest(job,blobs)]);
}

// A recorder and reviewer must keep this pin independently of the bundle.
// A matching hash does not establish who ran or witnessed an assessment.
export function bundleDigest(captures) {
  return digest([scope,captures.map(({jobId,requestDigest,recording})=>
    [jobId,requestDigest,digest(recording)])]);
}

export function inspectBatch(jobs,captures,expected,blobs=new Map()) {
  check(Array.isArray(jobs) && Array.isArray(captures) && captures.length===jobs.length,
    'Expected every blinded job');
  const seen=new Set(),ids=new Set();
  let inputTokens=0,outputTokens=0;
  const results=jobs.map((job,i)=>{
    const row=captures[i];
    fields(row,['jobId','requestDigest','recording']);
    check(row.jobId===job.jobId && !seen.has(row.jobId) && row.requestDigest===requestPin(job,blobs),
      'Missing, reordered or mismatched request');
    seen.add(row.jobId);
    const response=parse(row.recording,524_288);
    fields(response,['id','model','status','error','incomplete_details','output','usage']);
    check(!ids.has(id(response.id)) && response.model===job.model && response.status==='completed' &&
      response.error===null && response.incomplete_details===null,'Response identity or completion mismatch');
    ids.add(response.id);
    const {usage,output}=response;
    fields(usage,['input_tokens','output_tokens','total_tokens']);
    inputTokens=integer(inputTokens+integer(usage.input_tokens,1));
    outputTokens=integer(outputTokens+integer(usage.output_tokens,1,600));
    check(usage.total_tokens===usage.input_tokens+usage.output_tokens,'Usage mismatch');
    check(Array.isArray(output) && output.length===1,'Ambiguous output');
    const [message]=output;
    fields(message,['type','role','status','content']);
    check(message.type==='message' && message.role==='assistant' && message.status==='completed' &&
      Array.isArray(message.content) && message.content.length===1,'Expected one complete assistant answer');
    const [item]=message.content;
    fields(item,['type','text']);
    check(item.type==='output_text','Refusal or unsupported output');
    return {jobId:job.jobId,model:job.model,status:response.status,assessment:parse(item.text,32_768)};
  });
  const captureDigest=bundleDigest(captures);
  check(captureDigest===expected,'Recording pin mismatch');
  // Reuse the approved host-side rubric and evidence checks. This map is for
  // blinded comparison only. The ledger reconstructs the real mapping itself.
  const index=new Map(jobs.map(j=>[j.jobId,j]));
  const scores=evaluateCohort(jobs.map(j=>({id:j.jobId})),{index,jobs},results);
  const inputsDigest=digest([scope,jobs.map(j=>[j.prompt,j.untrusted])]);
  return freeze({captureDigest,inputsDigest,results,scores,inputTokens,outputTokens,simulation:true,executable:false});
}

// This diagnostic never feeds the ledger. Candidate selection is a distinct
// review decision. Compare identical input ordering and scoring instructions.
export function compareBatches(first,second,threshold) {
  integer(threshold,0,100);
  check(first.inputsDigest===second.inputsDigest && first.scores.length===second.scores.length &&
    first.scores.length>0,'Require identical blinded inputs');
  let differingValidity=0,thresholdChanges=0,totalDifference=0,maxDifference=0;
  const qualifies=row=>row.valid && row.raw>=threshold;
  for(const [i,a] of first.scores.entries()) {
    const b=second.scores[i];
    if(a.valid!==b.valid)differingValidity++;
    if(qualifies(a)!==qualifies(b))thresholdChanges++;
    const delta=Math.abs(a.raw-b.raw);
    totalDifference+=delta;
    maxDifference=Math.max(maxDifference,delta);
  }
  return Object.freeze({assessments:first.scores.length,differingValidity,thresholdChanges,
    totalDifference,maxDifference,simulation:true,executable:false});
}
