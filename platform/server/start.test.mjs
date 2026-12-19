import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalServer} from './start.mjs';
import {createLocalServer as localHttp} from './local-http.mjs';
import * as api from './api.mjs';
import {json,failure} from './responses.mjs';

test('the standalone adapter keeps the API response contract and leaves storage to its caller',async t=>{
 assert.equal(api.json,json);
 assert.equal(api.failure,failure);
 assert.throws(()=>localHttp(),TypeError);
 let calls=0;
 const server=localHttp(async req=>{
  calls++;
  if(req.method==='POST')return json({size:(await req.arrayBuffer()).byteLength},201,{'x-custom':'kept'});
  throw new Error('internal detail');
 });
 assert.equal(server.requestTimeout,15000);
 assert.equal(server.headersTimeout,10000);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const origin='http://127.0.0.1:'+server.address().port;
 const send=size=>fetch(origin,{method:'POST',body:Buffer.alloc(size)});
 const accepted=await send(32768);
 assert.equal(accepted.status,201);
 assert.equal(accepted.headers.get('x-custom'),'kept');
 assert.deepEqual(await accepted.json(),{size:32768});
 const over=await send(32769);
 assert.equal(over.status,413);
 assert.equal(calls,1);
 const failed=await fetch(origin);
 assert.equal(failed.status,500);
 assert.equal(failed.headers.get('x-content-type-options'),'nosniff');
 assert.equal(failed.headers.get('cache-control'),'no-store');
 assert.ok(failed.headers.get('x-request-id'));
 assert.notEqual(failed.headers.get('x-request-id'),accepted.headers.get('x-request-id'));
 assert.deepEqual(await failed.json(),{error:{code:'internal_error',message:'Request could not be completed.'}});
});
test('local adapter preserves independent Set-Cookie headers during timeline/session changes',async t=>{
 const server=createLocalServer(()=>{
  const headers=new Headers({location:'/'});
  headers.append('set-cookie','timeline=season-0; Path=/; HttpOnly');
  headers.append('set-cookie','session=; Path=/; Max-Age=0');
  return new Response(null,{status:303,headers});
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const response=await fetch('http://127.0.0.1:'+server.address().port,{redirect:'manual'});
 assert.equal(response.status,303);
 assert.deepEqual(response.headers.getSetCookie(),['timeline=season-0; Path=/; HttpOnly','session=; Path=/; Max-Age=0']);
});
