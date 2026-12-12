import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, SOL, TOKEN } from '../economics.mjs';
import { signedOpening } from '../oracle/fixture.mjs';
import { WSOL } from '../activation/evidence.mjs';
import { address, start, stake } from './fixtures.mjs';
import { stakeEligible } from './eligibility.mjs';
import { priceCutDigest, priceReviewer } from './reference.mjs';

const config = {meme:'10X',mint:address(302),pool:address(303)};
const wallet = address(305);
const raw = (blockId,price='1e-1') =>
  '{"'+config.mint+'":{"usdPrice":'+price+',"decimals":9,"blockId":'+blockId+'}}';

function cut(at=start, price='1e-1') {
  return {...config,at,slot:at,quoteMint:WSOL,
    window:Array.from({length:11},(_,i)=>({at:at-300+i*30,slot:at-300+i*30,
      baseAtoms:String(100_000n*TOKEN),quoteLamports:String(100n*SOL)})),
    provider:{status:'current',raw:raw(at,price),observedAt:at},sol:signedOpening(at)};
}
const outage = (at, priorDigest) => ({...cut(at),provider:{status:'transient-outage',priorDigest}});
const check = (read, row) => read(row,priceCutDigest(row));

test('signed SOL reference compares active pool prices and preserves the exact $10 boundary',async()=>{
  const read=priceReviewer(config);
  const {price,evidence}=await check(read,cut());
  assert.equal(evidence.executable,false);
  assert.equal(evidence.chainVerified,false);
  assert.equal(evidence.twapQ128,String((1n<<128n)/1000n));
  assert.equal(evidence.depthAtoms,String(100n*TOKEN));
  const qualifies=units=>stakeEligible({...stake(start,wallet,'10X',units),price},wallet,'10X',start);
  assert.equal(qualifies(100n*TOKEN),true);
  assert.equal(qualifies(100n*TOKEN-1n),false);
  const lower=await check(read,cut(start+1,'0.099999999999999999'));
  assert.equal(stakeEligible({...stake(start+1,wallet),price:lower.price},wallet,'10X',start+1),false);
});

test('time-weighted pool check uses elapsed intervals and tests the final spot independently',async()=>{
  const tape=cut();
  tape.window[0].quoteLamports=String(110n*SOL);
  tape.window.splice(1,0,{...tape.window[1],at:start-295,slot:start-295});
  const {evidence}=await check(priceReviewer(config),tape);
  const scale=1n<<128n;
  assert.equal(evidence.twapQ128,String((5n*(scale*11n/10000n)+295n*(scale/1000n))/300n));
  for(const change of [
    row=>{row.window.at(-1).quoteLamports=String(130n*SOL);},
    row=>{for(const item of row.window.slice(0,-1)) item.quoteLamports=String(90n*SOL);},
    row=>{row.provider.raw=raw(start,'1.1');},
    row=>{row.window[0].baseAtoms=String(1000n*TOKEN);row.window[0].quoteLamports=String(SOL);},
  ]) {
    const row=cut();
    change(row);
    await assert.rejects(check(priceReviewer(config),row),/bound|depth/);
  }
});

test('original price age and pin survive repeated outages with fresh corroboration',async()=>{
  const read=priceReviewer(config);
  const current=cut();
  const pin=priceCutDigest(current);
  const result=await read(current,pin);
  result.price.usd='999'; // The receipt cannot mutate the retained evidence.
  for(const elapsed of [61,DAY-1,DAY]) {
    const cached=await check(read,outage(start+elapsed,pin));
    assert.equal(cached.price.usd,'0.1');
    assert.equal(cached.price.observedAt,start);
    assert.equal(cached.price.status,'transient-outage');
    assert.equal(cached.price.crossCheck.at,start+elapsed);
    assert.equal(cached.evidence.priceDigest,pin);
  }
  await assert.rejects(check(read,outage(start+DAY+1,pin)),/No usable/);
  const recovered=await check(read,cut(start+DAY+2));
  assert.equal(recovered.price.status,'current');
});

test('quality holds, missing mints, conflicting evidence and stale observations remove fallback',async()=>{
  for(const change of [
    row=>{row.provider.raw='{}';},
    row=>{row.provider.status='rejected';},
    row=>{row.provider.observedAt=row.at-61;},
    row=>{row.provider.observedAt=row.at+1;},
    row=>{row.provider.raw=raw(start,'0.101');},
    row=>{row.provider.raw=raw(row.at+1);},
    row=>{row.provider.raw=raw(row.at).replace('"decimals":9','"decimals":9.0000000000000001');},
    row=>{row.provider.raw=raw(row.at).replace(String(row.at),row.at+'.0000000000000001');},
    row=>{row.provider.raw=raw(row.at).replace('"decimals":9','"decimals":6,"decimals":9');},
    row=>{row.provider.raw=raw(row.at).replace('"usdPrice"',String.raw`"usd\u0050rice":1,"usdPrice"`);},
    row=>{row.provider.raw='{"'+config.mint+'":{},'+raw(row.at).slice(1);},
    row=>{row.sol.message[12]^=1;},
    row=>{row.sol.registry.data[35]^=1;},
    row=>{row.window.splice(1,1);},
    row=>{row.window[4].slot=row.window[3].slot;},
    row=>{row.window.at(-1).slot--;},
    row=>{row.window[0].baseAtoms='0';},
    row=>{row.pool=address(999);},
    row=>{row.mint=address(999);},
    row=>{row.quoteMint=address(999);},
  ]) {
    const read=priceReviewer(config), row=cut(start+1);
    const valid=await check(read,cut());
    change(row);
    await assert.rejects(check(read,row));
    await assert.rejects(check(read,outage(start+2,valid.evidence.priceDigest)),/No usable/);
  }
});

test('replaying the most recent valid block cannot clear a subsequent quality hold',async()=>{
  const read=priceReviewer(config), current=cut(), missing=cut(start+1);
  const {evidence}=await check(read,current);
  missing.provider.raw='{}';
  await assert.rejects(check(read,missing),/Missing mint/);
  const replay=cut(start+2);
  replay.provider=current.provider;
  await assert.rejects(check(read,replay),/fresh source/);
  await assert.rejects(check(read,outage(start+3,evidence.priceDigest)),/No usable/);
  const fresh=await check(read,cut(start+4));
  const result=await check(read,outage(start+5,fresh.evidence.priceDigest));
  assert.equal(result.price.observedAt,start+4);
});

test('an outage needs the original pin, matching current market and a fresh SOL signature',async()=>{
  for(const change of [
    row=>{row.provider.priorDigest='0'.repeat(64);},
    row=>{row.window.at(-1).quoteLamports=String(90n*SOL);},
    row=>{row.sol=signedOpening(start);},
  ]) {
    const read=priceReviewer(config);
    const validated=await check(read,cut());
    const row=outage(start+60,validated.evidence.priceDigest);
    change(row);
    await assert.rejects(check(read,row));
  }
});

test('the independent pin covers observations and an in-flight check owns its snapshot',async()=>{
  const read=priceReviewer(config);
  const row=cut(), pin=priceCutDigest(row);
  const reviewed=read(row,pin);
  row.window[0].quoteLamports='1';
  await assert.rejects(check(read,cut(start+1)),/previous/);
  assert.equal((await reviewed).evidence.cutDigest,pin);
  await assert.rejects(priceReviewer(config)(row,pin),/Unreviewed/);
  await assert.rejects(check(read,cut(start)),/Stale/);
});
