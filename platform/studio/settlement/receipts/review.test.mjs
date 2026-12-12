import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {fixture,propose} from '../propose.mjs';
import {encode,PRECISE_SOURCE} from '../format.mjs';
import {reviewReceipt,reviewBatch,maxBatch} from './review.mjs';
import {checkReceipt,maxBytes,schema} from './check.mjs';
import {run} from './cli.mjs';

const sha=s=>createHash('sha256').update(s).digest('hex');
function* chunks(s,n=107) {
  const b=Buffer.from(s);
  for(let i=0;i<b.length;i+=n)yield b.subarray(i,i+n);
}
const seed=Buffer.alloc(32,13);
async function prepare(source) {
  const file=await propose(chunks(source));
  const pins={ledgerSha256:sha(source),manifestSha256:sha(file),seed};
  const summary=await reviewReceipt(chunks(file),pins);
  const request=wallet=>({...pins,root:summary.root,wallet});
  const issue=wallet=>reviewReceipt(chunks(file,51),request(wallet));
  const verify=(wallet,raw)=>checkReceipt(raw,{...summary,wallet});
  return {file,pins,summary,request,issue,verify};
}

// A separate materialized tree provides a reference for odd promotions,
// sibling order and the root, independent of the streaming frontier.
function reference({file,pins,summary}) {
  const {sale,cut,count,success}=summary;
  const digest=(...values)=>sha(JSON.stringify([schema,...values]));
  const salt=(kind,index)=>createHmac('sha256',seed)
    .update(JSON.stringify([schema,kind,pins.ledgerSha256,pins.manifestSha256,index])).digest('hex');
  let items=file.trim().split('\n').slice(1).map((line,i)=>{
    const [address,amount,access,accepted,refund,tokens]=line.split('\t');
    return digest('row',i,salt('nonce',i),address,amount,access==='1',accepted,refund,tokens);
  });
  while(items.length>1) {
    const next=[];
    for(let i=0;i<items.length;i+=2)
      next.push(i+1===items.length?items[i]:digest('pair',items[i],items[i+1]));
    items=next;
  }
  return digest('root',sale,cut,success,count,salt('source',count),items[0]??digest('empty'));
}

test('streaming roots match the full tree for odd tails, singletons, powers of two and missing rows',async()=>{
  for(const n of [0,1,2,3,4,5,7,8,9,15,16,17,31,39,40,41,63,64,65,128,129,513]) {
    const caseFile=await prepare(fixture(n));
    const {file,summary,issue,verify}=caseFile;
    assert.equal(summary.root,reference(caseFile));
    assert.equal(summary.count,n);
    assert.equal(summary.executable,false);
    const lines=file.trim().split('\n').slice(1);
    for(const i of new Set(n?[0,Math.floor(n/2),n-1]:[])) {
      const [wallet,committed,eligible,accepted,refund,tokens]=lines[i].split('\t');
      const raw=await issue(wallet),checked=verify(wallet,raw);
      assert.ok(raw.length<=maxBytes);
      assert.deepEqual([checked.committed,checked.eligible,checked.accepted,checked.refund,checked.tokens],
        [committed,eligible==='1',accepted,refund,tokens]);
      assert.deepEqual(raw.match(/buyer\d+/g),[wallet]);
      assert.ok(!raw.includes(seed.toString('hex')));
      assert.ok(!checked.executable&&!checked.custodyVerified&&!checked.chainVerified);
    }
    await assert.rejects(issue('absent'),/No allocation row/);
  }
});

const precise=last=>encode([PRECISE_SOURCE,'trial','final',1700000000,10000000000])+
  Array.from({length:42},(_,i)=>encode(['W'+String(i).padStart(2,'0'),
    i<39?'100000000000':i===39?last:i===40?'0':'123456789',i===41?0:1])).join('');

test('eight-decimal prices, exact dollar floor, lost access and already withdrawn funds',async()=>{
  const ok=await prepare(precise('1000000000'));
  const failed=await prepare(precise('999999999'));
  for(const [caseFile,passed] of [[ok,true],[failed,false]]) {
    const {verify,issue}=caseFile;
    const result=verify('W39',await issue('W39'));
    assert.equal(result.success,passed);
    assert.equal(result.tokens,passed?'10000000000000000':'0');
    assert.equal(result.refund,passed?'0':'999999999');
    assert.equal(verify('W40',await issue('W40')).refund,'0');
    assert.equal(verify('W41',await issue('W41')).refund,'123456789');
    assert.equal(verify('W41',await issue('W41')).tokens,'0');
  }
  const prior=await ok.issue('W39');
  assert.throws(()=>failed.verify('W39',prior),/independent root/);
});

test('independent root, expected subject, every field and exact path order are mandatory',async()=>{
  const {summary,verify,issue,request,file,pins}=await prepare(precise('1000000000'));
  const raw=await issue('W00'),original=JSON.parse(raw);
  assert.equal(original.index,0);
  const change=fn=>{const r=structuredClone(original);fn(r);return JSON.stringify(r)+'\n';};
  for(const [key,value] of Object.entries({schema:'extra',source:sha('changed'),nonce:sha('other'),
    sale:'test',cut:'changed',wallet:'W01',count:41,index:1,eligible:false,success:false,
    committed:'010',accepted:'01',refund:'1',tokens:'1',note:'foreign'}))
    assert.throws(()=>verify('W00',change(r=>r[key]=value)),key);
  for(const alter of [
    r=>r.siblings.reverse(),r=>r.siblings.pop(),r=>r.siblings.push(sha('extra')),
    r=>r.siblings[0]=sha('other'),r=>r.siblings[0]=null,r=>r.siblings=[],
    r=>{r.refund=String(BigInt(r.refund)+1n);r.accepted=String(BigInt(r.accepted)-1n);},
  ])assert.throws(()=>verify('W00',change(alter)));
  for(const malformed of [raw.trimEnd(),raw+'\n',raw.replace('{','{"schema":"duplicate",'),
    ' '.repeat(maxBytes+1),'null','{}','[]',raw+raw])
    assert.throws(()=>verify('W00',malformed));
  assert.throws(()=>verify('W01',raw));
  for(const overrides of [{root:sha('fake')},{root:undefined},{sale:'unrelated'},{cut:'old'}])
    assert.throws(()=>checkReceipt(raw,{...summary,wallet:'W00',...overrides}));
  const other=Buffer.alloc(32,14);
  const fresh=await reviewReceipt(chunks(file),{...pins,seed:other});
  assert.notEqual(fresh.root,summary.root);
  await assert.rejects(reviewReceipt(chunks(file),{...request('W00'),seed:other}),/root changed/);
  const changed=JSON.parse(await reviewReceipt(chunks(file),{...request('W00'),seed:other,root:fresh.root}));
  assert.notEqual(changed.nonce,original.nonce);
  assert.notEqual(changed.source,original.source);
  assert.notDeepEqual(changed.siblings,original.siblings);
});

test('a requested first row cannot bypass arithmetic or integrity checks on later rows',async()=>{
  const {file,pins,request}=await prepare(precise('1000000000'));
  const tampered=file.trimEnd().split('\n');
  const last=tampered.at(-1).split('\t');
  last[4]='0';
  tampered[tampered.length-1]=last.join('\t');
  const invalid=tampered.join('\n')+'\n';
  await assert.rejects(reviewReceipt(chunks(invalid),{...request('W00'),manifestSha256:sha(invalid)}),/balance/);
  await assert.rejects(reviewReceipt(chunks(file),{...pins,manifestSha256:sha('unrelated')}),/manifest/);
  await assert.rejects(reviewReceipt(chunks(file),{...pins,ledgerSha256:sha('other')}),/Ledger digest/);
  await assert.rejects(reviewReceipt(chunks(file),{...pins,seed:Buffer.alloc(31)}),/randomness/);
  await assert.rejects(reviewReceipt(chunks(file),{...pins,wallet:'W00'}),/independent/);
  const changed=file.replace('trial','other');
  await assert.rejects(reviewReceipt(chunks(changed),{...request('W00'),ledgerSha256:sha(precise('1000000000').replace('trial','other')),
    manifestSha256:sha(changed)}),/root changed/);
});

test('private CLI resumption, no overwrite, no wallet in output and independent check with no other files',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'10x-receipt-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const dir=pathToFileURL(folder+sep);
  const {file,pins}=await prepare(precise('1000000000'));
  const path=join(folder,'sale.tsv');
  await writeFile(path,file);
  const args=['case',path,pins.ledgerSha256,pins.manifestSha256];
  const execute=(params,wallet)=>run(params,wallet?[Buffer.from(wallet+'\r\n')]:[],dir);
  const summary=await execute(['begin',...args]);
  assert.deepEqual(await execute(['recompute',...args]),summary);
  await assert.rejects(execute(['begin',...args]),/EEXIST/);
  await assert.rejects(execute(['begin','../outside',...args.slice(1)]),/labels/);
  const issue=['issue',...args,summary.root,'sample'];
  await assert.rejects(execute(issue,'W00\nW01'));
  await assert.rejects(execute(issue,'absent'));
  assert.deepEqual((await readdir(folder)).sort(),['blind-case.bin','sale.tsv']);
  const {receiptBytes}=await execute(issue,'W39');
  const receipt=join(folder,'receipt-sample.json');
  const raw=await readFile(receipt,'utf8');
  assert.equal(Buffer.byteLength(raw),receiptBytes);
  await assert.rejects(execute(issue,'W00'),/EEXIST/);
  assert.equal(await readFile(receipt,'utf8'),raw);
  await rm(path);
  await rm(join(folder,'blind-case.bin'));
  const check=['check',receipt,summary.root,summary.sale,summary.cut];
  const result=await execute(check,'W39');
  assert.equal(result.executable,false);
  assert.equal(result.accepted,'1000000000');
  assert.ok(!JSON.stringify(result).includes('W39'));
  await assert.rejects(execute(check,'W40'));
  await writeFile(receipt,' '.repeat(maxBytes+1));
  await assert.rejects(execute(check,'W39'),/private input/);
});

test('one streamed batch returns the same individual receipts in private request order',async()=>{
  const {file,issue,pins,summary,verify}=await prepare(fixture(257));
  const wallets=Array.from({length:maxBatch},(_,i)=>'buyer'+String(256-2*i).padStart(6,'0'));
  const input={...pins,root:summary.root};
  let reads=0;
  function* stream(){
    assert.equal(++reads,1);
    yield* chunks(file,17);
  }
  const rows=await reviewBatch(stream(),input,wallets);
  assert.equal(rows.length,maxBatch);
  for(const [i,raw] of rows.entries()){
    assert.equal(verify(wallets[i],raw).wallet,wallets[i]);
    assert.deepEqual(raw.match(/buyer\d+/g),[wallets[i]]);
    if(i%16===0||i===rows.length-1)assert.equal(raw,await issue(wallets[i]));
  }
  assert.equal(reads,1);
  for(const invalid of [[],[...wallets,'oneMore'],[wallets[1],wallets[1]],
    ['unknown',wallets[0]],['',wallets[1]],['../path']])
    await assert.rejects(reviewBatch(chunks(file),input,invalid));
});

test('batch CLI releases separate files only after checking every request, and never overwrites',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'10x-batch-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const dir=pathToFileURL(folder+sep);
  const {file,pins}=await prepare(precise('1000000000'));
  const path=join(folder,'sale.tsv');
  await writeFile(path,file);
  const args=['case',path,pins.ledgerSha256,pins.manifestSha256];
  const {root}=await run(['begin',...args],[],dir);
  const batch=(input,tag='first')=>run(['batch',...args,root,tag],chunks(input,2),dir);
  for(const bad of ['W01\nW00\nmissing','W39\r\nW39','W01\n\nW03','x'.repeat(66*129)]){
    await assert.rejects(batch(bad));
    assert.deepEqual((await readdir(folder)).sort(),['blind-case.bin','sale.tsv']);
  }
  const requested=['W41','W00','W40','W39'];
  const done=await batch(requested.join('\r\n')+'\r\n');
  assert.equal(done.count,4);
  const dest=join(folder,'batch-first');
  assert.deepEqual(JSON.parse(await readFile(join(dest,'complete.json'),'utf8')),done);
  await assert.rejects(batch('W03\nW04'),/EEXIST/);
  await assert.rejects(batch('W03','../../outside'),/labels/);
  let length=0;
  for (const [i,wallet] of requested.entries()) {
    const receipt=await readFile(join(dest,'receipt-00'+(i+1)+'.json'),'utf8');
    checkReceipt(receipt,{root,sale:'trial',cut:'final',wallet});
    length+=Buffer.byteLength(receipt);
  }
  assert.equal(done.receiptBytes,length);
});
