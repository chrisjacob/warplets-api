// Pure arithmetic for the isolated escrow experiment. Inputs beyond the
// certificate itself must come from the escrow's own unique, frozen positions.
import {min,requireAmount,RESERVES} from '../economics.mjs';
import {fields,integer,requireInput as check} from '../fields.mjs';
import {identifier,U64} from '../settlement/format.mjs';

const size=40n;
const sale=RESERVES.presale;

export function units(value,positive=false) {
  check(requireAmount(value,positive)<=U64,'Amount out of range');
  return value;
}

// Only two adjacent cap buckets matter at the minimum. A later bucket can
// never restore coverage, because sum(min(bid,q))/q is non-increasing.
export function coverage(balance,eligible,{minRaise}) {
  const q=minRaise/size;
  const bid=eligible?balance:0n;
  return {count:bid>0n?1:0,low:min(bid,q),high:min(bid,q+1n)};
}

export function clearsMinimum({count,low,high},{minRaise,maxRaise}) {
  const next=(minRaise/size+1n)*size;
  return count>=40&&(low>=minRaise||(next<=maxRaise&&high>=next));
}

function boundary(cut,denominator) {
  if(cut===null)return null;
  fields(cut,['rem','wallet']);
  check(units(cut.rem,true)<denominator,'Invalid remainder cutoff');
  return Object.freeze({rem:cut.rem,wallet:identifier(cut.wallet)});
}

// Each threshold is either absent or the last position awarded an extra
// unit. The verifier will establish its membership and exact conservation.
export function prepare(candidate,{minRaise,maxRaise}) {
  const copy=structuredClone(candidate);
  fields(copy,['accepted','saturated','weight','quoteCut','tokenCut']);
  const {accepted,saturated,weight}=copy;
  check(units(accepted,true)>=minRaise&&accepted<=maxRaise,'Raise outside opening limits');
  // A partial bucket can leave positive quote after 40 cap-sized shares.
  // At least one unsaturated wallet must carry the remaining weight.
  integer(saturated,0,0xffff_fffe);
  const cap=accepted/size;
  const remaining=accepted-cap*BigInt(saturated);
  check(cap>0n&&remaining>0n&&remaining<=units(weight,true),'Impossible remaining weight');
  return Object.freeze({accepted,saturated,weight,cap,remaining,
    quoteCut:boundary(copy.quoteCut,weight),tokenCut:boundary(copy.tokenCut,accepted)});
}

function apportion(product,denominator,cut,wallet) {
  const base=product/denominator;
  if(!cut)return base;
  const rem=product%denominator;
  return rem>cut.rem||(rem===cut.rem&&wallet<=cut.wallet)?base+1n:base;
}

// Both inputs to each product are bounded by u64. A port needs checked u128
// intermediates. No full allocation list or rounding sort is needed here.
function amounts({wallet,committed,eligible},proof) {
  if(!eligible||committed===0n)return {accepted:0n,tokens:0n,fixed:false};
  const {cap,remaining,accepted:raise,weight,quoteCut,tokenCut}=proof;
  const product=committed*remaining;
  const fixed=product>cap*weight;
  const accepted=fixed?cap:apportion(product,weight,quoteCut,wallet);
  const tokens=apportion(accepted*sale,raise,tokenCut,wallet);
  check(accepted<=committed&&accepted<=cap&&tokens<=sale/size,'Share above limit');
  return {accepted,tokens,fixed};
}

export function allocation(position,proof) {
  const {accepted,tokens}=proof?amounts(position,proof):{accepted:0n,tokens:0n};
  return {accepted,refund:position.committed-accepted,tokens};
}

export function begin() {
  return {index:0,count:0,low:0n,high:0n,funded:0n,accepted:0n,tokens:0n,
    saturated:0,weight:0n,quoteSeen:false,tokenSeen:false};
}

// Caller works on a private copy and commits the page only on success.
export function accumulate(state,position,proof) {
  const {wallet,committed,eligible}=position;
  state.index++;
  state.funded=units(state.funded+committed);
  if(!eligible||!committed)return;
  const {cap,weight,remaining,quoteCut,tokenCut}=proof;
  const {accepted,tokens,fixed}=amounts(position,proof);
  state.count++;
  state.low+=min(committed,cap);
  state.high+=min(committed,cap+1n);
  if(fixed)state.saturated++;
  else {
    state.weight+=committed;
    if(quoteCut?.wallet===wallet&&committed*remaining%weight===quoteCut.rem)state.quoteSeen=true;
  }
  if(tokenCut?.wallet===wallet&&accepted*sale%proof.accepted===tokenCut.rem)state.tokenSeen=true;
  state.accepted=units(state.accepted+accepted);
  state.tokens=units(state.tokens+tokens);
}

export function certify(state,proof,{positions,principal,qualified},terms) {
  check(state.index===positions&&state.funded===principal&&state.count===qualified&&qualified>=40,
    'Incomplete book');
  const next=(proof.cap+1n)*size;
  check(proof.accepted===min(terms.maxRaise,min(state.low,next-1n))&&
    (next>terms.maxRaise||state.high<next),'Raise is not maximal');
  check(state.saturated===proof.saturated&&state.weight===proof.weight,'Wrong proportional weights');
  check((!proof.quoteCut||state.quoteSeen)&&(!proof.tokenCut||state.tokenSeen),'Remainder winner missing');
  check(state.accepted===proof.accepted&&state.tokens===sale,'Unbalanced allocation');
}
