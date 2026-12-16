// Only nonempty simulations reach these checks. Keep the original validators
// together, and never render an unvalidated response while the module loads.
import {previewSchedule,type Release} from './release-data';
import standard from '../../studio/standard-v1.json';
export {isPost} from './post-data';

const record=(x:unknown):x is Record<string,unknown> => !!x && typeof x==='object' && !Array.isArray(x);
const bounded=(x:unknown,n:number) => typeof x==='string' && !!x.trim() && x.length<=n &&
  !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(x);
const amount=(x:unknown):x is string=>typeof x==='string' && /^(0|[1-9]\d{0,19})$/.test(x) && BigInt(x)<2n**64n;
const match=(x:unknown,pattern:RegExp)=>typeof x==='string' && pattern.test(x);

// Reject unsupported rule sets instead of attributing current terms to an earlier launch.
// Structural checks never establish chain finality, ownership, or eligibility.
export function isRelease(x:unknown):x is Release {
  if(!record(x) || !match(x.id,/^[a-z0-9-]{1,32}$/) || !match(x.ticker,/^[A-Z0-9]{1,12}$/)
    || (x.id==='10x')!==(x.ticker==='10X')
    || !bounded(x.name,70) || x.spec!==standard.version || !match(x.phase,/^(upcoming|presale|launch|active|historical)$/)
    || (x.story!==undefined&&!bounded(x.story,400)) || (x.deviations!==undefined&&!bounded(x.deviations,400))
    || (x.mint!==undefined&&!match(x.mint,/^[1-9A-HJ-NP-Za-km-z]{32,44}$/))) return false;
  for(const t of [x.opensAt,x.closesAt,x.activatedAt,x.asOf,x.validUntil]) {
    if(t!==undefined && (typeof t!=='number'||!Number.isSafeInteger(t)||t<=0||t>253370764799000)) return false;
  }
  if(x.opensAt && x.closesAt && x.opensAt>=x.closesAt) return false;
  if(x.validUntil && (!x.asOf||x.asOf>=x.validUntil)) return false;
  const {sale,pool,market}=x;
  if(sale!==undefined && (!record(sale) || !amount(sale.funded) || !amount(sale.max) || sale.max==='0'
    || !amount(sale.min) || sale.min==='0' || BigInt(sale.min)>BigInt(sale.max)
    || !amount(sale.feasible) || !amount(sale.peak) || BigInt(sale.funded)>BigInt(sale.peak)
    || BigInt(sale.feasible)>BigInt(sale.funded) || BigInt(sale.feasible)>BigInt(sale.max)
    || typeof sale.wallets!=='number'||!Number.isSafeInteger(sale.wallets)||sale.wallets<0)) return false;
  if(pool!==undefined && (!record(pool) || pool.schedule!==previewSchedule || !amount(pool.quote)|| pool.quote==='0'
    || !amount(pool.tokens)||pool.tokens==='0'||BigInt(pool.tokens)>BigInt(standard.supply)*10n**9n)) return false;
  if(market!==undefined && (!record(market)|| !amount(market.fdv) || !amount(market.highFdv)
    || !amount(market.openFdv)|| BigInt(market.highFdv)<BigInt(market.fdv)
    || BigInt(market.highFdv)<BigInt(market.openFdv))) return false;
  return true;
}
