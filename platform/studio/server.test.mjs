import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, sign} from 'node:crypto';
import {once} from 'node:events';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStudio,identityCleanup} from './server.mjs';
import {initWhitelist,applyWhitelist} from './access/whitelist.mjs';
import {encode58} from '../server/base58.mjs';

function account() {
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  return {wallet:encode58(publicKey.export({type:'spki',format:'der'}).subarray(-32)),privateKey};
}

async function fixture(t, rankingLaunchId='founding') {
  const dir=mkdtempSync(join(tmpdir(),'monthly-studio-'));
  const accessFile=join(dir,'test.sqlite');
  let time=Date.now();
  const server=createStudio({accessFile,rankingLaunchId,now:()=>time});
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
  return {get,post,accessFile,origin,advance:ms=>{time+=ms;}};
}
test('preview surfaces forbid device access and never persist dynamic responses',async t=>{
  const {get}=await fixture(t);
  for(const path of ['/','/social','/api/studio/status','/api/v1/me','/api/studio/community/home','/api/not-available']){
    const result=await get(path);
    const permissions=result.headers.get('permissions-policy');
    for(const feature of ['geolocation','camera','microphone','payment','usb'])
      assert.ok(permissions.split(', ').includes(feature+'=()'),path+' '+feature);
    assert.equal(result.headers.get('x-frame-options'),'DENY');
    assert.equal(result.headers.get('cross-origin-resource-policy'),'same-origin');
    assert.equal(result.headers.get('referrer-policy'),'no-referrer');
    assert.equal(result.headers.get('cache-control'),'no-store');
    await result.arrayBuffer();
  }
});
const check='/api/studio/eligibility';
const challenge='/api/v1/auth/challenges';
const verify='/api/v1/auth/verify';
const logout='/api/v1/auth/logout';
const holders='/api/studio/holders';

test('local cleanup is bounded by expiry, batch size and a minute between passes',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('../storage/001-identity.sql',import.meta.url),'utf8'));
  const cleanup=identityCleanup(db);
  const now=1_800_000_000_000;
  for(let i=0;i<102;i++) {
    const expiry=i===101 ? now+90_000 : now-i;
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run('id'+i,'test','local',expiry);
    db.prepare('INSERT INTO auth_challenges VALUES(?,?,?,?,?,NULL)').run('nonce'+i,'test','local','example',expiry);
    db.prepare('INSERT INTO request_limits VALUES(?,?,1)').run('bucket'+i,expiry);
  }
  for(const [offset,count] of [[0,2],[59_999,2],[60_000,1],[120_000,0]]) {
    cleanup(now+offset);
    for(const name of ['sessions','auth_challenges','request_limits'])
      assert.equal(db.prepare('SELECT count(*) n FROM '+name).get().n,count);
  }
});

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

async function unavailable(response) {
  assert.equal(response.status,503);
  assert.equal(response.headers.get('retry-after'),'1');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{error:{code:'unavailable',message:'Local evidence unavailable. Try again.'}});
}

test('read-only checks distinguish an empty file from unrelated or incomplete evidence',async t=>{
  const {post,accessFile}=await fixture(t);
  const {wallet}=account();
  const db=new DatabaseSync(accessFile);
  try {
    assert.equal((await (await post(check,{wallet})).json()).eligible,null);
    assert.equal((await (await post(holders,{})).json()).snapshotMs,null);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM sqlite_schema').get().n,0);
    db.exec('CREATE TABLE private_data (id INTEGER)');
    await unavailable(await post(check,{wallet}));
    await unavailable(await post(holders,{}));
    assert.equal((await post(check,{wallet:'invalid'})).status,400);
    assert.equal((await post(holders,{afterRank:-1})).status,400);
    db.exec('ALTER TABLE private_data RENAME TO studio_access_batches');
    await unavailable(await post(check,{wallet}));
    assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE type='table'").get().n,1);
  } finally { db.close(); }
});

test('a busy writer makes access temporarily unavailable, then the first import and updates are visible',async t=>{
  const {post,accessFile}=await fixture(t);
  const {wallet}=account();
  const db=new DatabaseSync(accessFile);
  try {
    assert.equal((await (await post(check,{wallet})).json()).eligible,null);
    initWhitelist(db);
    const command={launchId:'founding',kind:'founding',operator:'qa',action:'import',
      expectedVersion:0,requestId:'first',entries:[{wallet,cohort:'private'}]};
    applyWhitelist(db,command);
    assert.equal((await (await post(check,{wallet})).json()).eligible,true);
    db.exec('BEGIN EXCLUSIVE');
    try {
      await unavailable(await post(check,{wallet}));
      await unavailable(await post(holders,{}));
    } finally { db.exec('ROLLBACK'); }
    applyWhitelist(db,{...command,expectedVersion:1,requestId:'second',
      entries:[{wallet,cohort:'private',flags:['review']}]});
    const next=await (await post(check,{wallet})).json();
    assert.equal(next.version,2);
    assert.equal(next.eligible,false);
    assert.equal((await post(holders,{})).status,200);
  } finally { db.close(); }
});

test('origin-bound Ed25519 proof, isolated cookie, one use, logout and expiry',async t=>{
  const {get,post,advance,origin}=await fixture(t);
  const {wallet,privateKey}=account();
  const issued=await (await post(challenge,{wallet})).json();
  const proof={nonce:issued.nonce,signature:encode58(sign(null,Buffer.from(issued.message),privateKey))};
  assert.equal((await post(verify,proof,{origin:'https://example.org'})).status,403);
  const response=await post(verify,proof);
  assert.equal(response.status,200);
  const header=response.headers.get('set-cookie');
  const prefix='tenx_studio_session_'+new URL(origin).port+'=';
  assert.ok(header.startsWith(prefix));
  assert.ok(header.endsWith('; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=86400'));
  const cookie=header.split(';')[0];
  const {revision}=await response.json();
  assert.match(revision,/^[0-9a-f]{64}$/);
  assert.ok(!cookie.includes(revision));
  assert.equal((await post(verify,proof)).status,401);
  for (const name of ['tenx_local_session=','tenx_studio_session=','tenx_studio_session_0='])
    assert.equal((await get('/api/v1/me',cookie.replace(prefix,name))).status,401);
  assert.equal((await (await get('/api/v1/me',cookie)).json()).wallet,wallet);
  assert.equal((await post(check,{},{cookie})).status,200);
  const revoked=await post(logout,{revision},{cookie});
  assert.equal(revoked.status,200);
  assert.equal(revoked.headers.get('set-cookie'),prefix+'; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=0');
  assert.equal((await get('/api/v1/me',cookie)).status,401);
  const late=await (await post(challenge,{wallet})).json();
  advance(300000);
  assert.equal((await post(verify,{nonce:late.nonce,signature:encode58(sign(null,Buffer.from(late.message),privateKey))})).status,401);
  const next=await signIn(post,{wallet,privateKey});
  advance(86_400_000-1);
  assert.equal((await get('/api/v1/me',next.cookie)).status,200);
  advance(1);
  assert.equal((await get('/api/v1/me',next.cookie)).status,401);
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

test('a reviewed regular ranking has separate scope, validates cursors and never changes founding eligibility',async t=>{
  const {post,accessFile}=await fixture(t,'regular');
  async function invalidPages() {
    for(const body of [{afterRank:-1},{afterRank:null},{afterRank:0.5},{afterRank:'0'},{rankingLaunchId:'other'},
      {expectedSnapshot:null},{expectedSnapshot:[]},{expectedSnapshot:'private'}])
      assert.equal((await post(holders,body)).status,400);
  }
  await invalidPages();
  const db=new DatabaseSync(accessFile);
  const snapshotMs=20*86_400_000;
  const histories=Array.from({length:100},()=>({wallet:account().wallet,meme:'one',throughMs:snapshotMs,
    decimals:0,registeredAtMs:0,complete:true,events:[{atMs:0,walletUnits:'10000',stakedUnits:'0'}]}));
  try {
    initWhitelist(db);
    applyWhitelist(db,{launchId:'regular',kind:'regular',operator:'qa',expectedVersion:0,
      requestId:'cut',action:'snapshot',snapshotMs,histories,evidence:'fixture'});
    applyWhitelist(db,{launchId:'founding',kind:'founding',operator:'qa',expectedVersion:0,
      requestId:'list',action:'import',entries:[{wallet:histories[0].wallet,cohort:'private'}]});
  } finally {db.close();}
  await invalidPages();
  let expectedSnapshot;
  for(const afterRank of [0,50,0]) {
    const page=await (await post(holders,{afterRank,expectedSnapshot})).json();
    assert.match(page.snapshotKey,/^[a-f0-9]{64}$/);
    expectedSnapshot??=page.snapshotKey;
    assert.equal(page.snapshotKey,expectedSnapshot);
    assert.equal(page.eligibilityLaunchId,'founding');
    assert.equal(page.eligibilityVersion,1);
    assert.equal(page.snapshotMs,snapshotMs);
    assert.equal(page.items.length,50);
    assert.equal(page.items[0].rank,afterRank+1);
    assert.equal(page.hasMore,afterRank===0);
    assert.equal(page.own,null);
    assert(!JSON.stringify(page).includes(histories[0].wallet));
  }
  for(const index of [0,1]) {
    const profile=await (await post(check,{wallet:histories[index].wallet})).json();
    assert.equal(profile.launchId,'founding');
    assert.equal(profile.eligible,index===0);
  }
  const writer=new DatabaseSync(accessFile);
  try {
    applyWhitelist(writer,{launchId:'founding',kind:'founding',operator:'qa',expectedVersion:1,
      requestId:'append',action:'import',entries:[{wallet:histories[1].wallet,cohort:'private'}]});
  } finally {writer.close();}
  const later=await (await post(holders,{afterRank:50,expectedSnapshot})).json();
  assert.equal(later.snapshotKey,expectedSnapshot);
  assert.equal(later.eligibilityVersion,2);
  assert.equal((await (await post(check,{wallet:histories[1].wallet})).json()).eligible,true);
});

test('an old cursor cannot mix previews even at identical snapshot times or reveal a personal rank',async t=>{
  const user=account(),snapshotMs=20*86_400_000;
  let previous;
  for(const rankingLaunchId of ['first-private','second-private']) {
    const {post,accessFile}=await fixture(t,rankingLaunchId);
    const db=new DatabaseSync(accessFile);
    try {
      initWhitelist(db);
      const histories=[{wallet:user.wallet,meme:'demo',throughMs:snapshotMs,registeredAtMs:0,complete:true,
        decimals:0,events:[{atMs:0,walletUnits:'10000',stakedUnits:'0'}]}];
      applyWhitelist(db,{launchId:rankingLaunchId,kind:'regular',operator:'qa',expectedVersion:0,
        requestId:'rank',action:'snapshot',snapshotMs,histories,evidence:'fixture'});
    } finally {db.close();}
    const {cookie}=await signIn(post,user);
    const first=await (await post(holders,{expectedWallet:user.wallet},{cookie})).json();
    assert.equal(first.own.rank,1);
    assert.equal(first.eligibilityVersion,0);
    assert.equal(first.snapshotMs,snapshotMs);
    assert.doesNotMatch(JSON.stringify(first),/private/);
    if(previous) {
      assert.notEqual(previous,first.snapshotKey);
      for(const afterRank of [0,50]) {
        const prior=await post(holders,{afterRank,expectedSnapshot:previous,expectedWallet:user.wallet},{cookie});
        assert.equal(prior.status,412);
        assert.equal(prior.headers.get('cache-control'),'no-store');
        assert.deepEqual(await prior.json(),{error:{code:'snapshot_changed',message:'Start the holder ranking again.'}});
      }
      const valid=await post(holders,{afterRank:0,expectedSnapshot:first.snapshotKey,expectedWallet:user.wallet},{cookie});
      assert.deepEqual(await valid.json(),first);
    }
    const busy=new DatabaseSync(accessFile);
    try {
      busy.exec('BEGIN EXCLUSIVE');
      try { await unavailable(await post(holders,{afterRank:50,expectedSnapshot:first.snapshotKey})); }
      finally { busy.exec('ROLLBACK'); }
    } finally {busy.close();}
    assert.equal((await post(holders,{afterRank:50,expectedSnapshot:first.snapshotKey})).status,412);
    const reopened=await (await post(holders,{})).json();
    assert.notEqual(reopened.snapshotKey,first.snapshotKey);
    assert.equal(reopened.snapshotMs,first.snapshotMs);
    previous=reopened.snapshotKey;
  }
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
  const response=await post('/api/studio/portfolio',{revision:first.revision},{cookie:first.cookie});
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const result=await response.json();
  assert.deepEqual(result,{wallet:a.wallet,revision:first.revision,asOf:result.asOf,simulation:false,
    eligible:null,rank:2,balances:null});
  await post(logout,{revision:first.revision},{cookie:first.cookie});
  const {cookie}=await signIn(post,b);
  const portfolio='/api/studio/portfolio';
  const query={revision:first.revision};
  assert.equal((await post(portfolio,query)).status,409);
  assert.equal((await post(portfolio,{...query,wallet:b.wallet},{cookie})).status,400);
  assert.equal((await post(portfolio,query,{origin:'https://example.org',cookie})).status,403);
  assert.equal((await post(portfolio,query,{cookie})).status,409);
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

test('browser reads from other sites or ports cannot use a session even without Origin',async t=>{
  const {origin,post}=await fixture(t);
  const user=account(), {cookie}=await signIn(post,user);
  for (const path of ['/api/v1/me','/api/v1/me/wallets']) {
    for (const site of ['cross-site','same-site']) {
      const response=await fetch(origin+path,{headers:{cookie,'sec-fetch-site':site}});
      assert.equal(response.status,403);
      assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin');
      assert.equal(response.headers.get('x-frame-options'),'DENY');
      assert.equal(response.headers.get('set-cookie'),null);
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.ok(!(await response.text()).includes(user.wallet));
    }
    const allowed=await fetch(origin+path,{headers:{cookie,'sec-fetch-site':'same-origin'}});
    assert.equal(allowed.status,200);
    assert.equal(allowed.headers.get('cross-origin-resource-policy'),'same-origin');
    assert.equal(allowed.headers.get('x-frame-options'),'DENY');
    assert.ok((await allowed.text()).includes(user.wallet));
  }
});

test('only explicit example GETs load their ledgers once, even on concurrent reads',async t=>{
  const imports=[];
  const serverUrl=new URL('./server.mjs',import.meta.url).href;
  const hooks=registerHooks({resolve(specifier,context,next) {
    if(context.parentURL===serverUrl) imports.push(specifier);
    return next(specifier,context);
  }});
  t.after(()=>hooks.deregister());
  const {origin,get,post}=await fixture(t);
  const example='/api/studio/example', history='/api/studio/history', launches='/api/studio/launches';
  const {cookie}=await signIn(post,account());
  assert.deepEqual(await (await get('/api/studio/ecosystem')).json(),
    {simulation:false,releases:[],pools:[],posts:[]});
  for (const path of [example,history,launches]) {
    assert.equal((await get(path+'?wallet=sample')).status,404);
    assert.equal((await post(path,{})).status,404);
    assert.equal((await fetch(origin+path,{method:'HEAD'})).status,404);
    for (const headers of [{origin:'https://example.org'},{'sec-fetch-site':'same-site'}])
      assert.equal((await fetch(origin+path,{headers})).status,403);
  }
  assert.deepEqual(imports,[]);
  const [full,brief]=await Promise.all([get(history),get(launches)]);
  assert.deepEqual((await brief.json()).launches,(await full.json()).launches);
  assert.deepEqual(imports,['./history.mjs']);
  const responses=await Promise.all([get(example),get(example,cookie),get(example)]);
  const bodies=await Promise.all(responses.map(response=>response.text()));
  assert.equal(new Set(bodies).size,1);
  assert.equal(new Set(responses.map(response=>response.headers.get('x-request-id'))).size,3);
  for (const response of responses) {
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    assert.equal(response.headers.get('set-cookie'),null);
  }
  assert.deepEqual(imports.sort(),['./earn/demo.mjs','./earn/qa.mjs','./example.mjs','./history.mjs']);
});

test('an unavailable archive fails once with no diagnostics and leaves the app usable',async t=>{
  let attempts=0;
  const hooks=registerHooks({resolve(specifier,context,next) {
    if (specifier==='./history.mjs') {
      attempts++;
      throw Error('private import diagnostics');
    }
    return next(specifier,context);
  }});
  t.after(()=>hooks.deregister());
  const {get,post}=await fixture(t);
  for (const path of ['/api/studio/history','/api/studio/launches']) {
    const response=await get(path);
    assert.equal(response.status,503);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(await response.json(),{error:{code:'example_unavailable',message:'This local example is unavailable.'}});
  }
  assert.equal(attempts,1);
  assert.equal((await get('/api/studio/ecosystem')).status,200);
  await signIn(post,account());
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

test('Memes reads just the fixed launch history with no credentials or caller-selected data',async t=>{
  const {get,post,origin}=await fixture(t);
  const path='/api/studio/launches';
  const response=await get(path);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('set-cookie'),null);
  const brief=await response.text();
  const full=await (await get('/api/studio/history')).text();
  const {asOf,launches}=JSON.parse(full);
  assert.equal(launches.length,12);
  assert.deepEqual(JSON.parse(brief),{simulation:true,executable:false,asOf,launches});
  assert.ok(Buffer.byteLength(brief)<Buffer.byteLength(full)/10);
  const {cookie}=await signIn(post,account());
  assert.equal(await (await get(path,cookie)).text(),brief);
  assert.equal((await get(path+'?sample=10X')).status,404);
  assert.equal((await post(path,{})).status,404);
  assert.equal((await fetch(origin+path,{method:'HEAD'})).status,404);
});

test('T01/T17 community profile stays local to its cookie scope and never authenticates a holder',async t=>{
  const {get,post,origin,advance}=await fixture(t);
  const path='/api/studio/community';
  const guest=await post(path,{kind:'read',context:{post:'lunar-relay'}});
  assert.equal(guest.status,200);
  assert.equal(guest.headers.get('set-cookie'),null);
  assert.equal(guest.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.equal(guest.headers.get('x-frame-options'),'DENY');
  assert.match(guest.headers.get('cache-control'),/no-store/);
  for(const provider of ['google','email']){
    const blocked=await post(path,{kind:'challenge',name:'MoonWriter',provider});
    assert.equal(blocked.status,400);
    assert.equal(blocked.headers.get('set-cookie'),null);
    assert.match((await blocked.json()).message,/at least 18/);
  }
  const {challenge}=await (await post(path,{kind:'challenge',ageConfirmed:true,name:'MoonWriter',provider:'email'})).json();
  const answer=await post(path,{kind:'verify',challenge:challenge.id,pin:challenge.pin});
  assert.equal(answer.status,200);
  const header=answer.headers.get('set-cookie');
  assert.match(header,new RegExp('^tenx_community_'+new URL(origin).port+'='));
  assert.match(header,/Path=\/api\/studio\/community; HttpOnly; SameSite=Strict; Max-Age=86400/);
  const cookie=header.split(';')[0];
  const {me,revisionKey}=await answer.json();
  assert.equal(me.name,'MoonWriter');
  const read=async()=>await (await get(path+'/home',cookie)).json();
  assert.equal((await read()).me.id,me.id);
  assert.equal((await get('/api/v1/me',cookie)).status,401);
  assert.equal((await get(path+'/home?profile='+me.id,cookie)).status,404);
  for(const site of ['cross-site','same-site']){
    assert.equal((await fetch(origin+path+'/earn',{headers:{cookie,'sec-fetch-site':site}})).status,403);
  }
  const write={kind:'publish',text:'Moonlit music from a floating stage.',cc0:true,tags:['10x']};
  assert.equal((await post(path,write,{cookie})).status,400);
  assert.equal((await post(path,{...write,revisionKey},{cookie,origin:'http://127.0.0.1:1'})).status,403);
  assert.equal((await post(path,{...write,revisionKey},{cookie})).status,200);
  advance(86400000);
  const expired=await read();
  assert.equal(expired.me,null);
  assert.equal(expired.revisionKey,null);
  assert.equal((await post(path,{...write,revisionKey},{cookie})).status,400);
});
