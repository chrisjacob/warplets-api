// Documentation-only comparison, no SDK, RPC or deployed-program evidence.
// https://www.metaplex.com/docs/smart-contracts/genesis/launch-pool
// See “Oversubscription and Pro-Rata Refund Math” and “Soft Cap and Minimum
// Quote Token Threshold Together”. Model one admitted deposit per wallet.
// Ignore fees, bonuses and penalties. The allowlist gates entry. No additional
// close-time exclusions, custom backend or pool/vesting behavior are assumed.
// Give withdrawals full credit at face value before computing the net book.
import {min,RESERVES,SOL,sum} from '../economics.mjs';
import {settle,TOKEN_CAP} from '../presale.mjs';
import {books} from './cases.mjs';

// At synthetic USD 100/SOL, set the SDK-level bucket floor and soft cap to
// 40 and 400 SOL respectively. This is not the managed launch API.
function compare(entries) {
  const studio=settle(entries,{usdMicrosPerSol:100_000_000n,observedAt:0});
  const total=sum(entries.map(row=>row.committed));
  const success=total>=40n*SOL;
  const proceeds=success?min(total,400n*SOL):0n;
  const allocations=entries.map(({wallet,committed})=>{
    const filled=success?(committed*proceeds+total-1n)/total:0n;
    // Keep the ideal token share rational. Do not infer token atom rounding
    // from the separate documented rule for quote refunds.
    const tokenNumerator=success?committed*RESERVES.presale:0n;
    return {wallet,filled,refund:committed-filled,tokenNumerator};
  });
  const refund=sum(allocations.map(row=>row.refund));
  // Ceiling dust stays in the bucket, separate from routed sale proceeds.
  const quoteDust=total-proceeds-refund;
  const quoteDifferences=allocations.filter((row,i)=>row.filled!==studio.allocations[i].accepted ||
    row.refund!==studio.allocations[i].refund).length;
  const overCap=allocations.filter(row=>row.tokenNumerator>TOKEN_CAP*total).length;
  return {basis:'documentation-only',executable:false,entries,studio,quoteDifferences,overCap,
    genesis:{success,proceeds,refund,quoteDust,allocations,tokenDenominator:success?total:1n}};
}

export function genesisExamples() {
  return Object.fromEntries(books().map(([name,entries])=>[name,compare(entries)]));
}

// Best possible case for a single bucket: allow the operator to choose a
// different effective cap after seeing this successful book. For a deposit d,
// target a and total T, ceil(d*C/T) = a iff (a-1)*T < d*C <= a*T.
// Even the unconstrained per-book intersection can be empty. Failed books
// instead depend on the threshold and are checked separately.
export function matchingQuoteCaps({studio}) {
  if(!studio.success)throw Error('Expected a successful reference book');
  let low=1n,high=studio.funded;
  for(const {committed:d,accepted:a} of studio.allocations) {
    if(!d)continue;
    const first=a===0n?0n:(a-1n)*studio.funded/d+1n;
    if(first>low)low=first;
    high=min(high,a*studio.funded/d);
  }
  return low>high?null:{low,high};
}

if (import.meta.main) {
  console.log('Synthetic documentation comparison, lamports. No fees, bonuses or penalties.');
  for (const [name,{studio,genesis,quoteDifferences,overCap}] of Object.entries(genesisExamples())) {
    console.log(name,'Studio accepted/refunded',String(studio.accepted),String(studio.refund),
      'Genesis routed/refunded/dust',String(genesis.proceeds),String(genesis.refund),String(genesis.quoteDust),
      'quote differences',quoteDifferences,'ideal weights over cap',overCap,
      'matching effective cap',studio.success?matchingQuoteCaps({studio}):'requires failure');
  }
}
