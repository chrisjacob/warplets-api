// Two completed, fictional continuations of the same public history.
// No caller-selected draws, signing, payments or asset instructions.
import {digest,requireInput as check} from '../access/validation.mjs';
import {DAY} from '../economics.mjs';
import {RewardBook} from '../rewards/book.mjs';
import {LEVEL_QUOTAS,cardWeight,upgradeFeeUsd} from './cards.mjs';

export function completedPairs(history,at) {
  return [sample('SIM10',1,false),sample('SIM09',4,true)];

  function sample(id,secondaryLevel,rerollArtwork) {
    const book=new RewardBook();
    for (const event of history) book.apply(event);
    const current='SIM11', collection=book.collection(id);
    const age=book.latestIndex-collection.launchIndex;
    const assets=[id+'-01',id+'-02'];
    const [primary,secondary]=assets;
    const owner='A',buyer='H';
    const paidUsd=upgradeFeeUsd(book.card(primary).level,rerollArtwork);
    const stages=[];
    const balances=(meme,when)=>book.stakeBalance(meme,buyer,when).liquid;
    const view=(phase,when)=>{
      const cards=assets.map(assetId=>{
        const card=book.card(assetId);
        return {assetId,ownerLabel:'Collector '+card.owner,level:card.level,
          weight:cardWeight(card,book.latestIndex,when),attributes:card.attributes,
          original:book.cardBalance(id,assetId,when).claimable,
          latest:book.cardBalance(current,assetId,when).claimable};
      });
      check(book.collection(id).minted===collection.minted,'Pair changed inventory');
      stages.push({phase,at:when,cards,originalPaid:balances(id,when),latestPaid:balances(current,when)});
    };
    let slot=book.cursor.slot;
    function apply(kind,when,body) {
      slot++;
      return book.apply({kind,at:when,slot,order:0,eventId:'outcome'+slot,...body}).result;
    }
    view('before',at);
    const ticket=LEVEL_QUOTAS.slice(0,secondaryLevel-1).reduce((a,b)=>a+b,0);
    const draw={proofId:digest(['fictional-pair',id]),ticket};
    if (rerollArtwork) draw.attributes={model:'Vector',backdrop:'Halo',symbol:'Echo'};
    apply('upgrade',at,{owner,primary,secondary,primaryVersion:1,secondaryVersion:1,
      paidUsd,rerollArtwork,draw});
    view('paired',at);
    const next=at+DAY;
    view('accrued',next);
    // Exactly one of these two example outcomes reactivates in each story.
    const active=stages.at(-1).cards.filter(c=>c.weight>0);
    check(active.length===1,'Unexpected active pair');
    const {assetId}=active[0];
    apply('transfer',next,{assetId,from:owner,to:buyer,version:book.card(assetId).version});
    view('transferred',next);
    for (const meme of [id,current]) {
      const {version,claimable}=book.cardBalance(meme,assetId,next);
      apply('claimCard',next,{meme,assetId,version,wallet:buyer,amount:claimable});
      const {cards}=book.audit(meme,next);
      check(cards.paid+cards.claimable===cards.earned,'Unreconciled sample claim');
    }
    view('paid',next);
    return {id,current,age,assetId,paidUsd,rerollArtwork,stages};
  }
}
