// Local synthetic rehearsal only. No network, wallet adapter or signing.
// Receipts are private. Never pass the wallet or review seed on the command line.
import {randomBytes} from 'node:crypto';
import {lstat,mkdir,open} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {check,identifier} from '../format.mjs';
import {chunks,withManifest} from '../resume/files.mjs';
import {maxBytes,checkReceipt} from './check.mjs';
import {reviewBatch,reviewReceipt,maxBatch} from './review.mjs';

const directory=new URL('../../../.local/receipts/',import.meta.url);
const name=value=>{
  check(typeof value==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(value),'Use short private file labels');
  return value;
};

async function small(path,limit) {
  const before=await lstat(path);
  check(before.isFile()&&before.nlink===1&&before.size>0&&before.size<=limit,'Invalid private input');
  const file=await open(path,'r');
  try {
    const bytes=Buffer.alloc(limit+1);
    let n=0;
    while(n<bytes.length) {
      const {bytesRead}=await file.read(bytes,n,bytes.length-n,n);
      if(!bytesRead)break;
      n+=bytesRead;
    }
    check(n===before.size,'Private input changed');
    return bytes.subarray(0,n);
  } finally {await file.close();}
}
async function save(path,bytes) {
  const file=await open(path,'wx',0o600);
  try {await file.writeFile(bytes);await file.sync();}
  finally {await file.close();}
}
async function walletInput(input,batch=false) {
  let text='';
  for await(const chunk of input) {
    check(chunk.length<=66*(batch?maxBatch:1)-text.length,'Unexpected input length');
    text+=Buffer.from(chunk).toString('latin1');
  }
  const value=text.replace(/\r?\n$/,'');
  return batch?value.split(/\r?\n/).map(identifier):identifier(value);
}

export async function run(args,input,dir=directory) {
  const [action,label]=args;
  if(action==='check') {
    // check <receipt-file> <independent-root> <sale> <cut>
    check(args.length===5,'Expected file, root, sale and cut');
    const [,,root,sale,cut]=args;
    const wallet=await walletInput(input);
    const row=checkReceipt((await small(label,maxBytes)).toString('latin1'),
      {root,sale,cut,wallet});
    const {success,eligible,committed,accepted,refund,tokens}=row;
    return {included:true,success,eligible,committed,accepted,refund,tokens,
      executable:false,chainVerified:false,custodyVerified:false};
  }
  const [,,manifest,ledgerSha256,manifestSha256,root,output]=args;
  const batch=action==='batch',start=action==='begin',issue=action==='issue'||batch;
  check((issue&&args.length===7)||((start||action==='recompute')&&args.length===5),'Unknown command');
  const seedFile=new URL('blind-'+name(label)+'.bin',dir);
  const destination=issue?new URL(batch?'batch-'+name(output)+'/':'receipt-'+name(output)+'.json',dir):null;
  if(start)await mkdir(dir,{recursive:true,mode:0o700});
  check((await lstat(dir)).isDirectory(),'Expected a private review directory');
  const wallet=issue?await walletInput(input,batch):undefined;
  const seed=start?randomBytes(32):await small(seedFile,32);
  try {
    const pins={ledgerSha256,manifestSha256,seed,root};
    const result=await withManifest(manifest,file=>batch?reviewBatch(chunks(file),pins,wallet):
      reviewReceipt(chunks(file),{...pins,wallet}));
    if(batch) {
      // Validate every requested row before creating any output. A failed disk
      // write leaves an incomplete directory. Never reuse or publish it.
      await mkdir(destination,{mode:0o700});
      let bytes=0;
      for(const [i,raw] of result.entries()) {
        await save(new URL('receipt-'+String(i+1).padStart(3,'0')+'.json',destination),raw);
        bytes+=Buffer.byteLength(raw);
      }
      const summary={count:result.length,receiptBytes:bytes,executable:false};
      await save(new URL('complete.json',destination),JSON.stringify(summary)+'\n');
      return summary;
    }
    if(start)await save(seedFile,seed);
    if(!issue)return result;
    await save(destination,result);
    return {receiptBytes:Buffer.byteLength(result),executable:false};
  } finally {seed.fill(0);}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {console.log(JSON.stringify(await run(process.argv.slice(2),process.stdin)));}
  catch {
    // Parsing and filesystem errors may carry private paths or receipt text.
    console.error('Private review failed. Check inputs, independent pins and unused output labels. See the local receipt guide.');
    process.exitCode=1;
  }
}
