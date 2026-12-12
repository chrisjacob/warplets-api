// Only synthetic Ed25519 keys generated for the current process.
import {generateKeyPairSync,sign} from 'node:crypto';
import {PROGRAM,STORAGE,registryDigest} from './registry.mjs';

export const key = () => {
  const pair = generateKeyPairSync('ed25519');
  const bytes = pair.publicKey.export({type:'spki',format:'der'}).subarray(-32);
  return {bytes,sign:data=>sign(null,data,pair.privateKey)};
};
export function registry(keys,at) {
  const data = Buffer.alloc(381);
  data.set([209,117,255,185,196,175,68,9]);
  data[80] = keys.length;
  keys.forEach(([pubkey,expiry],i)=>{
    data.set(pubkey,81+i*40);
    data.writeBigInt64LE(BigInt(expiry),113+i*40);
  });
  return {owner:PROGRAM,address:STORAGE,slot:435,at,data};
}
export function signed(signer,data) {
  const header = Buffer.alloc(102);
  header.writeUInt32LE(2182742457);
  header.set(signer.sign(data),4);
  header.set(signer.bytes,68);
  header.writeUInt16LE(data.length,100);
  return Buffer.concat([header,data]);
}

// Fixed binary layout, deliberately independent of the parser's tag dispatch.
export function body(timestamp) {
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

export function signedOpening(opensAt) {
  const signer=key();
  const cut=registry([[signer.bytes,opensAt+60]],opensAt);
  const message=signed(signer,body(BigInt(opensAt)*1_000_000n));
  return {registry:cut,registrySha256:registryDigest(cut),message,reviewAt:opensAt};
}
