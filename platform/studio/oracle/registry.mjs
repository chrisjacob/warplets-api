// Offline trust input. A digest authenticates a particular fixture against an
// independent pin. It cannot establish network identity or chain finality.
import {canonicalJson, utf8} from '../../security/canonical.mjs';
import {createNodeCrypto, sha256Sync} from '../../security/node-crypto.mjs';
import {signerKey} from '../../security/ed25519.mjs';
import {encode58} from '../../server/base58.mjs';
import {fields, integer, requireInput as check} from '../access/validation.mjs';
import {requireTime} from '../economics.mjs';

export const PROGRAM = 'pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt';
export const STORAGE = '3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL';
const DISCRIMINATOR = Buffer.from([209,117,255,185,196,175,68,9]);
const SOLANA_MAGIC = 2182742457;
const crypto = createNodeCrypto();

function snapshot(input) {
  fields(input,['owner','address','slot','at','data']);
  const {owner,address,slot,at,data} = input;
  check(owner === PROGRAM && address === STORAGE, 'Unexpected registry account.');
  integer(slot,1);
  requireTime(at);
  check(data instanceof Uint8Array && data.length === 381, 'Invalid Storage length.');
  const bytes = Buffer.from(data);
  const digest = sha256Sync(utf8(canonicalJson(['10x.offline.pyth-pro.storage.v1',
    owner,address,slot,at,bytes.toString('hex')])));
  return {bytes,slot,at,digest};
}

export const registryDigest = input => snapshot(input).digest;

function ed25519Signers(bytes) {
  // Anchor discriminator + 2 pubkeys + fee(u64) + count(u8). Five Ed25519
  // slots are reserved. Only the first count are trusted, currently at most two.
  check(bytes.subarray(0,8).equals(DISCRIMINATOR), 'Wrong Storage discriminator.');
  const count = integer(bytes[80],1,2);
  integer(bytes[281],0,2); // ECDSA count. No ECDSA signer is used in this path.
  const signers = new Map();
  for (let i=0;i<count;i++) {
    const offset = 81+40*i;
    const key = encode58(bytes.subarray(offset,offset+32));
    signerKey(key);
    check(!signers.has(key), 'Duplicate trusted signer.');
    signers.set(key,bytes.readBigInt64LE(offset+32));
  }
  return signers;
}

export function pinRegistry(input, expectedDigest, reviewAt) {
  const {bytes,slot,at,digest} = snapshot(input);
  check(at === requireTime(reviewAt) && digest === expectedDigest, 'Unpinned or stale registry cut.');
  const signers = ed25519Signers(bytes);
  return async function authenticate(message) {
    // Only the 102-byte Solana envelope and at most one 60-byte spot record.
    check(message instanceof Uint8Array && message.length > 102 && message.length <= 162,
      'Unsupported signed message size.');
    const copy = Buffer.from(message);
    check(copy.readUInt32LE(0) === SOLANA_MAGIC && copy.readUInt16LE(100) === copy.length-102,
      'Invalid Solana envelope.');
    const signer = encode58(copy.subarray(68,100));
    const expires = signers.get(signer);
    check(expires !== undefined && expires > BigInt(at), 'Unknown or expired signer.');
    const payload = copy.subarray(102);
    const ok = await crypto.verifyEd25519({publicKey:signer,
      signature:encode58(copy.subarray(4,68)),message:payload});
    check(ok, 'Invalid Ed25519 signature.');
    return {payload, signer, registrySha256:digest, registrySlot:slot, reviewAt:at,
      envelopeSha256:sha256Sync(copy), signatureVerified:true, chainVerified:false, executable:false};
  };
}
