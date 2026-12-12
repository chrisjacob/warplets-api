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

async function fixture(t, launchId='founding') {
  const dir=mkdtempSync(join(tmpdir(),'monthly-studio-'));
  const accessFile=join(dir,'test.sqlite');
  let time=Date.now();
  const server=createStudio({accessFile,launchId,now:()=>time});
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
const logout='/api/v1/auth/logout';
const holders='/api/studio/holders';

async function signIn(post, user) {
  const {wallet,privateKey}=user;
  const {nonce,message}=await (await post(challenge,{wallet})).json();
  const res=await post(verify,{nonce,signature:encode58(sign(null,Buffer.from(message),privateKey))});
  assert.equal(res.status,200);
  return {cookie:res.headers.get('set-cookie').split(';')[0],revision:(await res.json()).revision};
}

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
  const {revision}=await response.json();
  assert.match(revision,/^[0-9a-f]{64}$/);
  assert.ok(!cookie.includes(revision));
  assert.equal((await post(verify,proof)).status,401);
  assert.equal((await get('/api/v1/me',cookie.replace('studio','local'))).status,401);
  assert.equal((await (await get('/api/v1/me',cookie)).json()).wallet,wallet);
  assert.equal((await post(check,{},{cookie})).status,200);
  assert.equal((await post(logout,{revision},{cookie})).status,200);
  assert.equal((await get('/api/v1/me',cookie)).status,401);
  const late=await (await post(challenge,{wallet})).json();
  advance(300000);
  assert.equal((await post(verify,{nonce:late.nonce,signature:encode58(sign(null,Buffer.from(late.message),privateKey))})).status,401);
});

test('a late challenge cannot displace a current session. Logout binds to one revision, even after same-wallet sign-in',async t=>{
  const {get,post}=await fixture(t);
  const user=account();
  const pending=await (await post(challenge,{wallet:user.wallet})).json();
  const first=await signIn(post,user);
  const proof={nonce:pending.nonce,signature:encode58(sign(null,Buffer.from(pending.message),user.privateKey))};
  const stale=await post(verify,proof,{cookie:first.cookie});
  assert.equal(stale.status,409);
  assert.equal(stale.headers.get('set-cookie'),null);
  assert.equal((await post(challenge,{wallet:user.wallet},{cookie:first.cookie})).status,409);
  assert.equal((await post(logout,{revision:first.revision},{cookie:first.cookie})).status,200);
  const next=await signIn(post,user);
  assert.notEqual(next.revision,first.revision);
  for(const body of [{},{revision:first.revision}]) {
    const response=await post(logout,body,{cookie:next.cookie});
    assert.equal(response.status,409);
    assert.equal(response.headers.get('set-cookie'),null);
  }
  const latest=await (await get('/api/v1/me',next.cookie)).json();
  assert.equal(latest.wallet,user.wallet);
  assert.equal(latest.revision,next.revision);
  assert.equal((await get('/api/v1/me',first.cookie)).status,401);
});

test('private rank requires the matching expected wallet even during cross-tab identity changes',async t=>{
  const {post,accessFile}=await fixture(t,'regular');
  const [a,b]=[account(),account()];
  const db=new DatabaseSync(accessFile);
  try {
    initWhitelist(db);
    const snapshotMs=20*86_400_000;
    const histories=[a,b].map(({wallet},i)=>({wallet,meme:'one',throughMs:snapshotMs,decimals:0,
      registeredAtMs:0,complete:true,events:[{atMs:0,walletUnits:i?'100000':'10000',stakedUnits:'0'}]}));
    applyWhitelist(db,{launchId:'regular',kind:'regular',operator:'qa',expectedVersion:0,
      requestId:'cut',action:'snapshot',snapshotMs,histories,evidence:'fixture'});
  } finally {db.close();}
  const first=await signIn(post,a);
  assert.equal((await (await post(holders,{expectedWallet:a.wallet},{cookie:first.cookie})).json()).own.rank,2);
  await post(logout,{revision:first.revision},{cookie:first.cookie});
  const {cookie}=await signIn(post,b);
  const mismatch=await post(holders,{expectedWallet:a.wallet},{cookie});
  assert.equal(mismatch.status,409);
  assert.doesNotMatch(await mismatch.text(),/rank|score|addressLabel/);
  assert.equal((await (await post(holders,{},{cookie})).json()).own,null);
  assert.equal((await (await post(holders,{expectedWallet:b.wallet},{cookie})).json()).own.rank,1);
  assert.equal((await post(holders,{expectedWallet:b.wallet})).status,409);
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
  assert.equal(demo.qa.reviewRounds,2);
  assert.equal(demo.qa.report.winners,2);
  assert.equal(demo.qa.providerCalled,false);
  assert.doesNotMatch(JSON.stringify(demo.qa),/authorId|fixture-|submissionId|wallet|evidence|recording|untrusted/i);
  const signup='/api/studio/announcements/signup';
  const body={terms:'studio-launch-v1',consent:true,email:'demo@example.net'};
  assert.equal((await post(signup,{...body,email:'other@example.net'})).status,400);
  assert.equal((await post(signup,{...body,consent:false})).status,400);
  const receipt=await post(signup,body);
  assert.equal(receipt.status,202);
  assert.deepEqual(await receipt.json(),{accepted:true,simulation:true,externalDelivery:false});
  assert.equal((await get('/api/studio/announcements/inbox')).status,404);
});

test('archive is a stable anonymous read with no caller-selected wallet or command support',async t=>{
  const {get,post}=await fixture(t);
  const path='/api/studio/history';
  const result=await (await get(path)).text();
  assert.equal(JSON.parse(result).collections.length,11);
  assert.equal(await (await get(path)).text(),result);
  assert.doesNotMatch(result,/wallet|session|risk|https?:|cohort|secret|evidence|signer/i);
  assert.equal((await get(path+'?id=1')).status,404);
  assert.equal((await post(path,{})).status,404);
});
