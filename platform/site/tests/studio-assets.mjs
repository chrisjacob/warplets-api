// Validate the actual bytes served by the local preview after a Studio build.
import { test } from 'node:test';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createStudio } from '../../studio/server.mjs';

test('only public build assets use Brotli and decoded GET and HEAD match the build',async t=>{
  const server=createStudio({accessFile:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  const root=new URL('../dist-studio/assets/',import.meta.url);
  const files=await readdir(root);
  const assets=files.filter(f=>/\.(js|css|ttf)$/.test(f));
  for(const type of ['.js','.css','.ttf']) assert.ok(assets.some(f=>f.endsWith(type)));
  const get=(path,encoding,method='GET')=>fetch(origin+path,{method,headers:{'Accept-Encoding':encoding}});
  for(const file of assets) {
    const path='/assets/'+file;
    const bytes=await readFile(new URL(file,root));
    const encoded=files.includes(file+'.br')?await readFile(new URL(file+'.br',root)):null;
    if(bytes.length>1024) assert.ok(encoded,file);
    if(encoded) assert.ok(encoded.length<bytes.length,file);
    const variants=[['identity',null],['gzip, deflate, br',encoded?'br':null]];
    for (const [header,expected] of variants) {
      const response=await get(path,header),head=await get(path,header,'HEAD');
      for(const r of [response,head]){
        assert.equal(r.status,200,file);
        assert.equal(r.headers.get('content-encoding'),expected,file);
        assert.equal(r.headers.get('vary'),'Accept-Encoding');
        assert.equal(r.headers.get('content-length'),String(expected?encoded.length:bytes.length));
        assert.match(r.headers.get('cache-control'),/immutable/);
        assert.equal(r.headers.get('x-content-type-options'),'nosniff');
        assert.equal(r.headers.get('set-cookie'),null);
      }
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes,file);
      assert.equal((await head.arrayBuffer()).byteLength,0);
    }
    assert.equal((await get(path+'.br','br')).status,404);
  }
  const script='/assets/'+assets.find(f=>/^index-.*\.js$/.test(f));
  for(const header of ['gzip','br;q=0, *','*;q=1, BR;q=0.000','br;q=0.5, identity;q=1','br, br;q=0','br;q=2']) {
    assert.equal((await get(script,header,'HEAD')).headers.get('content-encoding'),null,header);
  }
  for(const header of ['gzip, BR; q=0.8','*;q=0.5','br;q=1.000']) {
    assert.equal((await get(script,header,'HEAD')).headers.get('content-encoding'),'br',header);
  }
  for(const path of ['/','/eligibility','/api/studio/status','/api/v1/me']) {
    const r=await get(path,'br');
    assert.equal(r.headers.get('content-encoding'),null);
    assert.match(r.headers.get('cache-control'),/no-store/);
  }
});

test('Studio build excludes environment values, private modules, optional SDKs and extra output files',async t=>{
  const {build}=await import('vite');
  const {fileURLToPath}=await import('node:url');
  const root=fileURLToPath(new URL('../studio/',import.meta.url));
  const configFile=fileURLToPath(new URL('../vite.studio.config.ts',import.meta.url));
  const marker='synthetic-unpublished-build-value';
  const before=process.env.VITE_STUDIO_ASSET_TEST;
  process.env.VITE_STUDIO_ASSET_TEST=marker;
  t.after(()=>{
    if (before===undefined) delete process.env.VITE_STUDIO_ASSET_TEST;
    else process.env.VITE_STUDIO_ASSET_TEST=before;
  });
  const compile=plugin=>build({root,configFile,logLevel:'silent',build:{write:false},plugins:[plugin]});
  const result=await compile({
    name:'studio-environment-check',
    configResolved(config) {
      assert.equal(config.envDir,false);
      assert.deepEqual(config.envPrefix,[]);
      assert.equal(config.env.VITE_STUDIO_ASSET_TEST,undefined);
    },
    transform(code,id) {
      if (id.endsWith('/main.tsx')) return code+'\nconsole.log(import.meta.env.VITE_STUDIO_ASSET_TEST)';
    },
  });
  assert.ok(result.output.filter(item=>item.type==='chunk').every(item=>!item.code.includes(marker)));
  const chunks=result.output.filter(item=>item.type==='chunk');
  assert.ok(!chunks.some(item=>/app-local\.10x\.meme|studio:demo-months|Demo sign-in|invited-preview/.test(item.code)),
    'An ordinary build must exclude the invited preview');
  const providers=chunks.filter(item=>item.code.includes('wallet-standard:app-ready'));
  assert.equal(providers.length,1);
  assert.equal(providers[0].isDynamicEntry,true);
  assert.ok(!chunks.some(item=>item.imports.includes(providers[0].fileName)));
  for(const [marker,error] of [
    ['solana:signAndSendTransaction',/wallet transaction API/],
    ['solana:signMessage',/optional sign-in module/],
  ]) {
    await assert.rejects(compile({
      name:'studio-signing-canary',
      transform(code,id) {
        if(id.endsWith('/main.tsx'))return code+'\nconsole.log('+JSON.stringify(marker)+')';
      },
    }),error);
  }
  // The canaries use only generated text. Neither private files nor an actual
  // provider installation is involved in the deliberately failing builds.
  for (const path of ['../../studio/operators/example.mjs','../node_modules/optional-sdk/index.js']) {
    const fake=fileURLToPath(new URL(path,new URL('../studio/',import.meta.url))).replaceAll('\\','/');
    await assert.rejects(compile({
      name:'studio-module-canary',
      enforce:'pre',
      transform(code,id) {
        if (id.endsWith('/main.tsx')) return code+"\nvoid import('private-canary');";
      },
      resolveId(id) {if(id==='private-canary')return fake;},
      load(id) {if(id===fake)return "console.log('synthetic fixture only')";},
    }),/Unexpected Studio browser dependency/);
  }
  await assert.rejects(compile({
    name:'studio-output-canary',
    buildStart(){this.emitFile({type:'asset',fileName:'assets/extra.json',source:'{}'});},
  }),/Unexpected Studio output file/);
});
