import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {movement,movementBatch} from './movement.mjs';
import {digest} from '../access/validation.mjs';
import {encode58} from '../../server/base58.mjs';

const {Transaction,SystemProgram,Keypair}=createRequire(new URL('../meteora/package.json',import.meta.url))('@solana/web3.js');
const key=()=>Keypair.generate();
const name=k=>k.publicKey.toBase58();
const [source,destination,sponsor]=[key(),key(),key()];
const from=name(source),to=name(destination),payer=name(sponsor);
const amount=100_000_000_000n;

function wire({extra=false,refund=false}={}) {
  const ix=SystemProgram.transfer({fromPubkey:source.publicKey,toPubkey:destination.publicKey,lamports:amount});
  const tx=new Transaction({feePayer:refund?sponsor.publicKey:source.publicKey,recentBlockhash:name(key())}).add(ix);
  if(extra)tx.add(ix);
  tx.sign(...(refund?[source,sponsor]:[source]));
  return tx.serialize().toString('base64');
}

test('single signed deposits and sponsor-paid refunds each bind sender, recipient, payer and exact integer amount',()=>{
  const seen=new Set(), deposit=wire(), refund=wire({refund:true});
  assert.ok(movement(deposit,from,to,from,amount,seen));
  assert.ok(movement(refund,from,to,payer,amount,seen));
  assert.equal(seen.size,2);
  assert.throws(()=>movement(deposit,from,to,from,amount,seen),/Duplicate/);
  assert.throws(()=>movement(refund,from,to,from,amount,seen),/payer/);
  assert.throws(()=>movement(refund,from,payer,payer,amount,seen),/destination/);
  assert.throws(()=>movement(refund,to,from,payer,amount,seen),/signers/);
  assert.throws(()=>movement(refund,from,to,payer,amount-1n,seen),/amount/);
  assert.equal(seen.size,2);
});

test('changed signatures, malformed encoding and additional instructions cannot enter a reviewed book',()=>{
  const seen=new Set(), original=wire(), signature=Buffer.from(original,'base64');
  signature[1]^=1;
  for(const bytes of [signature.toString('base64'),original+' ',wire({extra:true}),'x'.repeat(1650)])
    assert.throws(()=>movement(bytes,from,to,from,amount,seen));
  assert.equal(seen.size,0);
});

function observed(sender,recipient,feePayer,slot,units=amount) {
  const tx=new Transaction({feePayer:feePayer.publicKey,recentBlockhash:name(key())})
    .add(SystemProgram.transfer({fromPubkey:sender.publicKey,toPubkey:recipient.publicKey,lamports:units}));
  tx.sign(...new Set([sender,feePayer]));
  return {slot,at:slot+100,packet:tx.serialize().toString('base64')};
}
const pin=rows=>digest(['10x.vm.movements.v1',rows.map(({slot,at,packet})=>
  [slot,at,encode58(Transaction.from(Buffer.from(packet,'base64')).signature)])]);

test('a reviewed transfer sequence needs exact VM signatures, order, slots, counts and parties',()=>{
  const second=key();
  const rows=[observed(source,destination,source,1),observed(second,destination,second,1),
    observed(destination,source,source,2,1n),observed(destination,source,sponsor,3,amount-1n)];
  const events=rows.map(({slot,at},i)=>({slot,at,kind:['deposit','deposit','withdraw','refund'][i],
    wallet:i===1?name(second):from,amount:[amount,amount,1n,amount-1n][i]}));
  const expected={escrow:to,sponsor:payer,pin:pin(rows)},seen=new Set();
  const replace=(i,row)=>rows.map((item,j)=>i===j?row:item);
  for(const bad of [rows.slice(1),[...rows,rows[0]],[rows[1],rows[0],...rows.slice(2)],
    replace(2,{...rows[2],at:105}),replace(2,{...rows[2],slot:1}),replace(2,observed(destination,source,sponsor,2,1n)),
    replace(3,observed(destination,second,sponsor,3,amount-1n)),replace(3,observed(destination,source,sponsor,3,amount))]) {
    assert.throws(()=>movementBatch(events,bad,{...expected,pin:pin(bad)},seen));
    assert.equal(seen.size,0);
  }
  const fresh=replace(0,observed(source,destination,source,1));
  assert.throws(()=>movementBatch(events,fresh,expected,seen),/evidence mismatch/);
  assert.equal(seen.size,0);
  assert.equal(movementBatch(events,rows,expected,seen).length,4);
  assert.equal(seen.size,4);
  assert.throws(()=>movementBatch(events,rows,expected,seen),/Duplicate/);
});

test('a second payment cannot reuse a signature inside one batch',()=>{
  const row=observed(destination,source,sponsor,2);
  const event={slot:2,at:102,kind:'refund',wallet:from,amount};
  const seen=new Set();
  assert.throws(()=>movementBatch([event,event],[row,row],{escrow:to,sponsor:payer,pin:pin([row,row])},seen),/Duplicate/);
  assert.equal(seen.size,0);
});
