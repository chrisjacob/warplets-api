import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {encode,SOURCE,PRECISE_SOURCE} from '../format.mjs';
import {fixture,propose} from '../propose.mjs';
import {verify} from '../verify.mjs';
import {indexManifest,PagedReview,PAGE_ROWS,MAX_PAGE_BYTES,MAX_CHECKPOINT_BYTES} from './pages.mjs';

const SOL=1_000_000_000n;
const sha=value=>createHash('sha256').update(value).digest('hex');
const encodeReport=value=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v);
const same=(count,amount)=>Array(count).fill(amount);

function ledger(bids,rate=100_000_000n,version=SOURCE) {
  return encode([version,'sale','cut',1_700_000_000,rate])+
    bids.map((bid,i)=>encode([String(i).padStart(64,'0'),bid,1])).join('');
}
function* chunks(body,size) {
  for(let i=0;i<body.length;i+=size) yield body.subarray(i,i+size);
}
async function plan(source,edit=x=>x) {
  const body=Buffer.from(edit(await propose([Buffer.from(source)])));
  const pins={ledgerSha256:sha(source),manifestSha256:sha(body)};
  const index=await indexManifest(chunks(body,377),pins);
  const packet=i=>{
    const p=index.pages[i];
    return {...p,bytes:body.subarray(p.offset,p.offset+p.length)};
  };
  return {...index,body,packet};
}

async function roundTrip(source) {
  const {pins,body,pages,packet,checkpoint}=await plan(source);
  const onePass=await verify(chunks(body,32768),pins.ledgerSha256);
  let cursor=checkpoint;
  let review=new PagedReview(pins);
  for(let i=0;i<pages.length;i++) {
    assert.throws(()=>review.finish(cursor),/incomplete/);
    assert.ok(pages[i].length<=MAX_PAGE_BYTES);
    cursor=await review.advance(cursor,packet(i));
    assert.ok(Buffer.byteLength(cursor)<=MAX_CHECKPOINT_BYTES);
    review=new PagedReview(structuredClone(review.pins));
  }
  assert.deepEqual(review.finish(cursor),onePass);
  assert.deepEqual(review.finish(cursor),onePass);
  assert.equal(onePass.allocationSha256,sha(body.subarray(body.indexOf(10)+1)));
  return onePass;
}

test('restarted verification matches the one-pass report and all three original SHA-256 digests',async()=>{
  for(const n of [0,39,40,PAGE_ROWS,PAGE_ROWS+1,PAGE_ROWS*2,12_000]) {
    const report=await roundTrip(fixture(n));
    assert.equal(report.count,n);
    if(n===12_000) assert.equal(report.manifestSha256,'f7f44ba0bdf0f2f1d8ef8888f20d161bb74578286cbafd353c660a0f10151efd');
  }
  const heavy=await roundTrip(ledger(same(260,3_333_333_333_333_333_333n),3n));
  assert.ok(heavy.funded>2n**64n);
  const strict=await roundTrip(ledger([...same(100,0n),...same(40,9999n),39n],10n**15n+1n));
  assert.equal(strict.accepted,39_999n);
});

test('v2 exact opening precision and one lamport below the minimum survive restart',async()=>{
  const rate=10_000_000_050n;
  const minimum=(4000n*10n**17n+rate-1n)/rate;
  const n=BigInt(PAGE_ROWS+1),bid=minimum/n;
  for(const delta of [0n,1n]) {
    const source=ledger([...same(PAGE_ROWS,bid),bid+minimum%n-delta],rate,PRECISE_SOURCE);
    const result=await roundTrip(source);
    assert.equal(result.mantissa,rate);
    assert.equal(result.feasible,minimum-delta);
    assert.equal(result.accepted,delta?0n:minimum);
    assert.equal(result.refunds,delta?minimum-1n:0n);
  }
});

test('source and manifest pins are required independently and indexing is deterministic across chunking',async()=>{
  const source=fixture(301);
  const {pins,body,pages,checkpoint}=await plan(source);
  const again=await indexManifest(chunks(body,1),{...pins,ledgerSha256:pins.ledgerSha256.toUpperCase()});
  assert.deepEqual(again,{pages,checkpoint,pins});
  for(const key of ['ledgerSha256','manifestSha256']) {
    await assert.rejects(indexManifest([body],{...pins,[key]:undefined}),/independent/);
    await assert.rejects(indexManifest([body],{...pins,[key]:sha('other')}),/digest mismatch/);
  }
  await assert.rejects(indexManifest([body.subarray(0,-1)],pins),/final LF/);
  const changed=Buffer.from(body.toString().replace('demo','Demo'));
  await assert.rejects(indexManifest([changed],{...pins,manifestSha256:sha(changed)}),/Ledger digest/);
});

test('a fresh Node process receives only the next packet, pinned tip and checkpoint',async()=>{
  const {pins,body,packet,checkpoint}=await plan(fixture(PAGE_ROWS+5));
  const expected=await verify([body],pins.ledgerSha256);
  const review=new PagedReview(pins);
  const cursor=await review.advance(checkpoint,packet(0));
  const tail=packet(1);
  const input=JSON.stringify({pins:review.pins,cursor,tail:{...tail,bytes:tail.bytes.toString('base64')}});
  body.fill(0); // Neither the preceding page nor the original manifest is available to the worker.
  const code=[
    "import {readFileSync} from 'node:fs';",
    "import {PagedReview} from "+JSON.stringify(new URL('./pages.mjs',import.meta.url).href)+";",
    "const {pins,cursor,tail}=JSON.parse(readFileSync(0,'utf8'));",
    "const review=new PagedReview(pins);",
    "const done=await review.advance(cursor,{...tail,bytes:Buffer.from(tail.bytes,'base64')});",
    "console.log(JSON.stringify(review.finish(done),(_,v)=>typeof v==='bigint'?String(v):v));",
  ].join('\n');
  const child=spawnSync(process.execPath,['--input-type=module','-e',code],{input,encoding:'utf8',timeout:15_000});
  assert.equal(child.status,0,child.stderr);
  assert.equal(child.stdout.trim(),encodeReport(expected));
});

test('reordered, omitted, mixed, changed, repeated and overlong pages cannot advance the tip',async()=>{
  const a=await plan(fixture(300));
  const b=await plan(fixture(300).replace('cut1','cut2'));
  const review=new PagedReview(a.pins);
  const first=a.packet(0),changed=Buffer.from(first.bytes);
  changed[0]^=1;
  for(const bad of [a.packet(1),a.packet(2),b.packet(0),{...first,bytes:changed},
    {...first,offset:first.offset+1},{...first,nextSha256:sha('fork')},
    {...first,bytes:first.bytes.subarray(1)},{...first,bytes:Buffer.alloc(MAX_PAGE_BYTES+1),length:MAX_PAGE_BYTES+1}]) {
    await assert.rejects(review.advance(a.checkpoint,bad),/page/i);
    assert.deepEqual(review.pins,a.pins);
  }
  const cursor=await review.advance(a.checkpoint,first);
  await assert.rejects(review.advance(cursor,first),/sequence/);
  await assert.rejects(review.advance(cursor,a.packet(2)),/sequence/);
  assert.throws(()=>review.finish(cursor),/incomplete/);
  const next=await review.advance(cursor,a.packet(1));
  const done=await review.advance(next,a.packet(2));
  await assert.rejects(review.advance(done,a.packet(2)),/No pages/);
  assert.equal(review.finish(done).count,300);
});

test('concurrent fork, stale progress, changed witness and cross-review substitution are rejected',async()=>{
  const {pins,checkpoint,packet}=await plan(fixture(310));
  const review=new PagedReview(pins);
  const attempts=await Promise.allSettled([review.advance(checkpoint,packet(0)),review.advance(checkpoint,packet(0))]);
  const cursor=attempts.find(x=>x.status==='fulfilled').value;
  assert.match(attempts.find(x=>x.status==='rejected').reason.message,/Concurrent/);
  const restored=new PagedReview(review.pins);
  const changed=JSON.parse(cursor);
  changed.witness.funded.uint='0';
  for(const stale of [checkpoint,JSON.stringify(changed),cursor+' ',cursor.slice(0,-1),' '.repeat(4097)]) {
    await assert.rejects(restored.advance(stale,packet(1)),/checkpoint/);
  }
  for(const key of ['planSha256','manifestSha256','ledgerSha256']) {
    const mixed=new PagedReview({...review.pins,[key]:sha('another')});
    await assert.rejects(mixed.advance(cursor,packet(1)),/another review/);
  }
  const expected=await review.advance(cursor,packet(1));
  assert.equal(await restored.advance(cursor,packet(1)),expected);
  assert.deepEqual(restored.pins,review.pins);
});

test('cross-page ASCII wallet order is checked even when supplied hashes match the malformed book',async()=>{
  const {body}=await plan(fixture(140));
  const [header,...rows]=body.toString().trimEnd().split('\n');
  rows[PAGE_ROWS]=rows[PAGE_ROWS-1];
  const malformed=Buffer.from([header,...rows,''].join('\n'));
  const source=fixture(140).split('\n');
  source[PAGE_ROWS+1]=source[PAGE_ROWS];
  const {pages,pins,checkpoint}=await indexManifest([malformed],{ledgerSha256:sha(source.join('\n')),manifestSha256:sha(malformed)});
  const review=new PagedReview(pins);
  const packet=p=>({...p,bytes:malformed.subarray(p.offset,p.offset+p.length)});
  const cursor=await review.advance(checkpoint,packet(pages[0]));
  await assert.rejects(review.advance(cursor,packet(pages[1])),/unique and in ASCII order/);
});

test('balanced quote and token tie swaps spanning pages fail even with a fresh manifest pin',async()=>{
  const count=129n;
  for(const [amount,total,field,reason] of [
    [10n*SOL,400n*SOL,3,/Quote remainder order/],
    [SOL,400_000_000n*SOL,5,/Token remainder order/],
  ]) {
    // Position the last extra-unit winner at the end of the first page.
    const padding=PAGE_ROWS-Number(total%count);
    const source=ledger([...same(padding,0n),...same(Number(count),amount)]);
    const {pins,checkpoint,packet}=await plan(source,original=>{
      const [head,...rows]=original.trimEnd().split('\n').map(row=>row.split('\t'));
      const a=rows[PAGE_ROWS-1],b=rows[PAGE_ROWS];
      assert.equal(BigInt(a[field]),BigInt(b[field])+1n);
      for(let i=field;i<6;i++) [a[i],b[i]]=[b[i],a[i]];
      return [head,...rows].map(encode).join('');
    });
    const first=new PagedReview(pins);
    const cursor=await first.advance(checkpoint,packet(0));
    const second=new PagedReview(first.pins);
    await assert.rejects(second.advance(cursor,packet(1)),reason);
    assert.deepEqual(second.pins,first.pins);
  }
});

test('a complete chain of locally valid quotas still needs global conservation',async()=>{
  const source=ledger([...same(64,0n),...same(129,SOL)]);
  const {pins,pages,checkpoint,packet}=await plan(source,original=>{
    const [head,...rows]=original.trimEnd().split('\n').map(row=>row.split('\t'));
    const last=rows[64+Number(400_000_000n*SOL%129n)-1];
    last[5]=String(BigInt(last[5])-1n);
    return [head,...rows].map(encode).join('');
  });
  let cursor=checkpoint;
  const review=new PagedReview(pins);
  for(const {page} of pages) cursor=await review.advance(cursor,packet(page));
  assert.throws(()=>new PagedReview(review.pins).finish(cursor),/Token conservation failure/);
});
