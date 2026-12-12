import assert from 'node:assert/strict';
import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {PROGRAM,STORAGE,registryDigest,pinRegistry} from './registry.mjs';
import {Sale} from '../sale.mjs';
import {openingReviewer} from './opening.mjs';

const opensAt = 1_800_000_000;
const timestamp = BigInt(opensAt)*1_000_000n;
const key = () => {
  const pair = generateKeyPairSync('ed25519');
  const bytes = pair.publicKey.export({type:'spki',format:'der'}).subarray(-32);
  return {bytes,sign:data=>sign(null,data,pair.privateKey)};
};
function registry(keys,at=opensAt) {
  const data = Buffer.alloc(381);
  data.set([209,117,255,185,196,175,68,9]);
  data[80] = keys.length;
  keys.forEach(([pubkey,expiry],i)=>{
    data.set(pubkey,81+i*40);
    data.writeBigInt64LE(BigInt(expiry),113+i*40);
  });
  return {owner:PROGRAM,address:STORAGE,slot:435,at,data};
}
const policy = r => ({registrySha256:registryDigest(r),opensAt,reviewAt:r.at});
function signed(signer,data) {
  const header = Buffer.alloc(102);
  header.writeUInt32LE(2182742457);
  header.set(signer.sign(data),4);
  header.set(signer.bytes,68);
  header.writeUInt16LE(data.length,100);
  return Buffer.concat([header,data]);
}

// Fixed binary layout, deliberately independent of the parser's tag dispatch.
function body() {
  const data = Buffer.alloc(60);
  data.writeUInt32LE(2479346549);
  data.writeBigUInt64LE(timestamp,4);
  data.set([3,1,6,0,0,0,7],12);
  data[19]=0;
  data.writeBigInt64LE(10_000_000_000n,20);
  data[28]=3;
  data.writeUInt16LE(5,29);
  data[31]=4;
  data.writeInt16LE(-8,32);
  data[34]=5;
  data.writeBigInt64LE(50_000_000n,35);
  data.set([9,0,0,12,1],43);
  data.writeBigUInt64LE(timestamp,48);
  data.set([13,1,0,0],56);
  return data;
}

function fixture(at=opensAt) {
  const signer = key();
  const cut = registry([[signer.bytes,at+10]],at);
  const config = policy(cut);
  const review = openingReviewer(cut,config);
  const encode = (edit=()=>{}) => {
    const data = body();
    edit(data);
    return signed(signer,data);
  };
  return {signer,cut,config,review,encode};
}

test('official test_basic Ed25519 vector authenticates but cannot stand in for SOL/USD',async()=>{
  // Pyth official Rust contract test_basic, revision ff92794, independent public test vector.
  const signer = Buffer.from('74313a6525edf99936aa1477e94c72bc5cc617b21745f5f03296f3154461f214','hex');
  const data = Buffer.from('b9011a82e5cddee2c1bd364c8c57e1c98a6a28d194afcad410ff412226c8b2ae931ff59a57147cb47c7307afc2a0a1abec4dd7e835a5b7113cf5aeac13a745c6bed6c60074313a6525edf99936aa1477e94c72bc5cc617b21745f5f03296f3154461f2141c0075d3c7931c9773f30a240600010102000000010000e1f50500000000','hex');
  const cut = registry([[signer,opensAt+10]]);
  const result = await pinRegistry(cut,registryDigest(cut),opensAt)(data);
  assert.equal(result.signatureVerified,true);
  assert.equal(result.payload.readUInt32LE(14),2);
  assert.equal(result.chainVerified,false);
  await assert.rejects(openingReviewer(cut,policy(cut))(data),/standard spot/);
});

test('exact quote produces existing immutable terms, signature scope and stable independent digests',async()=>{
  const {cut,review,encode} = fixture();
  const message = encode();
  const result = await review(message);
  assert.deepEqual(await review(message),result);
  assert.equal(result.usdMicrosPerSol,100_000_000n);
  assert.equal(result.terms.minCommit,100_000_000n);
  assert.equal(result.terms.maxCommit,100_000_000_000n);
  assert.equal(result.terms.minRaise,40_000_000_000n);
  assert.equal(result.terms.maxRaise,400_000_000_000n);
  assert.equal(result.feedId,6);
  assert.equal(result.observedUs,timestamp);
  assert.equal(result.registrySha256,registryDigest(cut));
  assert.deepEqual(Object.values(result.thresholdDriftLamports),[0n,0n,0n,0n]);
  assert.equal(result.signatureVerified,true);
  assert.equal(result.executable,false);
  assert.equal(result.chainVerified,false);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.terms));
  const inFlight = review(message);
  message.fill(0);
  cut.data.fill(0);
  assert.deepEqual(await inFlight,result);
  assert.deepEqual(await review(encode()),result);
});

test('half-microdollar rounding remains visible against exact feed precision',async()=>{
  const {review,encode} = fixture();
  const result = await review(encode(d=>d.writeBigInt64LE(10_000_000_050n,20)));
  assert.equal(result.rounded,true);
  assert.equal(result.usdMicrosPerSol,100_000_001n);
  const sale=new Sale({...result,saleId:'fixture'});
  assert.deepEqual(sale.terms.terms,result.terms);
  assert.equal(result.terms.maxRaise,40_000n*100_000_000_000_000_000n/result.mantissa);
  assert.equal(result.terms.minRaise,(4_000n*100_000_000_000_000_000n+result.mantissa-1n)/result.mantissa);
  assert.deepEqual(result.thresholdDriftLamports,
    {minCommit:0n,maxCommit:-500n,minRaise:-200n,maxRaise:-2000n});
});

test('signature verification rejects payload replacement, unpinned keys, unsupported data and extra bytes',async()=>{
  const {encode,review} = fixture();
  for (const i of [0,4,67,68,100,102,117,138,161]) {
    const message = encode();
    message[i]^=1;
    await assert.rejects(review(message));
  }
  await assert.rejects(review(signed(key(),body())),/Unknown/);
  await assert.rejects(review({parsed:{},solana:encode()}),/message size/);
  await assert.rejects(review(Buffer.concat([encode(),Buffer.from([1])])),/message size/);
  await assert.rejects(review(encode().subarray(0,161)),/envelope/);
  await assert.rejects(review(Buffer.alloc(1_000_000)),/message size/);
});

test('Storage address, owner, bytes, signer count, cut and exclusive signer expiry are pinned',async()=>{
  const {cut,signer,encode,config} = fixture();
  const make = r=>openingReviewer(r,policy(r));
  assert.throws(()=>make({...cut,address:PROGRAM}),/account/);
  assert.throws(()=>make({...cut,owner:STORAGE}),/account/);
  assert.throws(()=>make({...cut,data:cut.data.subarray(1)}),/length/);
  assert.throws(()=>openingReviewer({...cut,slot:436},config),/unpinned/i);
  assert.throws(()=>openingReviewer(cut,{...config,reviewAt:opensAt+1}),/stale/);
  assert.throws(()=>make(registry([])),/integer/);
  const single = [signer.bytes,opensAt+1];
  const other = [key().bytes,opensAt+5];
  assert.throws(()=>make(registry([single,other,other])),/integer/);
  assert.throws(()=>make(registry([single,single])),/Duplicate/);
  const expired = registry([[signer.bytes,opensAt]]);
  await assert.rejects(make(expired)(encode()),/expired/);
  const rotated = registry([other,single]);
  assert.equal((await make(rotated)(encode())).signatureVerified,true);
  rotated.data[80]=1;
  await assert.rejects(make(rotated)(encode()),/Unknown/);
  cut.data[0]^=1;
  assert.throws(()=>openingReviewer(cut,config),/unpinned/i);
  assert.throws(()=>make(cut),/discriminator/);
});

test('validly signed wrong channel, feed, exponent, property set and nonregular sessions are rejected',async()=>{
  const {encode,review} = fixture();
  for (const [i,v] of [[0,0],[12,1],[13,2],[14,7],[18,8],[28,0],[31,243],[32,247],
    [44,1],[47,0],[47,2],[57,0],[57,2],[58,1]]) {
    await assert.rejects(review(encode(d=>{d[i]=v;})));
  }
  const reordered = encode(d=>{
    const initial = Buffer.from(d.subarray(28,34));
    d.set(initial.subarray(3),28);
    d.set(initial.subarray(0,3),31);
  });
  assert.equal((await review(reordered)).feedId,6);
});

test('signed prices, confidence and publisher evidence are independently constrained',async()=>{
  const {encode,review} = fixture();
  for (const edit of [
    d=>d.writeBigInt64LE(0n,20),d=>d.writeBigInt64LE(-1n,20),
    d=>d.writeUInt16LE(4,29),d=>d.writeBigInt64LE(50_000_001n,35),
    d=>d.writeBigInt64LE(0n,35),d=>d.writeBigInt64LE(-2n,35),
  ]) await assert.rejects(review(encode(edit)));
  assert.equal((await review(encode())).confidence,50_000_000n);
});

test('the envelope clock, feed clock, chosen opening second and review clock are distinct',async()=>{
  const {review,encode,cut,config} = fixture();
  for (const t of [timestamp-200_000n,timestamp+1n]) {
    await assert.rejects(review(encode(d=>d.writeBigUInt64LE(t,4))),/opening timestamp/);
  }
  for (const t of [timestamp+1n,timestamp-30_000_001n]) {
    await assert.rejects(review(encode(d=>d.writeBigUInt64LE(t,48))),/Future or stale/);
  }
  assert.equal((await review(encode(d=>d.writeBigUInt64LE(timestamp-30_000_000n,48)))).observedAt,opensAt-30);
  const late = fixture(opensAt+30);
  assert.ok((await late.review(late.encode())).signatureVerified);
  await assert.rejects(late.review(late.encode(d=>d.writeBigUInt64LE(timestamp-1n,48))),/stale/);
  assert.throws(()=>openingReviewer(cut,{...config,opensAt:opensAt+1}),/review time/);
  assert.throws(()=>fixture(opensAt+31),/review time/);
});
