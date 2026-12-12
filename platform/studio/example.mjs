// One fixed, anonymous end-to-end exercise. Never use visitor or account data.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { applyWhitelist, initWhitelist, lookupEligibility } from './access/whitelist.mjs';
import { digest } from './access/validation.mjs';
import { auditWhitelist } from './access/audit.mjs';
import { Sale } from './sale.mjs';
import { DAY, RESERVES, SOL, TOKEN } from './economics.mjs';
import { EarnLedger } from './earn/cohort.mjs';
import { address, submission, start, close, reviewPlan, evaluation, qaAt, settleAt } from './earn/fixtures.mjs';
import { decodePythSolUsd, decodeJupiterPrice } from './earn/prices.mjs';
import { openJournal } from './rewards/journal.mjs';

const meme='10X';
const founder=address(0), member=address(10), buyer=address(11);
const priceLamports=SOL/100n;
const launchId='founding';
const toJson=value=>JSON.parse(JSON.stringify(value,(_,v)=>typeof v==='bigint'?String(v):v));

function funding(db) {
  initWhitelist(db);
  const opensAt=start-3*DAY;
  const timestampUs=String(opensAt*1_000_000);
  const price=decodePythSolUsd({type:'streamUpdated',parsed:{timestampUs,priceFeeds:[{
    priceFeedId:901,price:'10000000000',exponent:-8,confidence:1000,publisherCount:9,
    feedUpdateTimestamp:timestampUs,marketSession:'regular',updateMarketSession:'regular',
  }]}},{feedId:901,at:opensAt,maxAgeSeconds:30,maxConfidenceBps:50,minPublishers:5});
  const sale=new Sale({saleId:launchId,founding:true,opensAt,noticeAt:start-60,...price});
  const participants=Array.from({length:100},(_,i)=>address(i));
  const access={launchId,operator:'qa',kind:'founding'};
  applyWhitelist(db,{...access,expectedVersion:0,requestId:'import',action:'import',
    entries:participants.map(wallet=>({wallet,cohort:'synthetic'}))});
  const eligible=wallet=>lookupEligibility(db,launchId,wallet).eligible;
  for (const [i,wallet] of participants.entries()) {
    const amount=i<10?100n*SOL:SOL;
    sale.observe({kind:'deposit',at:opensAt,eventId:'fund'+i,saleId:launchId,wallet,amount},eligible);
    applyWhitelist(db,{...access,action:'fund',slot:i+1,wallet,evidence:'synthetic'+i,expectedVersion:i+1,requestId:'fund'+i});
  }
  auditWhitelist(db,launchId);
  sale.observe({kind:'close',saleId:launchId,eventId:'close',at:start-60},eligible);
  const {accepted}=sale.demand();
  sale.observe({kind:'activate',saleId:launchId,eventId:'launch',at:start,
    lpQuote:accepted,lpTokens:RESERVES.liquidity,finalized:true,permanentlyLocked:true,authoritiesRevoked:true});
  sale.observe({kind:'refund',saleId:launchId,eventId:'excess',at:start,wallet:founder,
    amount:sale.balance(founder,start).refundable});
  return sale;
}

function fixtureStake(journal,at) {
  const mint=address(200);
  const {usd,source,blockId}=decodeJupiterPrice(JSON.stringify({[mint]:{decimals:9,usdPrice:0.0001,blockId:at}}),mint);
  return {at,wallet:member,meme,units:journal.stakeBalance(meme,member,at).weight,slot:at,finalized:true,
    price:{source,blockId,meme,usd,quality:'accepted',status:'current',observedAt:at,
      crossCheck:{at,source:'official-pool-twap',passed:true}}};
}

function exercise(db,sale) {
  const journal=openJournal(db,{founder});
  let n=0;
  const add=(kind,at,data)=>{
    const order=++n;
    return journal.append([{kind,at,slot:at,order,eventId:'demo'+order,...data}]).receipts[0];
  };
  const day=i=>start+i*DAY;
  const timeline=[];
  function capture(at,label) {
    const {weight,liquid,paid,claimable}=journal.stakeBalance(meme,member,at);
    const {stake,founder:seed}=journal.audit(meme,at);
    timeline.push({at,label,staked:weight,liquid,paid,claimable,pool:stake.weight,founderStake:seed.weight});
  }
  add('open',day(-1),{id:meme,priceLamports,founding:true,opensAt:day(-1)});
  for(const assetId of ['A','B']) {
    add('mint',day(-1),{id:meme,assetId,owner:member,paidLamports:priceLamports,
      draw:{proofId:digest(['fixture',assetId]),ticket:0,attributes:{model:'Example',backdrop:'Orbit',symbol:'Moon'}}});
  }
  const activation=sale.demand().launchedAt;
  add('launch',activation,{id:meme,successful:true});
  const earn=new EarnLedger();
  earn.open({at:start,start,memes:[{id:meme,launch:activation}]});
  for (const [wallet,quantity] of [[founder,200_000n],[member,100_000n]]) {
    const amount=quantity*TOKEN;
    const receipt=sale.observe({kind:'claim',at:day(1),saleId:launchId,eventId:'vest'+quantity,wallet,amount});
    add('credit',day(1),{wallet,meme,amount:receipt.delta,source:'claimed-presale',evidence:receipt.eventId});
    add('stake',day(1),{wallet,meme,amount});
  }
  capture(day(1),'Stake claimed tokens');
  add('upgrade',day(2),{owner:member,primary:'A',secondary:'B',primaryVersion:1,secondaryVersion:1,
    paidUsd:1n,draw:{proofId:digest('demo-pair'),ticket:0}});
  capture(day(2),'Accrue for a day');
  function submit(ledger,postIndex,at) {
    const entry=submission(postIndex,{at,wallet:member});
    // Same verified author and wallet, different post each week.
    entry.link.authorId=entry.post.authorId='11';
    entry.stake=fixtureStake(journal,at);
    entry.cards.latestIndex=journal.latestIndex;
    entry.cards.items=['A','B'].map(key=>journal.card(key)).filter(card=>card.owner===member)
      .map(({level,mintedAt,launchIndex,launchedAt})=>({level,mintedAt,launchIndex,launchedAt}));
    return ledger.submit(entry);
  }
  const submitted=submit(earn,10,day(2));
  // A transfer changes the claimant but never rewrites the submission multiplier.
  const before=journal.cardBalance(meme,'A',day(3));
  add('transfer',day(3),{assetId:'A',from:member,to:buyer,version:before.version});
  const after=journal.cardBalance(meme,'A',day(3));
  add('claimCard',day(3),{assetId:'A',meme,wallet:buyer,version:after.version,amount:after.claimable});
  const claimed=journal.cardBalance(meme,'A',day(3));
  // The second week must already be open while week one's posts mature.
  earn.open({at:close,start:close});
  const plan=reviewPlan([submitted]);
  const results=earn.jobs(plan).map(job=>evaluation(job));
  const {reviewDigest}=earn.review({...plan,results});
  earn.approve({id:'qa',operator:'reviewer',at:qaAt,start,reviewDigest});
  earn.settle({at:settleAt,start,reviewDigest,proofs:[fixtureStake(journal,settleAt)]});
  const award=earn.claim({at:settleAt,id:'award',sessionWallet:member,wallet:member,meme,amount:earn.balance(member,meme)});
  add('credit',award.at,{meme:award.meme,wallet:award.wallet,amount:award.amount,evidence:award.id,source:'claimed-earn'});
  capture(settleAt,'Claim the weekly award');
  const continuing=EarnLedger.replay(earn.journal(),earn.checkpoint());
  const next=submit(continuing,12,settleAt+1);
  add('unstake',day(12),{meme,wallet:member,amount:40_000n*TOKEN});
  capture(day(12),'Withdraw 40%');
  const harvest=journal.stakeBalance(meme,member,day(13)).claimable;
  add('claimStake',day(13),{meme,wallet:member,amount:harvest});
  add('unstake',day(13),{meme,wallet:member,amount:60_000n*TOKEN});
  capture(day(13),'Claim rewards and exit');
  const {head}=journal.checkpoint();
  const restored=openJournal(db,{founder,expectedHead:head});
  const restoredEarn=EarnLedger.replay(continuing.journal(),continuing.checkpoint());
  const audited=restored.audit(meme,day(13));
  return toJson({
    simulation:true,executable:false,launchId,activation,
    demand:sale.demand(),timeline,review:restoredEarn.report(start),
    card:{nextSubmissionLevel:next.level,levelAtSubmission:submitted.level,prior:before.claimable,transferred:after.claimable,
      paid:claimed.paid,remaining:claimed.claimable},
    audit:{head,idleStake:audited.stake.toBurn,stakePaid:audited.stake.paid,cardPaid:audited.cards.paid},
  });
}

export function studioExample() {
  const access=new DatabaseSync(':memory:'), rewards=new DatabaseSync(':memory:');
  try {return exercise(rewards,funding(access));}
  finally {access.close();rewards.close();}
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  console.log(JSON.stringify(studioExample(),null,2));
}
