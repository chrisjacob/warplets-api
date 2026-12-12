// Offline inclusion only. This module needs neither a complete manifest nor
// the reviewer's private blinding material. All integers use the TSV units.
import {createHash} from 'node:crypto';
import {check,identifier,MAX_ROWS,natural} from '../format.mjs';

export const schema='10x.proposed-allocation.v1';
export const maxBytes=2400;
export const hash=(...parts)=>createHash('sha256').update(JSON.stringify([schema,...parts])).digest('hex');
export const leaf=r=>hash('row',r.index,r.nonce,r.wallet,r.committed,r.eligible,r.accepted,r.refund,r.tokens);
export const parent=(left,right)=>hash('pair',left,right);
export const commitment=(r,tree)=>hash('root',r.sale,r.cut,r.success,r.count,r.source,tree);
export function pin(s) {
  check(typeof s==='string' && /^[a-fA-F0-9]{64}$/.test(s),'Expected independent SHA-256 pin');
  return s.toLowerCase();
}
const fields=['schema','sale','cut','success','count','source','index','nonce','wallet',
  'committed','eligible','accepted','refund','tokens','siblings'];
const lower=s=>check(pin(s)===s,'Noncanonical digest');

export function encodeReceipt(row) {
  const raw=JSON.stringify(row)+'\n';
  check(Buffer.byteLength(raw)<=maxBytes,'Receipt too large');
  return raw;
}

// The caller supplies both the separately retained root and the expected
// identity. A claimed root from inside the receipt would prove nothing.
export function checkReceipt(raw,{root,sale,cut,wallet}) {
  check(typeof raw==='string'&&raw.length<=maxBytes&&Buffer.byteLength(raw)<=maxBytes,'Invalid receipt size');
  const r=JSON.parse(raw);
  check(r&&typeof r==='object'&&!Array.isArray(r)&&r.schema===schema&&
    JSON.stringify(Object.keys(r))===JSON.stringify(fields)&&encodeReceipt(r)===raw,'Noncanonical receipt');
  check(r.sale===identifier(sale)&&r.cut===identifier(cut)&&r.wallet===identifier(wallet),'Unexpected sale, cut or wallet');
  check(typeof r.success==='boolean'&&typeof r.eligible==='boolean','Invalid status');
  check(Number.isSafeInteger(r.count)&&r.count>0&&r.count<=MAX_ROWS&&
    Number.isSafeInteger(r.index)&&r.index>=0&&r.index<r.count,'Invalid receipt position');
  check(Array.isArray(r.siblings)&&r.siblings.length<=Math.ceil(Math.log2(r.count)),'Invalid path length');
  lower(r.source);
  lower(r.nonce);
  const committed=natural(r.committed),accepted=natural(r.accepted);
  const refund=natural(r.refund),tokens=natural(r.tokens);
  check(accepted+refund===committed&&tokens<=10_000_000_000_000_000n&&
    (!accepted||(r.eligible&&r.success))&&(accepted>0n||tokens===0n),'Invalid row amounts');
  let width=r.count,index=r.index,node=leaf(r),used=0;
  // Odd unpaired nodes move up unchanged. Position determines the side,
  // so the receipt cannot choose its own path or skip a required sibling.
  while(width>1) {
    if(index%2||index+1<width) {
      const sibling=r.siblings[used++];
      lower(sibling);
      node=index%2?parent(sibling,node):parent(node,sibling);
    }
    index=Math.floor(index/2);
    width=Math.ceil(width/2);
  }
  check(used===r.siblings.length&&commitment(r,node)===pin(root),'Receipt does not match the independent root');
  return Object.freeze({sale,cut,wallet,success:r.success,eligible:r.eligible,committed:r.committed,
    accepted:r.accepted,refund:r.refund,tokens:r.tokens,included:true,executable:false,
    chainVerified:false,custodyVerified:false});
}
