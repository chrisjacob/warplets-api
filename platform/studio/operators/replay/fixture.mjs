// Private synthetic evidence. The 39 registered holders and their Card
// history share one chronology. No signer, network or real wallet inputs.
import {digest} from '../../access/validation.mjs';
import {upgradeFeeUsd} from '../../cards/cards.mjs';
import {DAY,SOL,TOKEN} from '../../economics.mjs';
import {label} from '../demo.mjs';

export const holders=Array.from({length:39},(_,i)=>label(100+i));
export const seller=holders[0],buyer=label(200),nextBuyer=label(201);
export const primary=label(1001),secondary=label(1002);
export const opensAt=Date.UTC(2028,2,1,15)/1000;
const saleId='third',priceLamports=10_000_000n;
const before=days=>opensAt-days*DAY;
const attributes={model:'A',backdrop:'B',symbol:'C'};
const empty=wallet=>({wallet,walletUnits:'0',stakedUnits:'0',unvestedUnits:'0'});

export function fixture(reacquire=false) {
  const terms={saleId,opensAt,observedAt:opensAt,usdMicrosPerSol:100_000_000n};
  const opening={launchId:saleId,slot:2,atMs:before(60)*1000,fromInception:true,finalized:true,
    registrations:holders.map(wallet=>({wallet,registeredAtMs:before(1)*1000})),
    memes:['first','second'].map(meme=>({meme,decimals:9,balances:holders.map(empty)}))};
  const events=[],records=[];
  const append=(kind,eventId,at,slot,order,data={})=>events.push({eventId,kind,at,slot,order,...data});
  const cut=(eventId,at,slot)=>append('cut',eventId,at,slot,0,{complete:true,finalized:true});

  append('open','first-open',before(61),1,0,{id:'first',priceLamports,founding:true,opensAt:before(61)});
  append('launch','first-live',before(60),2,0,{id:'first',successful:true});
  for (const [order,assetId] of [primary,secondary].entries()) {
    append('mint','mint-'+order,before(55),3,order,{id:'first',assetId,owner:seller,
      paidLamports:priceLamports,draw:{proofId:digest(['test',assetId]),ticket:0,attributes:{...attributes}}});
  }
  append('open','second-open',before(31),4,0,{id:'second',priceLamports});
  append('launch','second-live',before(30),5,0,{id:'second',successful:true});

  // The holder source records transfers and stake. The reward journal records
  // the corresponding credit and weight in its independent accounting format.
  const at=before(20),meme='second';
  for (const [i,wallet] of holders.entries()) {
    const received=10_000n*TOKEN,staked=4_000n*TOKEN;
    const post=(kind,order,data,move)=>{
      const eventId=kind+'-'+i;
      append(kind,eventId,at,6,order,{meme,wallet,...data});
      records.push({sequence:records.length+1,eventId,slot:6,txIndex:order,atMs:at*1000,
        finalized:true,moves:[{meme,units:String(data.amount),...move}]});
    };
    post('credit',i*2,{amount:received,source:'received',evidence:'transfer-'+i},
      {kind:'transfer',from:null,to:wallet});
    post('stake',i*2+1,{amount:staked},{kind:'stake',wallet});
  }
  const historyCut={snapshotMs:opensAt*1000,slot:10,count:records.length,finalized:true,complete:true};
  cut('opening',opensAt,10);
  holders.forEach((wallet,i)=>append('deposit','fund-'+i,opensAt,10,i+1,{wallet,amount:SOL}));

  // The Level 1 pair is inactive after launch two. Only the primary revives.
  append('upgrade','upgrade',opensAt,10,40,{primary,secondary,owner:seller,primaryVersion:1,
    secondaryVersion:1,paidUsd:upgradeFeeUsd(1),draw:{proofId:digest(['test','upgrade']),ticket:0}});
  cut('reactivated',opensAt+1,11);
  append('transfer','unused',opensAt+1,11,1,{assetId:primary,from:seller,to:buyer,version:2});
  cut('offered',opensAt+2,12);
  append('deposit','fortieth',opensAt+2,12,1,{wallet:buyer,amount:2n*SOL,asset:primary});
  append('transfer','resold',opensAt+2,12,2,{assetId:primary,from:buyer,to:nextBuyer,version:3});
  cut('spent',opensAt+3,13);
  append('withdraw','reduce',opensAt+3,13,1,{wallet:buyer,amount:SOL});
  if (reacquire) append('transfer','returned',opensAt+DAY,14,0,
    {assetId:primary,from:nextBuyer,to:buyer,version:4});
  cut('deadline',opensAt+2*DAY,15);
  append('close','close',opensAt+2*DAY,15,1);
  return {terms,events,holders:{opening,records,cut:historyCut}};
}
