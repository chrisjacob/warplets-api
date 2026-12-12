// Offline signatures alone cannot prove that a transfer landed or when.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {encode58} from '../../server/base58.mjs';
import {decodeMessage} from '../../transactions/packets.mjs';
import {digest,fields,integer} from '../access/validation.mjs';
import {requireTime,requireAmount} from '../economics.mjs';

const web3=createRequire(new URL('../meteora/package.json',import.meta.url))('@solana/web3.js');
const {SystemInstruction,Transaction}=web3;

export function movement(packet,from,to,payer,amount,seen) {
  assert.ok(typeof packet==='string' && packet.length<=1644);
  const wire=Buffer.from(packet,'base64');
  assert.ok(wire.length<=1232 && wire.toString('base64')===packet,'Invalid wire');
  const tx=Transaction.from(wire);
  assert.ok(tx.serialize().equals(wire) && tx.verifySignatures(),'Invalid signature');
  assert.equal(tx.instructions.length,1,'Unexpected transaction contents');
  assert.equal(tx.feePayer.toBase58(),payer,'Wrong payer');
  const signed=tx.signatures.map(s=>s.publicKey.toBase58()).sort();
  assert.deepEqual(signed,[...new Set([payer,from])].sort(),'Unexpected signers');
  const instruction=tx.instructions[0];
  assert.equal(instruction.keys.length,2);
  assert.equal(instruction.data.length,12);
  const transfer=SystemInstruction.decodeTransfer(instruction);
  assert.equal(transfer.fromPubkey.toBase58(),from,'Wrong source');
  assert.equal(transfer.toPubkey.toBase58(),to,'Wrong destination');
  assert.equal(transfer.lamports,amount,'Wrong amount');
  // Check the original wire's complete account set and effective privileges.
  // The buyer also signs as payer on a pre-close withdrawal.
  assert.notEqual(from,to,'Self transfer');
  const decoded=decodeMessage(wire.subarray(1+64*tx.signatures.length));
  assert.equal(decoded.version,'legacy');
  const keys=new Set([from,to,payer]);
  assert.equal(decoded.accounts.length,keys.size+1,'Unexpected accounts');
  for (const {address,signer,writable} of decoded.accounts) {
    if (!keys.has(address)) assert.equal(address,'11111111111111111111111111111111');
    assert.equal(writable,keys.has(address),'Unexpected write permission');
    assert.equal(signer,address===from || address===payer,'Unexpected signer privilege');
  }
  const signature=encode58(tx.signature);
  assert.ok(!seen.has(signature),'Duplicate transfer');
  seen.add(signature);
  return signature;
}

// The VM retains the ordered signature pin at execution, separately from the
// packet stream. The reviewed events supply the expected amounts and parties.
export function movementBatch(events,observed,{escrow,sponsor,pin},seen) {
  assert.ok(Array.isArray(observed) && observed.length===events.length,'Missing or extra transfer');
  const pending=new Set(seen);
  const capture=events.map(({kind,wallet,amount,at,slot},i)=>{
    assert.ok(['deposit','withdraw','refund'].includes(kind),'Unexpected transfer type');
    assert.ok(wallet!==sponsor && wallet!==escrow && sponsor!==escrow,'Overlapping authorities');
    fields(observed[i],['at','slot','packet']);
    assert.equal(observed[i].at,requireTime(at),'Wrong transfer time');
    assert.equal(observed[i].slot,integer(slot,1),'Wrong transfer slot');
    const [from,to]=kind==='deposit'?[wallet,escrow]:[escrow,wallet];
    const payer=kind==='refund'?sponsor:wallet;
    const signature=movement(observed[i].packet,from,to,payer,requireAmount(amount,true),pending);
    return [slot,at,signature];
  });
  assert.equal(digest(['10x.vm.movements.v1',capture]),pin,'Transfer evidence mismatch');
  const signatures=capture.map(row=>row[2]);
  for (const signature of signatures) seen.add(signature);
  return signatures;
}
