// Closed regular or founding sale with a separately assembled source ledger.
// Private, synthetic and single-process. No network or transaction output.
import {createHash} from 'node:crypto';
import {DAY, SOL, compare} from '../economics.mjs';
import {FoundingRehearsal} from '../operators/founding.mjs';
import {card,cut,history,label,entry} from '../operators/demo.mjs';
import {RegularRehearsal} from '../operators/regular.mjs';
import {signedOpening} from '../oracle/fixture.mjs';
import {openingReviewer} from '../oracle/opening.mjs';
import {PRECISE_SOURCE,encode} from './format.mjs';
import {fundingBook} from './funding.mjs';
import {propose} from './propose.mjs';

export const launch=1_700_000_000;
export const sha=raw=>createHash('sha256').update(raw).digest('hex');

export async function closedSale(mint=label(3000),saleId='regular',participants) {
  if (participants!==undefined && (!Array.isArray(participants) || participants.length!==100 ||
    new Set(participants).size!==100 || participants.includes(mint))) throw Error('Expected 100 unique test bidders');
  if (!['founding','regular'].includes(saleId)) throw Error('Unknown demonstration');
  const founding=saleId==='founding',closeId='freeze',closedAt=launch-60;
  const opensAt=closedAt-(founding?3:2)*DAY;
  const publishedAt=opensAt-DAY;
  const opening=signedOpening(opensAt);
  const {registry,registrySha256,reviewAt,message}=opening;
  const price=await openingReviewer(registry,{registrySha256,opensAt,reviewAt})(message);
  const operator=founding?
    new FoundingRehearsal({...price,saleId,opensAt,publishedAt,noticeAt:closedAt,noticeEvidence:'fixture-notice'}):
    new RegularRehearsal({...price,saleId,opensAt,latestIndex:5});
  let next=0;
  const funding=[];
  const first=500_000_010, last=first+1;
  const record=(kind,at,data)=>{
    const event={saleId,eventId:'step'+next++,expectedVersion:operator.version,kind,at,...data};
    if (['deposit','withdraw','close'].includes(kind)) funding.push(structuredClone(event));
    return operator.observe(event);
  };
  try {
    const orders=Array.from({length:100},(_,i)=>({wallet:participants===undefined?label(100+i):participants[i],amount:(i<10?100n:1n)*SOL}));
    const histories=orders.map(({wallet})=>{
      const row=history(wallet);
      return {...row,registeredAtMs:(opensAt-DAY)*1000,throughMs:opensAt*1000,
        events:[{...row.events[0],atMs:(opensAt-20*DAY)*1000}]};
    });
    const asset={...card,mintedAt:opensAt-20*DAY};
    let notice;
    if (founding) {
      notice=record('import',publishedAt,{entries:orders.map(({wallet})=>entry(wallet))});
    } else {
      record('observe',opensAt,cut(first,[asset]));
      record('snapshot',opensAt,{slot:first,histories,evidence:'fixture'});
    }
    for (const order of orders) record('deposit',opensAt,{slot:first,...order});
    if (!founding) record('observe',closedAt,cut(last,[asset]));
    const {accessDigest}=record('close',closedAt,{slot:last,eventId:closeId});
    const source=encode([PRECISE_SOURCE,saleId,closeId,price.observedAt,price.mantissa])+
      orders.sort((a,b)=>compare(a.wallet,b.wallet)).map(({wallet,amount})=>encode([wallet,amount,1])).join('');
    const {fundingDigest}=fundingBook(funding,operator.terms);
    const pins={saleId,opensAt,closeId,accessDigest,fundingDigest,registrySha256,envelopeSha256:price.envelopeSha256,
      ledgerSha256:sha(source),mint,...(founding?{noticeDigest:notice.noticeDigest}:{})};
    const manifest=Buffer.from(await propose([Buffer.from(source)]));
    return {operator,opening,source,pins,manifest,funding};
  } catch(error) {
    operator.dispose();
    throw error;
  }
}
