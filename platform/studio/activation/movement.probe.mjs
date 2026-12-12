import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {movement} from './bridge.mjs';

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
