// Public fixture terms and addresses only. No RPC or transaction building.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DAY, SOL, RESERVES} from '../../economics.mjs';
import {entry} from '../../operators/demo.mjs';
import {FoundingRehearsal} from '../../operators/founding.mjs';

const {buyers, funds, start, target}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(buyers.length,40);
assert.equal(new Set(buyers).size,40);
const saleId='founding', publishedAt=start-DAY;
const sale=new FoundingRehearsal({
  saleId,opensAt:start,publishedAt,noticeAt:target,noticeEvidence:'local-day-three',
  usdMicrosPerSol:100_000_000n,observedAt:start,
});
let next=0;
const post=(at,kind,data)=>sale.observe({
  at,kind,saleId,eventId:'fixture'+next++,expectedVersion:sale.version,...data,
});
try {
  assert.equal(sale.terms.target,target);
  assert.equal(sale.terms.deadline,start+366*DAY); // November 2023 through leap day 2024
  post(publishedAt,'import',{entries:buyers.map(entry)});
  buyers.forEach((wallet,i)=>post(start,'deposit',{slot:1,wallet,amount:BigInt(funds[i])}));
  assert.equal(sale.demand().qualifying,40);
  assert.throws(()=>post(target-1,'close',{slot:2}),/published/);
  const receipt=post(target,'close',{slot:3});
  assert.equal(receipt.sale.status,'awaiting-pool');
  const {accepted,refund,allocations}=sale.privateSettlement();
  assert.equal(accepted,400n*SOL);
  assert.equal(refund,SOL/100n);
  assert.equal(allocations.length,40);
  for(const row of allocations) {
    assert.ok(row.eligible);
    assert.equal(row.tokens,RESERVES.presale/40n);
    assert.equal(row.refund,row.wallet===buyers[0]?refund:0n);
  }
  assert.throws(()=>post(target+1,'withdraw',{wallet:buyers[0],amount:refund}),/Sale closed/);
  process.stdout.write(JSON.stringify({accepted:String(accepted),refund:String(refund),
    status:receipt.sale.status,deadline:sale.terms.deadline}));
} finally {sale.dispose();}
