import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuildReader,versionedAsset} from './assets.mjs';

const root=new URL('file:///studio/dist/');
const asset=(id,ext='.js')=>new URL('assets/'+id+'-q1J8a-91'+ext,root);

test('simultaneous GET and HEAD share a public file, never an encoding or server instance',async()=>{
  let reads=0,stats=0;
  const tools={
    async read(file){reads++;return Buffer.from(file.pathname)},
    async inspect(file){stats++;return {size:file.pathname.length}}
  };
  const load=createBuildReader(root,tools),file=asset('social');
  assert.equal((await load(file,true)).size,file.pathname.length);
  assert.equal(reads,0);
  const results=await Promise.all(Array.from({length:30},(_,i)=>load(file,i%2===1)));
  assert(results.every(b=>b.toString()===file.pathname));
  assert.equal(reads,1);
  assert.equal(stats,1);
  const br=new URL(file.href+'.br');
  assert.equal(String(await load(br)),br.pathname);
  assert.equal(String(await load(file)),file.pathname);
  assert.equal(String(await load(br,true)),br.pathname);
  assert.equal(reads,2);
  await createBuildReader(root,tools)(file);
  assert.equal(reads,3);
});

test('the reader keeps only fingerprinted public build bytes and retries misses',async()=>{
  let reads=0,missing=true;
  const load=createBuildReader(root,{read:async file=>{
    reads++;
    if(file.pathname.endsWith('.br')&&missing)throw new Error('no variant');
    return Buffer.from(String(reads));
  }});
  for(const name of ['index.html','assets/logo.webp','assets/example-12345678.json','unrelated/example-12345678.js','../other/assets/index-12345678.js']){
    const input=new URL(name,root);
    assert.notEqual(String(await load(input)),String(await load(input)));
  }
  const br=asset('wallet','.js.br');
  await assert.rejects(load(br),/variant/);
  missing=false;
  assert.equal(String(await load(br)),String(await load(br)));
  assert.equal(versionedAsset('/assets/index-12345678.js'),true);
  assert.equal(versionedAsset('/assets/index-12345678.js.br'),false);
});

test('the static cache enforces entry and byte limits, retaining hot files',async()=>{
  let reads=0;
  const load=createBuildReader(root,{read:async file=>{
    reads++;
    const bytes=file.pathname.includes('huge')?2*1024*1024+1:file.pathname.includes('big')?1024*1024:1;
    return Buffer.alloc(bytes);
  }});
  for(let i=0;i<128;i++)await load(asset(i));
  await load(asset(0));await load(asset(128));await load(asset(0));
  assert.equal(reads,129);
  await load(asset(1));
  assert.equal(reads,130);
  for(const id of ['big1','big2','big1','huge','huge','big2'])await load(asset(id));
  assert.equal(reads,134);
  await load(asset('big3'));
  await load(asset('big1'));
  assert.equal(reads,136);
});
