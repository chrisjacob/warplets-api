// One Earn decision, one hash-chain entry. Only the two full-cohort
// observations can exceed the normal 1 MiB single-event envelope.
// All pages commit in the same local transaction as their verified receipt.
import {createHash} from 'node:crypto';
import {canonicalJson} from '../../security/canonical.mjs';
import {integer,requireInput as check} from '../access/validation.mjs';

const inline=1_048_576;
const pageSize=262_144;
const maxBytes=128*inline;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const aggregate=e=>e.kind==='earn' && ['review','settle'].includes(e.action);

export function initPages(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS studio_reward_pages (
    seq INTEGER NOT NULL REFERENCES studio_rewards(seq),
    part INTEGER NOT NULL CHECK(part BETWEEN 0 AND 511),
    payload BLOB NOT NULL CHECK(length(payload) BETWEEN 1 AND 262144),
    PRIMARY KEY(seq, part)
  ) STRICT, WITHOUT ROWID;`);
}

// Keep order and timestamp in the header for the incremental Card reader.
// On replay reconstruct and check all fields against the original bytes.
function header(event,bytes) {
  const {eventId,kind,action,slot,order,body:{at}}=event;
  return canonicalJson({eventId,kind,action,slot,order,body:{at},
    storage:{format:'studio.earn.pages.v1',bytes:bytes.length,sha256:sha(bytes)}});
}

export function prepareStorage(event,request,standalone) {
  const size=Buffer.byteLength(request);
  if(size<=(event.kind==='earn'?inline:16384))return {request,size,stored:request};
  check(aggregate(event) && size<=maxBytes,'Event too large');
  check(standalone,'Append a large cohort as a single event');
  const meta=JSON.parse(request).body;
  const arrays=event.action==='review'?['signals','results']:['proofs'];
  for (const name of arrays) {
    const rows=meta[name];
    check(Array.isArray(rows) && rows.every(row=>Buffer.byteLength(canonicalJson(row))<=16_384),
      'Missing cohort or row too large');
    delete meta[name];
  }
  check(Buffer.byteLength(canonicalJson(meta))<=16_384,'Cohort metadata too large');
  const bytes=Buffer.from(request);
  return {request,size,stored:header(event,bytes),bytes};
}

export function writePages(db,seq,bytes) {
  check(db.isTransaction,'Atomic journal transaction required');
  const insert=db.prepare('INSERT INTO studio_reward_pages VALUES(?,?,?)');
  for(let pos=0;pos<bytes.length;pos+=pageSize) {
    insert.run(seq,pos/pageSize,bytes.subarray(pos,pos+pageSize));
  }
}

export function loadRequest(db,row) {
  const info=JSON.parse(row.request);
  if (!Object.hasOwn(info,'storage')) {
    check(Buffer.byteLength(row.request)<=(info.kind==='earn'?inline:16384),'Oversized inline observation');
    return {input:info,request:row.request,parts:0};
  }
  check(aggregate(info),'Invalid aggregate');
  const size=integer(info.storage.bytes,inline+1,maxBytes);
  const parts=Math.ceil(size/pageSize);
  const raw=Buffer.alloc(size);
  const select=db.prepare('SELECT part,payload FROM studio_reward_pages WHERE seq=? ORDER BY part');
  let next=0;
  for(const {part,payload} of select.iterate(row.seq)) {
    const offset=part*pageSize;
    check(part===next++ && payload.byteLength===Math.min(size-offset,pageSize),'Invalid page order or length');
    raw.set(payload,offset);
  }
  check(next===parts && sha(raw)===info.storage.sha256,'Incomplete or changed cohort pages');
  const request=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const input=JSON.parse(request);
  check(aggregate(input) && header(input,raw)===row.request && Buffer.from(request).equals(raw),
    'Cohort header mismatch');
  return {input,request,parts};
}

export function copyPages(source,target,through) {
  check(target.isTransaction,'Copy the complete prefix atomically');
  const insert=target.prepare('INSERT INTO studio_reward_pages VALUES(?,?,?)');
  const rows=source.prepare('SELECT * FROM studio_reward_pages WHERE seq<=? ORDER BY seq,part');
  for(const {seq,part,payload} of rows.iterate(through))insert.run(seq,part,payload);
}
