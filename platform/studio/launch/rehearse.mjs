// Browser-safe deterministic scenarios. No RPC, wallet adapter or actionable payload.
import { SOL } from '../economics.mjs';
import { reviewBuy } from './protection.mjs';
import { previewBuy } from './quote.mjs';

const cases=new Map([
  ['short',500], ['wallet',3000], ['competition',500], ['decline',500],
  ['expired',500], ['congestion',16000], ['unknown',500], ['pending',16000],
]);

export function rehearseBuy(quote,scenario,acknowledged=false) {
  if (!cases.has(scenario)) throw RangeError('Unknown simulation');
  const activationMs=1_800_000_000_000;
  const {spendLamports,slippageBps,elapsedSeconds,schedule,tokenReserveUnits,quoteReserveLamports}=quote;
  const observedMs=activationMs+elapsedSeconds*1000;
  const start={poolId:'example',activationMs,observedMs,contextSlot:100,blockHeight:100,active:true,
    dynamicFee:false,compoundingFeeBps:5000,tokenReserveUnits,quoteReserveLamports,schedule};
  const delayMs=cases.get(scenario);
  let expiryMs=null;
  const finish=(status,expectedUnits=null)=>Object.freeze({executable:false,simulation:true,status,
    delayMs,expiryMs,expectedUnits});
  try {
    const review=reviewBuy(start,{spendLamports,slippageBps,acknowledged,lastValidBlockHeight:110,
      maxFeeBps:elapsedSeconds<90?9000:100},observedMs);
    expiryMs=review.limits.expiresMs-observedMs;
    // In the pending example the mock wallet and pre-send check finish at
    // 500 ms. Only the response is late. Quote expiry cannot cancel a packet.
    const at=observedMs+(scenario==='pending'?500:delayMs);
    const next={...start,observedMs:at,contextSlot:101,blockHeight:scenario==='expired'?111:101};
    if(scenario==='competition') {
      const other=previewBuy({...start,elapsedSeconds,spendLamports:6n*SOL});
      const lpSide=other.feeLamports-other.feeLamports/5n;
      next.quoteReserveLamports+=other.netLamports+lpSide/2n;
      next.tokenReserveUnits-=other.expectedUnits;
    }
    const result=review.recheck(next,at,scenario!=='decline');
    // A lost response has no fill evidence. Never suggest repeating the trade.
    if(scenario==='pending') return finish('unconfirmed-after-expiry');
    return scenario==='unknown'?finish('unconfirmed'):finish('within-limits',result.expectedUnits);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return finish(error.message);
  }
}
