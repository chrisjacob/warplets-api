// Local review only. Keep the latest pins independently of every page and
// checkpoint. A public hash is not an authorization or a durable sequencer.
import {createHash} from 'node:crypto';
import {check,lines} from '../format.mjs';
import {allocationWitness,projectManifest} from '../verify.mjs';

export const PAGE_ROWS=128;
export const MAX_PAGE_BYTES=PAGE_ROWS*321;
export const MAX_CHECKPOINT_BYTES=4096;
const schema='10x.offline.review.v1';
const sha=value=>createHash('sha256').update(value).digest('hex');
const digest=value=>sha(JSON.stringify(value));
const terminal=scope=>digest([schema,'end',scope]);
const link=(scope,page,offset,length,body,next)=>digest([schema,'page',scope,page,offset,length,body,next]);

function pin(value) {
  check(typeof value==='string' && /^[0-9a-fA-F]{64}$/.test(value),'Expected independent SHA-256 pin');
  return value.toLowerCase();
}

// Check the exact serialized bytes against the trusted tip before decoding.
// Tagged integers avoid ambiguous numeric strings (including wallet labels).
function save(state) {
  const raw=JSON.stringify(state,(_,v)=>typeof v==='bigint'?{uint:String(v)}:v);
  check(Buffer.byteLength(raw)<=MAX_CHECKPOINT_BYTES,'Checkpoint too large');
  return raw;
}

function decode(raw,head) {
  check(typeof raw==='string' && raw.length<=MAX_CHECKPOINT_BYTES &&
    Buffer.byteLength(raw)<=MAX_CHECKPOINT_BYTES && sha(raw)===head,'Stale or changed checkpoint');
  return JSON.parse(raw,(_,v)=>v && typeof v==='object' && Object.hasOwn(v,'uint')?BigInt(v.uint):v);
}

function open(raw,pins) {
  const state=decode(raw,pins.headSha256);
  const {binding,planSha256}=state;
  check(binding.schema===schema && binding.pageRows===PAGE_ROWS && planSha256===pins.planSha256 &&
    binding.ledgerSha256===pins.ledgerSha256 && binding.manifestSha256===pins.manifestSha256,
    'Checkpoint belongs to another review');
  return state;
}

// A separately retained tip binds both input hashes and the complete page
// plan. Verify that tip before using any private checkpoint fields.
export function restore(raw,expectedHead) {
  const headSha256=pin(expectedHead);
  const {binding,planSha256,page}=decode(raw,headSha256);
  const {ledgerSha256,manifestSha256,rows,bytes}=binding;
  const review=new PagedReview({ledgerSha256,manifestSha256,planSha256,headSha256});
  check(binding.schema===schema && binding.pageRows===PAGE_ROWS,'Unknown checkpoint schema');
  return {review,page,bytes,pages:Math.ceil(rows/PAGE_ROWS)};
}

// One streaming byte projection, with no per-wallet allocation arithmetic.
// Store only offsets, lengths and hashes. Backward links let the reviewer
// authenticate the next page without receiving or rehashing the entire index.
export async function indexManifest(buffers,{ledgerSha256,manifestSha256}) {
  const expected=pin(manifestSha256);
  const pages=[];
  let header,initial,rows=0,offset=0,length=0,hash;
  function flush() {
    pages.push({page:pages.length,offset,length,body:hash.digest('hex')});
    offset+=length;
    length=0;
  }
  const hashes=await projectManifest(buffers,pin(ledgerSha256),(fields,first,line)=>{
    if (first) {
      header=fields;
      initial=allocationWitness(header).checkpoint();
      offset=line.length;
      return;
    }
    if (!length) hash=createHash('sha256');
    hash.update(line,'latin1');
    length+=line.length;
    if (++rows%PAGE_ROWS===0) flush();
  });
  if (length) flush();
  check(hashes.manifestSha256===expected,'Manifest digest mismatch');
  const binding={schema,pageRows:PAGE_ROWS,header,rows,bytes:offset,...hashes};
  const scope=digest(binding);
  let next=terminal(scope);
  for (let i=pages.length-1;i>=0;i--) {
    const {page,offset,length,body}=pages[i];
    pages[i]={page,offset,length,nextSha256:next};
    next=link(scope,page,offset,length,body,next);
  }
  const checkpoint=save({binding,planSha256:next,page:0,offset:pages[0]?.offset??offset,
    nextSha256:next,previousHead:null,witness:initial});
  const pins=Object.freeze({ledgerSha256:hashes.ledgerSha256,manifestSha256:expected,
    planSha256:next,headSha256:sha(checkpoint)});
  return {pages,checkpoint,pins};
}

export class PagedReview {
  #pins;
  constructor({ledgerSha256,manifestSha256,planSha256,headSha256}) {
    this.#pins=Object.freeze({ledgerSha256:pin(ledgerSha256),manifestSha256:pin(manifestSha256),
      planSha256:pin(planSha256),headSha256:pin(headSha256)});
  }
  get pins() {return this.#pins;}

  async advance(checkpoint,{page,offset,length,nextSha256,bytes}) {
    const pins=this.#pins;
    const state=open(checkpoint,pins);
    const {binding,witness}=state;
    check(witness.count<binding.rows,'No pages remaining');
    check(page===state.page && offset===state.offset,'Unexpected page sequence or offset');
    check(Buffer.isBuffer(bytes) && bytes.length===length && length>0 && length<=MAX_PAGE_BYTES,
      'Invalid page size');
    const copy=Buffer.from(bytes);
    const scope=digest(binding);
    check(pin(nextSha256)===nextSha256 &&
      link(scope,page,offset,length,sha(copy),nextSha256)===state.nextSha256,'Page digest mismatch');
    const accumulator=allocationWitness(binding.header,witness);
    for await (const fields of lines([copy])) accumulator.add(fields);
    const updated=accumulator.checkpoint();
    check(updated.count===Math.min(binding.rows,witness.count+PAGE_ROWS),'Incomplete page');
    const saved=save({...state,page:page+1,offset:offset+length,nextSha256,
      previousHead:pins.headSha256,witness:updated});
    // Another async call may have advanced the trusted tip while we read.
    check(this.#pins===pins,'Concurrent progress fork');
    this.#pins=Object.freeze({...pins,headSha256:sha(saved)});
    return saved;
  }

  finish(checkpoint) {
    const {binding,witness,page,offset,nextSha256}=open(checkpoint,this.#pins);
    const {header,rows,bytes,ledgerSha256,manifestSha256,allocationSha256}=binding;
    check(page===Math.ceil(rows/PAGE_ROWS) && witness.count===rows &&
      offset===bytes && nextSha256===terminal(digest(binding)),'Review incomplete');
    const result=allocationWitness(header,witness).finish();
    return {...result,ledgerSha256,manifestSha256,allocationSha256,executable:false};
  }
}
