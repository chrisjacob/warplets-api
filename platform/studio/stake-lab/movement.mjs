// Local VM evidence only. The caller owns observation provenance, successful
// execution, chronology, full supply reconciliation and business replay rules.
import {createPublicKey,verify} from 'node:crypto';
import {signerKey,signatureBytes} from '../../security/ed25519.mjs';
import {decode58,encode58} from '../../server/base58.mjs';
import {decodeMessage,messageBytes} from '../../transactions/packets.mjs';
import {fields,requireInput as check} from '../access/validation.mjs';

export const tokenProgram='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const nativeMint='So11111111111111111111111111111111111111112';
const spki=Buffer.from('302a300506032b6570032100','hex');
const u64=(1n<<64n)-1n;

function signedTransfer({authority,mint,source,destination,amount},transaction) {
  const bytes=messageBytes(transaction);
  check(bytes[0]===1 && bytes.length>65,'Expected one transfer signature');
  const message=bytes.subarray(65);
  const signature=encode58(bytes.subarray(1,65));
  const key=createPublicKey({key:Buffer.concat([spki,signerKey(authority)]),type:'spki',format:'der'});
  check(verify(null,message,key,signatureBytes(signature)),'Invalid transfer signature');

  const decoded=decodeMessage(message);
  check(decoded.version==='legacy' && decoded.signers.length===1 &&
    decoded.accounts[0].address===authority && decoded.instructions.length===1,
    'Expected one owner-paid legacy transfer');
  // decodeMessage rejects duplicate accounts. The two writable token
  // accounts may occupy either order in the compiled key list.
  const writable=new Set([authority,source,destination]);
  const approved=new Set([...writable,mint,tokenProgram]);
  check(decoded.accounts.length===approved.size && decoded.accounts.every(a=>
    approved.has(a.address) && a.signer===(a.address===authority) && a.writable===writable.has(a.address)),
    'Unexpected transfer accounts or privileges');
  const [ix]=decoded.instructions;
  const addresses=[source,mint,destination,authority];
  check(ix.program===tokenProgram && ix.accounts.length===addresses.length &&
    ix.accounts.every((a,i)=>a.address===addresses[i]),'Unexpected transfer program or account order');
  const data=Buffer.from(ix.data,'hex');
  check(data.length===10 && data[0]===12 && data[9]===9,'Expected nine-decimal TransferChecked');
  check(data.readBigUInt64LE(1)===amount,'Amount mismatch');
  return signature;
}

// The returned bytes mask only the balance. Inactive COption payloads may
// survive revocation but no unrelated byte can change during a transfer.
export function readClassicAccount(account,address,mint,owner) {
  fields(account,['address','program','data']);
  check(account.address===address && account.program===tokenProgram,'Wrong account or program owner');
  const isMint=address===mint;
  const length=isMint?82:165;
  const {data}=account;
  check(typeof data==='string' && data.length===Math.ceil(length/3)*4,'Wrong account data length');
  const bytes=Buffer.from(data,'base64');
  check(bytes.length===length && bytes.toString('base64')===data,'Noncanonical account data');
  if (isMint) {
    check(bytes.readUInt32LE(0)===0 && bytes.readUInt32LE(46)===0,'Mint or freeze authority present');
    check(bytes[44]===9 && bytes[45]===1,'Unexpected mint precision or status');
  } else {
    check(encode58(bytes.subarray(0,32))===mint && encode58(bytes.subarray(32,64))===owner,
      'Wrong token mint or owner');
    check(bytes[108]===1 && bytes.readUInt32LE(72)===0 && bytes.readUInt32LE(109)===0 &&
      bytes.readBigUInt64LE(121)===0n && bytes.readUInt32LE(129)===0,'Unsupported token account state');
  }
  const offset=isMint?36:64;
  const amount=bytes.readBigUInt64LE(offset);
  bytes.fill(0,offset,offset+8);
  return {amount,bytes};
}

function balances({mint,source,destination,authority,recipient},cut) {
  fields(cut,['mint','source','destination']);
  return {
    mint:readClassicAccount(cut.mint,mint,mint),
    source:readClassicAccount(cut.source,source,mint,authority),
    destination:readClassicAccount(cut.destination,destination,mint,recipient),
  };
}

export function verifyTransfer(plan,observation) {
  fields(plan,['mint','authority','source','destination','recipient','amount']);
  fields(observation,['transaction','before','after']);
  const {mint,authority,source,destination,recipient,amount}=plan;
  check(typeof amount==='bigint' && amount>0n && amount<=u64,'Expected a positive u64 amount');
  const accounts=[mint,source,destination,tokenProgram];
  check(new Set(accounts).size===4 && !accounts.includes(authority) && !accounts.includes(recipient),
    'Aliased transfer account');
  for (const address of [mint,source,destination,authority,recipient]) {
    check(typeof address==='string' && address!==nativeMint && address!=='11111111111111111111111111111111',
      'Invalid transfer address');
    decode58(address,32);
  }
  const signature=signedTransfer(plan,observation.transaction);
  const before=balances(plan,observation.before),after=balances(plan,observation.after);
  for (const role of ['mint','source','destination'])
    check(before[role].bytes.equals(after[role].bytes),'Unexpected non-balance change');
  check(before.mint.amount===after.mint.amount,'Transfer changed supply');
  check(before.source.amount+before.destination.amount<=before.mint.amount,'Accounts exceed mint supply');
  check(before.source.amount-after.source.amount===amount &&
    after.destination.amount-before.destination.amount===amount,'Transfer delta mismatch');
  return signature;
}
