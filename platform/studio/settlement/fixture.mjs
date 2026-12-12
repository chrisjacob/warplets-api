// Closed 48-hour regular sale with a separately assembled source ledger.
// Private, synthetic and single-process. No network or transaction output.
import {createHash} from 'node:crypto';
import {DAY, SOL, compare} from '../economics.mjs';
import {card,cut,history,label} from '../operators/demo.mjs';
import {RegularRehearsal} from '../operators/regular.mjs';
import {signedOpening} from '../oracle/fixture.mjs';
import {openingReviewer} from '../oracle/opening.mjs';
import {PRECISE_SOURCE,encode} from './format.mjs';
import {propose} from './propose.mjs';

export const launch=1_700_000_000;
export const sha=raw=>createHash('sha256').update(raw).digest('hex');

export async function closedSale(mint=label(3000)) {
  const saleId='regular',closeId='freeze',opensAt=launch-60-2*DAY;
  const opening=signedOpening(opensAt);
  const {registry,registrySha256,reviewAt,message}=opening;
  const price=await openingReviewer(registry,{registrySha256,opensAt,reviewAt})(message);
  const operator=new RegularRehearsal({...price,saleId,opensAt,latestIndex:5});
  const {deadline}=operator.terms;
  let next=0;
  const record=(kind,at,data)=>operator.observe({saleId,eventId:'step'+next++,
    expectedVersion:operator.version,kind,at,...data});
  try {
    const orders=Array.from({length:100},(_,i)=>({wallet:label(100+i),amount:(i<10?100n:1n)*SOL}));
    const histories=orders.map(({wallet})=>{
      const row=history(wallet);
      return {...row,registeredAtMs:(opensAt-DAY)*1000,throughMs:opensAt*1000,
        events:[{...row.events[0],atMs:(opensAt-20*DAY)*1000}]};
    });
    const asset={...card,mintedAt:opensAt-20*DAY};
    record('observe',opensAt,cut(10,[asset]));
    record('snapshot',opensAt,{slot:10,histories,evidence:'fixture'});
    for (const order of orders) record('deposit',opensAt,{slot:10,...order});
    const {accessDigest}=record('observe',deadline,cut(11,[asset]));
    record('close',deadline,{slot:11,eventId:closeId});
    const source=encode([PRECISE_SOURCE,saleId,closeId,price.observedAt,price.mantissa])+
      orders.sort((a,b)=>compare(a.wallet,b.wallet)).map(({wallet,amount})=>encode([wallet,amount,1])).join('');
    const pins={saleId,opensAt,closeId,accessDigest,registrySha256,envelopeSha256:price.envelopeSha256,
      ledgerSha256:sha(source),mint};
    const manifest=Buffer.from(await propose([Buffer.from(source)]));
    return {operator,opening,source,pins,manifest};
  } catch(error) {
    operator.dispose();
    throw error;
  }
}
