// Untrusted offline proposer. The verifier must reconstruct every share from
// the frozen wallet records before it can rely on these five fields.
const DIVISOR=40n;
const SALE=400_000_000n*1_000_000_000n;
const min=(a,b)=>a<b?a:b;

function maximum(bids,ceiling) {
  function capacity(q) {
    let total=0n;
    for(const bid of bids)total+=min(bid.units,q);
    return total;
  }
  // For positive q, capacity(q)/q never increases. Find the last feasible
  // integer cap, then fill the rest of that bucket (at most 39 lamports).
  let lo=0n, hi=ceiling/DIVISOR;
  while(lo<hi) {
    const mid=(lo+hi+1n)/2n;
    if(capacity(mid)>=DIVISOR*mid)lo=mid;
    else hi=mid-1n;
  }
  return min(ceiling,min(capacity(lo),DIVISOR*(lo+1n)-1n));
}

// All parts use the same denominator. Mutate only temporary weights, so the
// next split consumes fully rounded accepted lamports. No fractional tokens.
function split(parts,total,denominator) {
  let extras=total;
  const candidates=[];
  for(const part of parts) {
    const product=part.units*total;
    part.units=product/denominator;
    extras-=part.units;
    const rem=product%denominator;
    if(rem)candidates.push({rem,part});
  }
  if(!extras)return null;
  if(extras<0n||extras>BigInt(candidates.length))throw Error('Invalid quota sum');
  candidates.sort((a,b)=>a.rem!==b.rem?(a.rem>b.rem?-1:1):
    (a.part.wallet<b.part.wallet?-1:a.part.wallet>b.part.wallet?1:0));
  const count=Number(extras);
  for(let i=0;i<count;i++)candidates[i].part.units++;
  const {rem,part}=candidates[count-1];
  return {rem,wallet:part.wallet};
}

// Terms must be the already checked opening limits in lamports. Never
// reinterpret an eight-decimal reference as the rounded display price.
export function propose(rows,{minCommit,maxCommit,minRaise,maxRaise}) {
  if(!Array.isArray(rows))throw TypeError('Expected an array of positions');
  const seen=new Set();
  let bids=[],weight=0n;
  for(const {wallet,committed,eligible} of rows) {
    if(typeof wallet!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(wallet)||seen.has(wallet))
      throw TypeError('Expected unique wallet identifiers');
    seen.add(wallet);
    if(typeof eligible!=='boolean'||typeof committed!=='bigint'||committed<0n||
      (committed>0n&&(committed<minCommit||committed>maxCommit)))
      throw RangeError('Invalid position');
    if(!eligible||!committed)continue;
    bids.push({wallet,units:committed});
    weight+=committed;
  }
  if(bids.length<40)return null;
  const accepted=maximum(bids,maxRaise);
  if(accepted<minRaise)return null;
  const cap=accepted/DIVISOR;
  const fixed=[];
  let remaining=accepted;
  // Remove all strictly excessive shares together. Each removal can only
  // increase remaining/weight, so it never needs to be undone. Equality
  // stays in the denominator, including the exactly-40 equal bid case.
  while(true) {
    const next=[];
    let removed=0n;
    for(const bid of bids) {
      if(bid.units*remaining>cap*weight) {
        removed+=bid.units;
        fixed.push({wallet:bid.wallet,units:cap});
      } else next.push(bid);
    }
    if(!removed)break;
    weight-=removed;
    remaining=accepted-BigInt(fixed.length)*cap;
    bids=next;
  }
  const quoteCut=split(bids,remaining,weight);
  const tokenCut=split(bids.concat(fixed),SALE,accepted);
  return {accepted,saturated:fixed.length,weight,quoteCut,tokenCut};
}
