import {test} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';

// This file runs in its own test process. Observe the cold module graph
// before creating a server or making a request. File counts vary by release.
test('Studio startup leaves the reference application and API schema unloaded',async t=>{
  const loaded=new Set();
  const hooks=registerHooks({load(url,context,next){
    loaded.add(url);
    return next(url,context);
  }});
  t.after(()=>hooks.deregister());
  const {createStudio}=await import('./server.mjs');
  assert.equal(typeof createStudio,'function');
  for(const entry of ['start','application','api']){
    const url=new URL('../server/'+entry+'.mjs',import.meta.url);
    assert.equal(loaded.has(url.href),false,entry+' should not load on Studio startup');
  }
  assert.ok(loaded.has(new URL('../server/local-http.mjs',import.meta.url).href));
});
