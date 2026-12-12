import assert from 'node:assert/strict';
import test from 'node:test';
import {crc32,deflateSync,inflateSync} from 'node:zlib';
import {sha256Sync} from '../../security/node-crypto.mjs';
import {requestPin} from './captures.mjs';
import {checkedPng,fixturePng} from './image.mjs';
import {MINI,responsesRequest} from './review.mjs';

// Fixed RGB8 fixture with a single unfiltered row and level-zero zlib stream.
const sample=Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de'+
  '0000000f494441547801010400fbff00070707002e0016b9c257b70000000049454e44ae426082','hex');
const header=sample.subarray(16,29);
const stream=sample.subarray(41,-16);
const job=images=>({jobId:'example',model:MINI,prompt:'fixture',
  untrusted:{platform:'x',meme:'one',text:'sample',organicBps:0,images}});

function part(name,body) {
  const payload=Buffer.concat([Buffer.from(name),body]);
  const length=Buffer.alloc(4),crc=Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  crc.writeUInt32BE(crc32(payload));
  return Buffer.concat([length,payload,crc]);
}
function envelope({ihdr=header,idat=stream,before=[],after=[]}={}) {
  return Buffer.concat([sample.subarray(0,8),part('IHDR',ihdr),...before,part('IDAT',idat),
    ...after,part('IEND',Buffer.alloc(0))]);
}
// Recompute even the outer SHA-256 so the envelope itself has to fail.
function reject(bytes,reason=/image/i) {
  const hash=sha256Sync(bytes);
  assert.throws(()=>requestPin(job([hash]),new Map([[hash,bytes]])),reason);
}

test('synthetic RGB evidence is deterministic and the exact captured view reaches the offline request',()=>{
  assert.deepEqual(fixturePng(1,1,Uint8Array.of(7,7,7)),sample);
  assert.deepEqual(envelope(),sample);
  const hash=sha256Sync(sample);
  const backing=Buffer.concat([Buffer.of(1),sample,Buffer.of(2)]);
  const view=new Uint8Array(backing.buffer,backing.byteOffset+1,sample.length);
  const accepted=checkedPng(view,hash);
  const request=responsesRequest(job([hash]),new Map([[hash,view]]));
  view.fill(0);
  assert.deepEqual(accepted,sample);
  assert.deepEqual(request.input[0].content[1],{type:'input_image',detail:'low',
    image_url:'data:image/png;base64,'+sample.toString('base64')});
  assert.deepEqual(request.tools,[]);
  assert.equal(request.store,false);
  const rows=fixturePng(1,2,Uint8Array.of(1,2,3,4,5,6));
  assert.deepEqual(inflateSync(rows.subarray(41,-16)),Buffer.of(0,1,2,3,0,4,5,6));
});

test('sides, pixel area, RGB length, encoded byte cap and number of unique captures are bounded',()=>{
  for (const [w,h] of [[1024,256],[256,1024]]) {
    const image=fixturePng(w,h,Buffer.alloc(w*h*3));
    assert.ok(image.length<=1_048_576);
    assert.deepEqual(checkedPng(image,sha256Sync(image)),image);
  }
  for(const [w,h] of [[0,1],[1,0],[1025,1],[1,1025],[513,512],[0xffffffff,0xffffffff]]) {
    const ihdr=Buffer.from(header);
    ihdr.writeUInt32BE(w);
    ihdr.writeUInt32BE(h,4);
    reject(envelope({ihdr}),/dimensions/);
    assert.throws(()=>fixturePng(w,h,Buffer.alloc(0)),/dimensions/);
  }
  for(const bad of [1.5,'1',NaN,-1]) assert.throws(()=>fixturePng(bad,1,Buffer.alloc(3)),/dimensions/);
  for(const bad of [[1,2,3],Buffer.alloc(2),Buffer.alloc(4)]) assert.throws(()=>fixturePng(1,1,bad),/pixels/);
  reject(Buffer.alloc(1_048_577),/oversized/);
  const captures=Array.from({length:5},(_,i)=>fixturePng(1,1,Buffer.alloc(3,i)));
  const hashes=captures.map(sha256Sync),blobs=new Map(hashes.map((hash,i)=>[hash,captures[i]]));
  assert.equal(responsesRequest(job(hashes.slice(0,4)),blobs).input[0].content.length,5);
  assert.throws(()=>responsesRequest(job(hashes),blobs),/batch/);
  assert.throws(()=>responsesRequest(job([hashes[0],hashes[0]]),blobs),/unique/);
  assert.throws(()=>responsesRequest(job(Array(1)),blobs),/hashes/);
  assert.throws(()=>responsesRequest(job([hashes[0]]),new Map([[hashes[0],captures[1]]])),/mismatched/);
});

test('headers, truncation, corrupt chunk lengths and checksums, foreign envelopes and trailers fail',()=>{
  for(let n=0;n<sample.length;n++) reject(sample.subarray(0,n));
  for(const hex of ['ffd8ff','ffd8ffe000104a46494600ffd9','474946383961','52494646']) reject(Buffer.from(hex,'hex'));
  for(const at of [0,8,12,29,33,37,56,60,64,68]) {
    const bad=Buffer.from(sample);
    bad[at]^=0x80;
    reject(bad);
  }
  reject(Buffer.concat([sample,sample]),/Trailing/);
  reject(Buffer.concat([sample,Buffer.from('PK')]),/Trailing/);
  reject(envelope({idat:Buffer.alloc(0)}));
});

test('non-RGB, interlace, metadata, animation, extra and reordered chunks stay on hold',()=>{
  for(const [offset,value] of [[8,16],[9,0],[9,3],[9,6],[10,1],[11,1],[12,1]]) {
    const ihdr=Buffer.from(header);
    ihdr[offset]=value;
    reject(envelope({ihdr}),/profile/);
  }
  for(const kind of ['tEXt','iTXt','eXIf','acTL','fcTL','fdAT','iCCP','PLTE','IDAT','IHDR','IEND']) {
    const extra=part(kind,Buffer.of(1,2,3));
    reject(envelope({before:[extra]}),/chunk/);
    reject(envelope({after:[extra]}),/chunk/);
  }
  reject(Buffer.concat([sample.subarray(0,8),part('IDAT',stream),part('IHDR',header),sample.subarray(-12)]));
});

test('valid PNG CRCs cannot mask broken zlib, unexpected filters, expansion or hidden suffixes',()=>{
  const rows=Buffer.of(0,7,7,7);
  const packed=data=>deflateSync(data,{level:0});
  reject(envelope({idat:stream.subarray(0,-1)}),/stream/);
  const corrupt=Buffer.from(stream);
  corrupt[corrupt.length-1]^=1;
  reject(envelope({idat:corrupt}),/stream/);
  reject(envelope({idat:packed(rows.subarray(1))}),/row count/);
  reject(envelope({idat:packed(Buffer.of(1,7,7,7))}),/filter/);
  reject(envelope({idat:deflateSync(Buffer.alloc(1_048_576))}),/oversized/);
  reject(envelope({idat:deflateSync(rows,{level:9})}),/Noncanonical/);
  reject(envelope({idat:Buffer.concat([stream,stream])}),/Noncanonical/);
  reject(envelope({idat:Buffer.concat([stream,Buffer.from('PK')])}),/Noncanonical/);
});
