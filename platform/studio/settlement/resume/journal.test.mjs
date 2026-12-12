import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fixture,propose} from '../propose.mjs';
import {verify} from '../verify.mjs';
import {beginReview,advanceReview,finishReview} from './journal.mjs';

const sha=raw=>createHash('sha256').update(raw).digest('hex');
function edit(path,query) {
  const db=new DatabaseSync(path);
  try {db.exec(query);} finally {db.close();}
}

async function sample(t,count=513) {
  const folder=await mkdtemp(join(tmpdir(),'10x-review-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const path=join(folder,'test.sqlite'),manifest=join(folder,'example.tsv');
  const source=Buffer.from(fixture(count));
  const bytes=Buffer.from(await propose([source]));
  await writeFile(manifest,bytes);
  const expected={ledgerSha256:sha(source),manifestSha256:sha(bytes)};
  const begin=()=>beginReview(path,manifest,expected);
  const step=(tip,target)=>advanceReview(path,manifest,tip.headSha256,target);
  const finish=tip=>finishReview(path,manifest,tip.headSha256);
  return {path,manifest,expected,bytes,begin,step,finish};
}

test('independent tip resumes a review in another process without any wallet rows in the response',async t=>{
  const {path,manifest,expected,bytes,begin,step,finish}=await sample(t);
  const first=await begin();
  assert.equal(first.pages,5);
  assert.equal(first.executable,false);
  await assert.rejects(finish(first),/incomplete/);
  const partial=await step(first,2);
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {advanceReview} from './journal.mjs';
    const [,db,manifest,head]=process.argv;
    console.log(JSON.stringify(await advanceReview(db,manifest,head,5)));
  `,path,manifest,partial.headSha256],{cwd:import.meta.dirname,encoding:'utf8',windowsHide:true});
  assert.equal(child.status,0,child.stderr);
  assert.doesNotMatch(child.stdout,/buyer/);
  const complete=JSON.parse(child.stdout);
  assert.equal(complete.arithmeticComplete,true);
  assert.deepEqual(await finish(complete),await verify([bytes],expected.ledgerSha256));
  assert.deepEqual(await step(partial,5),complete,'recover a lost acknowledgement');
  await assert.rejects(step(first,5),/Stale/);
  await assert.rejects(finish(partial),/Stale/);
});

test('failed sales, an empty ledger, and a successful book retain the same arithmetic and hashes',async t=>{
  for(const count of [0,39,128,129,12000]) {
    const {begin,step,finish,bytes,expected}=await sample(t,count);
    const first=await begin();
    const last=first.pages?await step(first,first.pages):first;
    const report=await finish(last);
    assert.deepEqual(report,await verify([bytes],expected.ledgerSha256));
    assert.equal(report.executable,false);
    if (count<40) assert.equal(report.funded,report.refunds);
    if (!report.success) assert.equal(report.accepted,0n);
  }
});

test('two writers starting at the same independent tip cannot publish divergent results',async t=>{
  const {begin,step,finish}=await sample(t);
  const first=await begin();
  const results=await Promise.allSettled([step(first,1),step(first,2)]);
  const passed=results.filter(r=>r.status==='fulfilled');
  assert.equal(passed.length,1);
  const current=passed[0].value;
  assert.deepEqual(await step(first,current.page),current);
  await assert.rejects(step(first,3),/Stale|Concurrent/);
  await assert.rejects(step(current,current.page),/target/);
  await assert.rejects(step(current,first.pages+1),/target/);
  const last=await step(current,current.pages);
  assert.equal((await finish(last)).count,513);
});

test('aborted SQLite transaction leaves the last saved boundary intact',async t=>{
  const {path,begin,step,finish}=await sample(t);
  const partial=await step(await begin(),1);
  const child=spawnSync(process.execPath,['--input-type=module','-e',`
    import {DatabaseSync} from 'node:sqlite';
    const db=new DatabaseSync(process.argv[1]);
    db.exec("BEGIN IMMEDIATE; UPDATE review SET current='interrupted'; DELETE FROM pages");
    process.exit(17);
  `,path],{windowsHide:true});
  assert.equal(child.status,17);
  const done=await step(partial,partial.pages);
  assert.equal((await finish(done)).count,513);
});

test('wrong input pins do not create a journal and a name collision never replaces existing progress',async t=>{
  const {path,manifest,expected,begin,step}=await sample(t);
  await assert.rejects(beginReview(path,manifest,{...expected,manifestSha256:sha('wrong')}),/digest/);
  await assert.rejects(readFile(path),{code:'ENOENT'});
  const first=await begin();
  assert.deepEqual(await begin(),first,'recover a lost initial acknowledgement');
  const partial=await step(first,1);
  const before=await readFile(path);
  await assert.rejects(begin(),/already advanced/);
  assert.deepEqual(await readFile(path),before);
  assert.equal((await step(partial,2)).page,2);
});

test('an empty book still needs a valid terminal witness before any progress can be published',async t=>{
  const {path,manifest,bytes,expected}=await sample(t,0);
  const header=bytes.toString().trimEnd().split('\t');
  header[5]='1';
  const invalid=header.join('\t')+'\n';
  await writeFile(manifest,invalid);
  await assert.rejects(beginReview(path,manifest,{...expected,manifestSha256:sha(invalid)}),/cap bucket/);
  await assert.rejects(readFile(path),{code:'ENOENT'});
});

test('invalid page data rolls back the entire requested batch, including valid earlier pages',async t=>{
  const {bytes,manifest,begin,step,finish}=await sample(t);
  const first=await begin();
  const damaged=Buffer.from(bytes);
  damaged[damaged.length-2]^=1;
  await writeFile(manifest,damaged);
  await assert.rejects(step(first,first.pages),/digest/);
  await writeFile(manifest,bytes);
  const partial=await step(first,1);
  const prefix=Buffer.from(bytes);
  prefix[2]^=1;
  await writeFile(manifest,prefix);
  const complete=await step(partial,first.pages);
  await assert.rejects(finish(complete),/Final manifest/);
  await writeFile(manifest,bytes);
  assert.equal((await finish(complete)).count,513);
});

test('changed cursor, earlier tip, missing page, oversized range, or changed chain cannot advance',async t=>{
  for(const sql of [
    "UPDATE review SET current='{}'",
    'UPDATE review SET current=previous',
    'DELETE FROM pages WHERE page=1',
    'UPDATE pages SET length=900000000 WHERE page=1',
    "UPDATE pages SET nextSha256=lower(hex(zeroblob(32))) WHERE page=1",
  ]) {
    const {path,begin,step}=await sample(t);
    const partial=await step(await begin(),1);
    edit(path,sql);
    await assert.rejects(step(partial,2));
  }
});
