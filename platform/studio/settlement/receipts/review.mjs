// Private reviewer. One complete arithmetic verification per requested row.
// No wallet index or full tree is retained. Never publish the blinding seed.
import {createHmac} from 'node:crypto';
import {check,identifier} from '../format.mjs';
import {allocationWitness,projectManifest} from '../verify.mjs';
import {schema,pin,leaf,parent,hash,commitment,encodeReceipt,checkReceipt} from './check.mjs';

export async function reviewReceipt(buffers,{ledgerSha256,manifestSha256,seed,wallet,root}) {
  const ledger=pin(ledgerSha256),manifest=pin(manifestSha256);
  check(Buffer.isBuffer(seed)&&seed.length===32,'Expected 32 bytes of private review randomness');
  if(wallet!==undefined) {
    identifier(wallet);
    root=pin(root);
  } else check(root===undefined,'Expected a wallet');
  const privateSeed=Buffer.from(seed);
  try {
    return await build(buffers,{ledger,manifest,wallet,root},privateSeed);
  } finally {privateSeed.fill(0);}
}

async function build(buffers,{ledger,manifest,wallet,root},privateSeed) {
  const blind=(label,index)=>createHmac('sha256',privateSeed)
    .update(JSON.stringify([schema,label,ledger,manifest,index])).digest('hex');
  let witness,selected,count=0;
  const frontier=[],siblings=[];
  function merge(left,right) {
    if(left.chosen)siblings.push(right.digest);
    if(right.chosen)siblings.push(left.digest);
    return {digest:parent(left.digest,right.digest),chosen:left.chosen||right.chosen};
  }
  const digests=await projectManifest(buffers,ledger,(fields,first)=>{
    if(first) {witness=allocationWitness(fields);return;}
    witness.add(fields);
    const [address,committed,eligible,accepted,refund,tokens]=fields;
    const index=count++;
    const row={index,nonce:blind('nonce',index),wallet:address,committed,
      eligible:eligible==='1',accepted,refund,tokens};
    const chosen=address===wallet;
    if(chosen)selected=row;
    let node={digest:leaf(row),chosen},height=0;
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
  if(wallet===undefined)return Object.freeze({sale,cut,success,count,root:actual,executable:false});
  check(actual===root,'Review root changed');
  check(selected,'No allocation row for the supplied wallet');
  const raw=encodeReceipt({...context,...selected,siblings});
  checkReceipt(raw,{root,sale,cut,wallet});
  return raw;
}
