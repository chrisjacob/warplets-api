// Private illustration. Price observations are synthetic USD billionths per whole token.
// Only the unclaimed balance is marked. No trade ledger or realised proceeds exist.
import {TOKEN,requireTime,requireAmount} from '../economics.mjs';
import {fields,requireInput as check} from '../access/validation.mjs';

export function illustrate(vault,series) {
  fields(series,['meme','asOf','launch','complete','samples']);
  const {meme,asOf,launch,complete,samples}=series;
  const units=requireAmount(vault.claimable);
  check(meme===vault.meme && vault.executable===false && requireTime(asOf)===vault.at &&
    requireTime(launch)<=asOf && typeof complete==='boolean','Mismatched valuation cut');
  check(Array.isArray(samples) && samples.length<=10_000,'Invalid synthetic history');
  let high=null,latest=null;
  for (const tick of samples) {
    fields(tick,['at','nanoUsd']);
    check(requireTime(tick.at)>=launch && tick.at<=asOf && (!latest || tick.at>latest.at),'Unordered price');
    requireAmount(tick.nanoUsd,true);
    if (!high || tick.nanoUsd>high.nanoUsd) high=tick;
    latest=tick;
  }
  check(!complete || (samples[0]?.at===launch && latest.at===asOf),'Incomplete price endpoints');
  const value=point=>point && Object.freeze({at:point.at,nanoUsd:point.nanoUsd,
    // Retain full integer precision through the product. Display rounds down.
    usdCents:units*point.nanoUsd/(TOKEN*10_000_000n)});
  // Illustrative 60-second tolerance. Production quality criteria require review.
  const stale=Boolean(latest && asOf-latest.at>60);
  return Object.freeze({current:stale?null:value(latest),hypotheticalHigh:complete?value(high):null,
    status:!latest?'missing':stale?'stale':'current',realisedProceeds:null,simulation:true,executable:false});
}

export function vaultExample(vault,launch) {
  const {meme,at:asOf}=vault;
  const ticks=[{at:launch,nanoUsd:30_000n},{at:launch+86_400,nanoUsd:180_000n},{at:asOf,nanoUsd:100_000n}];
  const show=(samples,complete=false)=>illustrate(vault,{meme,launch,asOf,complete,samples});
  return {vault,prices:{missing:show([]),stale:show(ticks.slice(0,-1)),current:show(ticks,true)}};
}
