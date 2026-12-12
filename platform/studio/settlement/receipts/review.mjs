// Private reviewer. One complete arithmetic verification per request.
// No wallet index or full tree is retained. Never publish the blinding seed.
import {createHmac} from 'node:crypto';
import {check,identifier} from '../format.mjs';
import {allocationWitness,projectManifest} from '../verify.mjs';
import {schema,pin,leaf,parent,hash,commitment,encodeReceipt,checkReceipt} from './check.mjs';

export const maxBatch=128;
export async function reviewReceipt(buffers,{wallet,...pins}) {
  const result=await reviewBatch(buffers,pins,wallet===undefined?undefined:[wallet]);
  return wallet===undefined?result:result[0];
}

// An explicit private request can share one full review across up to 128
// wallet labels. Keep only the selected rows and their paths, in input order.
export async function reviewBatch(buffers,{ledgerSha256,manifestSha256,seed,root},wallets) {
  const ledger=pin(ledgerSha256),manifest=pin(manifestSha256);
  check(Buffer.isBuffer(seed)&&seed.length===32,'Expected 32 bytes of private review randomness');
  const selected=new Map();
  if(wallets!==undefined) {
    check(Array.isArray(wallets)&&wallets.length>0&&wallets.length<=maxBatch,'Invalid batch size');
    for(const wallet of wallets) {
      identifier(wallet);
      check(!selected.has(wallet),'Duplicate request');
      selected.set(wallet,{siblings:[]});
    }
    root=pin(root);
  } else check(root===undefined,'Expected a wallet');
  const privateSeed=Buffer.from(seed);
  try {
    return await build(buffers,{ledger,manifest,selected,root},privateSeed);
  } finally {privateSeed.fill(0);}
}

async function build(buffers,{ledger,manifest,selected,root},privateSeed) {
  const blind=(label,index)=>createHmac('sha256',privateSeed)
    .update(JSON.stringify([schema,label,ledger,manifest,index])).digest('hex');
  let witness,count=0;
  const frontier=[];
  function merge(left,right) {
    if(left.chosen)for(const target of left.chosen)target.siblings.push(right.digest);
    if(right.chosen)for(const target of right.chosen)target.siblings.push(left.digest);
    const chosen=left.chosen&&right.chosen?left.chosen.concat(right.chosen):left.chosen||right.chosen;
    return {digest:parent(left.digest,right.digest),chosen};
  }
  const digests=await projectManifest(buffers,ledger,(fields,first)=>{
    if(first) {witness=allocationWitness(fields);return;}
    witness.add(fields);
    const [address,committed,eligible,accepted,refund,tokens]=fields;
    const index=count++;
    const row={index,nonce:blind('nonce',index),wallet:address,committed,
      eligible:eligible==='1',accepted,refund,tokens};
    const target=selected.get(address);
    if(target)target.row=row;
    let node={digest:leaf(row),chosen:target?[target]:null},height=0;
    while(frontier[height]) {
      node=merge(frontier[height],node);
      frontier[height++]=undefined;
    }
    frontier[height]=node;
  });
  const report=witness.finish();
  check(digests.manifestSha256===manifest&&report.count===count,'Unexpected manifest');
  // Fold the rightmost short subtree into larger left subtrees.
  let tree;
  for(const part of frontier) if(part)tree=tree?merge(part,tree):part;
  const {sale,cut,success}=report;
  const context={schema,sale,cut,success,count,source:blind('source',count)};
  const actual=commitment(context,tree?.digest??hash('empty'));
  if(!selected.size)return Object.freeze({sale,cut,success,count,root:actual,executable:false});
  check(actual===root,'Review root changed');
  return Array.from(selected,([wallet,{row,siblings}])=>{
    check(row,'No allocation row for the supplied wallet');
    const raw=encodeReceipt({...context,...row,siblings});
    checkReceipt(raw,{root,sale,cut,wallet});
    return raw;
  });
}
