import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStudio} from './server.mjs';
import {initWhitelist,applyWhitelist} from './access/whitelist.mjs';
import {encode58} from '../server/base58.mjs';

function account() {
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  return {wallet:encode58(publicKey.export({type:'spki',format:'der'}).subarray(-32)),privateKey};
}

async function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'monthly-studio-'));
  const accessFile=join(dir,'test.sqlite');
  let time=Date.now();
  const server=createStudio({accessFile,now:()=>time});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const get=(path,cookie='')=>fetch(origin+path,{headers:{cookie}});
  const post=(path,data,headers={})=>fetch(origin+path,{method:'POST',
    headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(data)});
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    try {unlinkSync(accessFile);} catch(e) {if(e.code!=='ENOENT')throw e;}
    rmdirSync(dir);
  });
  return {get,post,accessFile,advance:ms=>{time+=ms;}};
}
const check='/api/studio/eligibility';
const challenge='/api/v1/auth/challenges';
const verify='/api/v1/auth/verify';

test('exact public lookup, no stale default, safe missing state, no cohort or private review leakage',async t=>{
  const {get,post,accessFile}=await fixture(t);
  const {wallet}=account();
  const flagged=account().wallet;
  const empty=await post(check,{wallet});
  assert.equal(empty.headers.get('cache-control'),'no-store');
  assert.equal((await empty.json()).eligible,null);
  const db=new DatabaseSync(accessFile);
  try {
    initWhitelist(db);
    applyWhitelist(db,{launchId:'founding',kind:'founding',operator:'qa',expectedVersion:0,requestId:'r',
      action:'import',entries:[{wallet,cohort:'community'},{wallet:flagged,cohort:'private',flags:['cluster']}]});
  } finally {db.close();}
  for(const [value,eligible] of [[wallet,true],[flagged,false],[account().wallet,false]]) {
    assert.deepEqual(await (await post(check,{wallet:value})).json(),
      {source:'local-preview',executable:false,launchId:'founding',version:1,eligible});
  }
  assert.equal((await get(check+'?wallet='+wallet)).status,404);
  assert.equal((await get(check)).status,405);
  assert.equal((await post(check,{wallet,version:0})).status,400);
  assert.equal((await post(check,{wallet:'invalid'})).status,400);
  assert.equal((await post(check,{wallet},{origin:'https://example.org'})).status,403);
  assert.equal((await post(check,{wallet},{'content-type':'text/plain'})).status,415);
  assert.equal((await post(check,{wallet:'x'.repeat(32769)})).status,413);
  assert.equal((await post(check,{})).status,401);
  assert.equal((await post('/api/studio/holders',{wallet})).status,400);
});

test('origin-bound Ed25519 proof, isolated cookie, one use, logout and expiry',async t=>{
  const {get,post,advance}=await fixture(t);
  const {wallet,privateKey}=account();
  const issued=await (await post(challenge,{wallet})).json();
  const proof={nonce:issued.nonce,signature:encode58(sign(null,Buffer.from(issued.message),privateKey))};
  assert.equal((await post(verify,proof,{origin:'https://example.org'})).status,403);
  const response=await post(verify,proof);
  assert.equal(response.status,200);
  const header=response.headers.get('set-cookie');
  assert.match(header,/^tenx_studio_session=.*HttpOnly; SameSite=Strict/);
  const cookie=header.split(';')[0];
  assert.equal((await post(verify,proof)).status,401);
  assert.equal((await get('/api/v1/me',cookie.replace('studio','local'))).status,401);
  assert.equal((await (await get('/api/v1/me',cookie)).json()).wallet,wallet);
  assert.equal((await post(check,{},{cookie})).status,200);
  assert.equal((await post('/api/v1/auth/logout',{},{cookie})).status,200);
  assert.equal((await get('/api/v1/me',cookie)).status,401);
  const late=await (await post(challenge,{wallet})).json();
  advance(300000);
  assert.equal((await post(verify,{nonce:late.nonce,signature:encode58(sign(null,Buffer.from(late.message),privateKey))})).status,401);
});

test('legacy and financial routes stay closed. Lookup has independent throttling',async t=>{
  const {get,post,advance}=await fixture(t);
  for(const path of ['/api/v1/markets','/api/v1/earn','/api/v1/policy','/api/studio/admin','/api/studio/claim','/vault','/markets','/nfts','/studio.sqlite','/poc/'])
    assert.equal((await get(path)).status,404);
  const {wallet}=account();
  for(let i=0;i<30;i++) assert.equal((await post(check,{wallet})).status,200);
  assert.equal((await post(check,{wallet})).status,429);
  assert.equal((await post(challenge,{wallet})).status,201);
  advance(60000);
  assert.equal((await post(check,{wallet})).status,200);
});

test('example reads remain synthetic. Consent cannot collect a real address or expose inbox tokens',async t=>{
  const {get,post}=await fixture(t);
  const demo=await (await get('/api/studio/example')).json();
  assert.equal(demo.simulation,true);
  assert.equal(demo.executable,false);
  assert.equal(demo.multiToken.budgets.length,2);
  const signup='/api/studio/announcements/signup';
  const body={terms:'studio-launch-v1',consent:true,email:'demo@example.net'};
  assert.equal((await post(signup,{...body,email:'other@example.net'})).status,400);
  assert.equal((await post(signup,{...body,consent:false})).status,400);
  const receipt=await post(signup,body);
  assert.equal(receipt.status,202);
  assert.deepEqual(await receipt.json(),{accepted:true,simulation:true,externalDelivery:false});
  assert.equal((await get('/api/studio/announcements/inbox')).status,404);
});
