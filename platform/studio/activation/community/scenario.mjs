// Single synthetic founding campaign. Only the activation bridge may attest
// the presale history for this VM exercise. No transaction authorization.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {DAY,RESERVES,SOL,SUPPLY,TOKEN,emissionEnd,sum} from '../../economics.mjs';
import {openCombinedJournal} from '../../rewards/journal.mjs';
import {digest,fields,walletKey} from '../../access/validation.mjs';
import {mondayUtc,schedule,WEEK} from '../../earn/awards.mjs';
import {submission,evaluation,reviewPlan,stake} from '../../earn/fixtures.mjs';
import {launch} from '../../settlement/fixture.mjs';

export const vestedPin=({mint,releasePin,market=null,reserveOwners,claims})=>
  digest(['10x.offline.founding.vested.v3',mint,launch,releasePin,market,reserveOwners,claims]);
const meme='10X', principal=1_000_000n*TOKEN;
const depositAt=launch+31*DAY;
const activeWeek=mondayUtc(depositAt)+WEEK;
const postAt=activeWeek+DAY;
export const priceTimes=Object.freeze([postAt,schedule(activeWeek).settleAt]);
const end=emissionEnd(launch);
const first=mondayUtc(launch);

export function campaign(source,expectedPin,{exitEarly=false,prices}={}) {
  assert.equal(vestedPin(source),expectedPin,'Unreviewed vested history');
  const {mint,claims,reserveOwners}=source;
  fields(reserveOwners,['cards','stake','earn']);
  walletKey(mint);
  assert.equal(claims.length,102);
  const wallets=new Set(claims.map(c=>walletKey(c.wallet)));
  assert.equal(wallets.size,100);
  assert.equal(new Set([mint,...wallets,...Object.values(reserveOwners).map(walletKey)]).size,104);
  const member=walletKey(claims[0].wallet);
  const db=new DatabaseSync(':memory:');
  try {
    let book=openCombinedJournal(db);
    const timeline=[],steps=[],weeks=[];
    let order=0, total=0n,prior=launch,receipt;
    const seen=new Set();
    const add=(at,run)=>timeline.push({at,run});
    function apply(at,event) {
      const observation={...event,slot:at,order:++order,eventId:'entry'+order};
      const posted=book.append([observation]);
      assert.deepEqual(book.append([observation]),posted);
      return posted.receipts[0].result;
    }
    const earn=(action,body)=>apply(body.at,{kind:'earn',action,body});
    const balance=at=>book.stakeBalance(meme,member,at);
    const cut=(at,kind,amount)=>{
      const {liquid,weight}=balance(at);
      steps.push({at,kind,amount:String(amount),liquid:String(liquid),principal:String(weight)});
    };
    function proof(at) {
      cut(at,'inspect',0n);
      const item=stake(at,member,meme,balance(at).weight);
      // A VM campaign must use the checked market cuts. Pure book tests
      // omit the market and use their own deterministic price fixture.
      if(source.market) {
        assert.ok(prices?.has(at),'Missing reviewed price');
        item.price=prices.get(at);
      } else item.price.usd='0.00003';
      return item;
    }
    add(launch-DAY,()=>apply(launch-DAY,{kind:'open',id:meme,founding:true,priceLamports:SOL/100n,
      at:launch-DAY,opensAt:launch-DAY}));
    add(launch,()=>apply(launch,{kind:'launch',id:meme,at:launch,successful:true}));
    for(const claim of claims) {
      const {signature,at,wallet}=claim,amount=BigInt(claim.amount);
      assert.ok(at>=prior && at<depositAt && amount>0n && !seen.has(signature),'Stale or reused vesting credit');
      seen.add(signature);
      prior=at;
      total+=amount;
      assert.equal(String(total),claim.distributionPaid);
      assert.equal(String(RESERVES.presale-total),claim.balance);
      add(at,()=>{
        apply(at,{kind:'credit',at,wallet,meme,amount,source:'claimed-presale',evidence:digest([mint,signature])});
        assert.equal(String(book.stakeBalance(meme,wallet,at).liquid),claim.claimed);
      });
    }
    assert.equal(total,RESERVES.presale);
    const movement=(at,kind,amount)=>add(at,()=>{
      apply(at,{at,kind,wallet:member,meme,amount});
      cut(at,kind,amount);
    });
    movement(depositAt,'stake',principal);
    add(postAt,()=>{
      const post=submission(17,{at:postAt,wallet:member,meme});
      delete post.cards;
      post.stake=proof(postAt);
      receipt=earn('submit',post);
      assert.equal(receipt.level,1);
    });
    movement(postAt+DAY,'unstake',principal/2n);
    const {settleAt:awardAt}=schedule(activeWeek);
    movement(awardAt+(exitEarly?-1:1),'unstake',principal/2n);
    for(let start=first;start<end;start+=WEEK) {
      const {reviewAt,qaAt,settleAt}=schedule(start);
      const active=start===activeWeek;
      let reviewDigest;
      weeks.push(start);
      add(start,()=>earn('open',{start,at:start}));
      add(reviewAt,()=>{
        const plan=reviewPlan(active?[receipt]:[],{start,at:reviewAt});
        const results=book.jobs(plan).map(job=>evaluation(job));
        ({reviewDigest}=earn('review',{...plan,results}));
      });
      add(qaAt,()=>earn('approve',{start,at:qaAt,id:'qa'+start,operator:'fixture',reviewDigest}));
      add(settleAt,()=>earn('settle',{start,at:settleAt,reviewDigest,proofs:active?[proof(settleAt)]:[]}));
    }
    const at=awardAt+2;
    add(at,()=>{
      const amount=balance(at).claimable;
      assert.equal(balance(at).weight,0n);
      apply(at,{kind:'claimStake',at,meme,wallet:member,amount});
      cut(at,'claimStake',amount);
      const award=book.earnBalance(member,meme);
      assert.equal(award>0n,!exitEarly);
      if(award) {
        earn('claim',{at,meme,id:'award',wallet:member,sessionWallet:member,amount:award});
        cut(at,'claimEarn',award);
      }
    });
    for(const event of timeline.sort((a,b)=>a.at-b.at)) event.run();
    const {head}=book.checkpoint();
    book=openCombinedJournal(db,{expectedHead:head});
    const stop=timeline.at(-1).at;
    const audit=book.audit(meme,stop);
    const vault=book.rewardVault(member,meme,stop);
    const reports=weeks.map(start=>book.report(start));
    const budgets=reports.flatMap(report=>report.budgets);
    assert.equal(sum(budgets.map(b=>BigInt(b.accrued))),RESERVES.earn);
    assert.equal(sum(budgets.map(b=>BigInt(b.paid))),vault.earn.claimed);
    assert.equal(vault.claimable,0n);
    assert.equal(audit.liquid,total+vault.claimed);
    assert.equal(audit.cards.toBurn,RESERVES.cards); // no Cards minted in this case
    assert.equal(audit.stake.weight,0n);
    const burns={cards:audit.cards.toBurn,stake:audit.stake.toBurn,earn:sum(budgets.map(b=>BigInt(b.toBurn)))};
    for (const [category,amount] of Object.entries(burns))
      steps.push({at:stop,kind:'burn',category,amount:String(amount)});
    const burned=sum(Object.values(burns)), dust=audit.stake.roundingReserve;
    assert.equal(SUPPLY-burned,RESERVES.liquidity+audit.liquid+dust);
    return {mint,member,head,steps,weeks:weeks.length,stakePaid:String(vault.stake.claimed),
      earnPaid:String(vault.earn.claimed),burned:String(burned),supply:String(SUPPLY-burned),
      roundingReserve:String(dust),executable:false,simulation:true};
  } finally {db.close();}
}
