// Private child of compare.py. Only public VM addresses, times and amounts enter.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Sale} from '../../sale.mjs';
import {DAY, SOL} from '../../economics.mjs';

const {buyers, funds, start, end, withdrawal} =
  JSON.parse(readFileSync(0,'utf8'));
const owner=buyers.at(-1), at=end-1;
assert.equal(buyers.length,40);
assert.equal(new Set(buyers).size,40);
assert.deepEqual(funds,[...Array(39).fill(100_000_000_000),2_000_000_000]);
assert.ok([1_000_000_000,1_000_000_001].includes(withdrawal));

// Model the full event sequence. An allocation is a conditional entitlement.
// No synthetic activation or payment approval is invented to unlock the successful sale.
const saleId='boundary', read=()=>true;
const sale=new Sale({saleId,opensAt:start,observedAt:start,usdMicrosPerSol:100_000_000n});
assert.equal(sale.terms.deadline,end);
for (const [i,wallet] of buyers.entries()) sale.observe({
  saleId,at:start,kind:'deposit',eventId:'deposit'+i,wallet,amount:BigInt(funds[i]),
},read);
sale.observe({saleId,at,kind:'withdraw',eventId:'withdraw',wallet:owner,amount:BigInt(withdrawal)},read);
sale.observe({saleId,at:end,kind:'close',eventId:'close'},read);
const {current,peak,qualifying,feasible,accepted,refund,status}=sale.demand(read);
const rows=buyers.map(wallet=>{
  const {tokens,refundable,pendingRefund,claimable}=sale.balance(wallet,end+30*DAY);
  return {wallet,tokens,refundable,pendingRefund,claimable};
});
process.stdout.write(JSON.stringify({current,peak,qualifying,feasible,accepted,refund,status,rows},
  (_,value)=>typeof value==='bigint'?String(value):value));
