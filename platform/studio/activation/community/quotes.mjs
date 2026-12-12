// Price inputs for this isolated fixture. The only live bytes here are
// snapshots of this process's own VM. SOL and Jupiter observations are invented.
import assert from 'node:assert/strict';
import { digest, fields, integer } from '../../access/validation.mjs';
import { WSOL } from '../evidence.mjs';
import { priceCutDigest, priceReviewer } from '../../earn/reference.mjs';
import { signedOpening } from '../../oracle/fixture.mjs';
import { priceTimes } from './scenario.mjs';

function oracle(at) {
  const {message, registry, registrySha256, reviewAt}=signedOpening(at);
  return {message:message.toString('base64'),registrySha256,reviewAt,
    registry:{...registry,data:registry.data.toString('base64')}};
}

function decode(text) {
  const bytes=Buffer.from(text,'base64');
  assert.equal(text,bytes.toString('base64'));
  return bytes;
}

// A preflight projects the same unchanged market as activation. The second
// pass must supply all actual VM observations plus the original SOL evidence.
export async function quotes({source,records,oracles}) {
  const {market,mint}=source;
  const {pool,baseAtoms,quoteLamports,snapshotDigest}=market;
  const config={meme:'10X',mint,pool};
  const read=priceReviewer(config), prices=new Map(), receipts=[];
  const windows=records?.filter(r=>r.window!==undefined);
  if(records) {
    assert.equal(windows.length,2);
    assert.equal(oracles.length,2);
  } else {
    assert.equal(oracles,undefined);
    oracles=priceTimes.map(oracle);
  }
  for(const [index,at] of priceTimes.entries()) {
    const input=oracles[index];
    const sol={...input,message:decode(input.message),registry:{...input.registry,data:decode(input.registry.data)}};
    const observed=windows?.[index];
    if(observed) {
      assert.equal(observed.at,at);
      assert.equal(observed.window.length,11);
      assert.equal(observed.window.at(-1).slot,observed.slot);
    }
    let previous=0;
    const window=Array.from({length:11},(_,i)=>{
      const tick=at-300+30*i;
      if(observed) {
        const row=observed.window[i];
        fields(row,['at','slot','accounts']);
        assert.equal(row.at,tick);
        previous=integer(row.slot,previous+1);
        assert.equal(digest(row.accounts),snapshotDigest,'Pool or vault changed');
      }
      // The local journal uses seconds as deterministic position labels.
      // VM slots are separately ordered against every signed transfer.
      return {at:tick,slot:tick,baseAtoms,quoteLamports};
    });
    const raw='{"'+mint+'":{"decimals":9,"usdPrice":0.00003,"blockId":'+at+'}}';
    const cut={...config,at,slot:at,window,quoteMint:WSOL,sol,provider:{status:'current',observedAt:at,raw}};
    const reviewed=await read(cut,priceCutDigest(cut));
    prices.set(at,reviewed.price);
    receipts.push(reviewed.evidence);
  }
  return {prices,oracles,receipts};
}
