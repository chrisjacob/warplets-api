// Synthetic book for refund review and its unchanged-owner control. A regular
// sale loses its 40th qualifying wallet when the only usable Card changes hands.
import assert from 'node:assert/strict';
import {DAY,SOL,compare} from '../economics.mjs';
import {card,cut,entry,history,label,terms} from '../operators/demo.mjs';
import {RegularRehearsal} from '../operators/regular.mjs';
import {FoundingRehearsal} from '../operators/founding.mjs';
import {signedOpening} from '../oracle/fixture.mjs';
import {openingReviewer} from '../oracle/opening.mjs';
import {fundingBook} from './funding.mjs';
import {PRECISE_SOURCE,encode} from './format.mjs';
import {propose} from './propose.mjs';
import {sha} from './fixture.mjs';

export const opensAt=terms.opensAt;
const base=500_000_000;
export async function withdrawalSale({transferred=true,founding=false,wallets=Array.from({length:founding?40:41},(_,i)=>label(100+i)),
  mint=label(3000),successor=label(4000),asset=card.asset}={}) {
  assert.equal(wallets.length,founding?40:41);
  assert.equal(new Set([...wallets,mint,successor,asset]).size,wallets.length+3);
  const holders=wallets.slice(0,39), exit=wallets[39], owner=wallets[40];
  const saleId=founding?'founding':'regular', closeId='deadline';
  const opening=signedOpening(opensAt);
  const {registry,registrySha256,reviewAt,message}=opening;
  const price=await openingReviewer(registry,{registrySha256,opensAt,reviewAt})(message);
  const operator=founding?
    new FoundingRehearsal({...price,saleId,opensAt,publishedAt:opensAt-DAY,noticeAt:opensAt+3*DAY,
      noticeEvidence:'target'}):
    new RegularRehearsal({...price,saleId,opensAt,latestIndex:terms.latestIndex});
  const funding=[];
  const record=(kind,eventId,at,data)=>{
    const command={saleId,eventId,kind,at,expectedVersion:operator.version,...data};
    if (['deposit','withdraw','close'].includes(kind)) funding.push(structuredClone(command));
    return operator.observe(command);
  };
  try {
    const {deadline,noticeDigest}=operator.terms;
    if (founding) record('import','admit',opensAt-DAY,{entries:wallets.map(entry)});
    else {
      record('observe','cards',opensAt,cut(base+10,[{...card,asset,wallet:owner}]));
      record('snapshot','eligible',opensAt,{slot:base+10,histories:[...holders,exit].map(history),evidence:'fixture'});
    }
    for (const [i,wallet] of wallets.entries()) {
      const bid=wallet===owner?{asset,amount:SOL+1n}:{amount:SOL};
      record('deposit','bid'+i,opensAt,{slot:base+10,wallet,...bid});
    }
    record('withdraw','exit',opensAt+1,{slot:base+11,wallet:exit,amount:SOL});
    if (!founding) {
      assert.equal(operator.demand().qualifying,40);
      const moved={...card,asset,wallet:transferred?successor:owner};
      record('observe','moved',opensAt+2,cut(base+12,[moved]));
      if (transferred) for (const wallet of [owner,successor]) {
        assert.equal(operator.admission(wallet).eligible,false);
        assert.throws(()=>operator.observe({saleId,eventId:'denied',kind:'deposit',at:opensAt+2,
          expectedVersion:operator.version,slot:base+12,wallet,amount:SOL}),/eligibility/);
      }
      record('withdraw','part',opensAt+2,{slot:base+12,wallet:owner,amount:1n});
      record('observe','last',deadline,cut(base+13,[moved]));
    }
    const {accessDigest}=record('close',closeId,deadline,{slot:base+13});
    // Construct the expected rows without reading operator balances or payouts.
    const source=encode([PRECISE_SOURCE,saleId,closeId,price.observedAt,price.mantissa])+
      [...wallets].sort(compare).map(wallet=>encode([wallet,wallet===exit?0n:SOL,
        Number((!transferred || wallet!==owner) && wallet!==exit)])).join('');
    const pins={saleId,opensAt,closeId,accessDigest,registrySha256,envelopeSha256:price.envelopeSha256,
      fundingDigest:fundingBook(funding,operator.terms).fundingDigest,ledgerSha256:sha(source),mint,
      ...(founding?{noticeDigest}:{})};
    const manifest=Buffer.from(await propose([Buffer.from(source)]));
    return {operator,opening,source,pins,manifest,funding,wallets,deadline,owner,exit};
  } catch(error) {
    operator.dispose();
    throw error;
  }
}
