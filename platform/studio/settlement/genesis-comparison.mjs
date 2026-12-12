// Documentation-only comparison, no SDK, RPC or deployed-program evidence.
// https://www.metaplex.com/docs/smart-contracts/genesis/launch-pool
// See “Oversubscription and Pro-Rata Refund Math” and “Soft Cap and Minimum
// Quote Token Threshold Together”. Model one admitted deposit per wallet.
// Ignore fees, bonuses and penalties. The allowlist gates entry. No additional
// close-time exclusions, custom backend or pool/vesting behavior are assumed.
import {min,RESERVES,SOL,sum} from '../economics.mjs';
import {settle} from '../presale.mjs';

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
  return {basis:'documentation-only',executable:false,entries,studio,
    genesis:{success,proceeds,refund,quoteDust,allocations,tokenDenominator:success?total:1n}};
}

export function genesisExamples() {
  const bids=(...groups)=>groups.flatMap(([count,sol,eligible=true])=>
    Array.from({length:count},()=>({committed:BigInt(sol)*SOL,eligible})))
    .map((row,i)=>({...row,wallet:'w'+String(i+1).padStart(3,'0')}));
  return {
    mixed:compare(bids([10,100],[90,1])),
    rounding:compare(bids([41,10])),
    tooFew:compare(bids([39,2])),
    lostAccess:compare(bids([39,1],[1,1,false])),
    exactFloor:compare(bids([40,1])),
    belowFloor:compare(bids([39,1])),
  };
}

if (import.meta.main) {
  console.log('Synthetic documentation comparison, lamports. No fees, bonuses or penalties.');
  for (const [name,{studio,genesis}] of Object.entries(genesisExamples())) {
    console.log(name,'Studio accepted/refunded',String(studio.accepted),String(studio.refund),
      'Genesis routed/refunded/dust',String(genesis.proceeds),String(genesis.refund),String(genesis.quoteDust));
  }
}
