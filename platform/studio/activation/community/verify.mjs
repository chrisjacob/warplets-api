// The local VM supplies successful observations. No chain reader or publisher.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {BurnJournal} from '../../burn/verify.mjs';
import {verifyTransfer,verifyRecipientPaidTransfer,readClassicAccount} from '../../stake-lab/movement.mjs';
import {fields,digest,walletKey,integer} from '../../access/validation.mjs';
import {RESERVES,SUPPLY,sum} from '../../economics.mjs';
import {campaign,vestedPin} from './scenario.mjs';
import {quotes} from './quotes.mjs';

const sdk=createRequire(new URL('../../meteora/package.json',import.meta.url));
const {getAssociatedTokenAddressSync}=sdk('@solana/spl-token');
const {PublicKey}=sdk('@solana/web3.js');
const roles=['member','principal','cards','stake','earn'];
const routes={stake:['member','principal'],unstake:['principal','member'],
  claimStake:['stake','member'],claimEarn:['earn','member']};

async function review(input) {
  const {source,expectedPin,owners,records,planPin}=input;
  assert.equal(vestedPin(source),expectedPin,'Unreviewed market or credit history');
  const {prices,oracles,receipts}=await quotes(input);
  fields(owners,roles);
  const plan=campaign(source,expectedPin,{prices});
  const {mint,member,steps}=plan;
  assert.equal(owners.member,member);
  const {cards,stake,earn}=owners;
  assert.deepEqual({cards,stake,earn},source.reserveOwners,'Reserve authority changed');
  assert.ok(!source.claims.some(c=>c.wallet===owners.principal));
  assert.equal(new Set([mint,...roles.map(k=>walletKey(owners[k]))]).size,6);
  const addresses=Object.fromEntries(roles.map(role=>[role,
    getAssociatedTokenAddressSync(new PublicKey(mint),new PublicKey(owners[role])).toBase58()]));
  const pin=digest(['10x.campaign.v2',expectedPin,plan,owners,addresses,receipts]);
  if(records===undefined) return {steps,pin,oracles};
  assert.equal(pin,planPin,'Changed campaign plan');
  assert.equal(records.length,steps.length);
  const seen=new Set(source.claims.map(c=>c.signature));
  const burns=new BurnJournal();
  const initial=sum(source.claims.filter(c=>c.wallet===member).map(c=>BigInt(c.amount)));
  const state={mint:SUPPLY,member:initial,principal:0n,cards:RESERVES.cards,stake:RESERVES.stake,earn:RESERVES.earn};
  const staticBalances=RESERVES.liquidity+RESERVES.presale-initial;
  const baseline=new Map();
  function verifyCut(snapshot) {
    fields(snapshot,['mint',...roles]);
    for(const role of ['mint',...roles]) {
      const {amount,bytes}=readClassicAccount(snapshot[role],role==='mint'?mint:addresses[role],mint,owners[role]);
      assert.equal(amount,state[role],'Unexpected '+role+' balance');
      if(!baseline.has(role)) baseline.set(role,bytes);
      assert.deepEqual(bytes,baseline.get(role));
    }
    assert.equal(staticBalances+sum(roles.map(k=>state[k])),state.mint,'Supply mismatch');
  }
  let previous=0;
  for(const [i,{kind,category,amount,at,liquid,principal}] of steps.entries()) {
    const record=records[i], quantity=BigInt(amount);
    assert.equal(record.at,at);
    const slot=integer(record.slot,previous+1);
    if(kind==='inspect') integer(record.window[0].slot,previous+1,slot);
    previous=slot;
    verifyCut(record.before);
    if(kind==='inspect') {
      fields(record,['at','slot','before','window']);
    } else {
      fields(record,['at','slot','before','after','transaction']);
      const {transaction}=record;
      let signature;
      if(kind==='burn') {
        const cut=s=>({mint:s.mint,source:s[category]});
        const obligation={id:'unused-'+category,category,authority:owners[category],source:addresses[category],
          amount:quantity,mint,decimals:9,minSlot:slot};
        const evidence={network:'local-litesvm',simulatedFinality:'finalized',err:null,slot,transaction,
          before:cut(record.before),after:cut(record.after)};
        const receipt=burns.record(obligation,evidence);
        assert.equal(burns.record(obligation,evidence),receipt);
        signature=receipt.signature;
        state.mint-=quantity;
        state[category]-=quantity;
      } else {
        const [from,to]=routes[kind];
        const cut=s=>({mint:s.mint,source:s[from],destination:s[to]});
        const verify=kind==='stake'?verifyTransfer:verifyRecipientPaidTransfer;
        signature=verify({mint,amount:quantity,authority:owners[from],source:addresses[from],
          recipient:owners[to],destination:addresses[to]},
        {transaction,before:cut(record.before),after:cut(record.after)});
        state[from]-=quantity;
        state[to]+=quantity;
      }
      assert.ok(!seen.has(signature),'Reused payment');
      seen.add(signature);
      verifyCut(record.after);
    }
    if(kind!=='burn') {
      assert.equal(String(state.member),liquid);
      assert.equal(String(state.principal),principal);
    }
  }
  assert.equal(state.member,initial+BigInt(plan.stakePaid)+BigInt(plan.earnPaid));
  assert.equal(state.principal+state.cards+state.earn,0n);
  assert.equal(String(state.stake),plan.roundingReserve);
  assert.equal(String(state.mint),plan.supply);
  assert.equal(sum(['stake','cards','earn'].map(c=>burns.total(c,mint))),BigInt(plan.burned));
  const {weeks,stakePaid,earnPaid,burned,supply,roundingReserve}=plan;
  return {weeks,stakePaid,earnPaid,burned,supply,roundingReserve,
    priceSamples:receipts.map(r=>r.samples),twapQ128:receipts.map(r=>r.twapQ128),
    simulated:true,executable:false};
}

const input=JSON.parse(readFileSync(0,'utf8'));
const result=await review(input);
const {stake,earn}=input.owners;
await assert.rejects(review({...input,owners:{...input.owners,stake:earn,earn:stake}}),/Reserve authority changed/);
if(input.records) {
  // Retained observations suffice to recover. Never execute a second transfer.
  assert.deepEqual(await review(input),result);
  for(const mutate of [
    x=>{x.planPin='0'.repeat(64);},
    x=>{x.source.market.quoteLamports='1';},
    x=>{x.oracles[1]=x.oracles[0];},
    x=>{x.records[1].window[4].accounts[x.source.market.pool].data='';},
    x=>{x.records[3].window[1].slot=x.records[3].window[0].slot;},
    x=>{x.records[1].window.shift();},
    x=>{x.records[1].before.principal=x.records[0].before.principal;},
    x=>{x.records[3].slot=x.records[2].slot;},
    x=>{x.records[4].transaction=x.records[2].transaction;},
    x=>{x.records[6].transaction=x.records[5].transaction;},
    x=>{x.records.at(-1).after.mint=x.records.at(-1).before.mint;},
    x=>{x.records.pop();},
  ]) {
    const altered=structuredClone(input);
    mutate(altered);
    await assert.rejects(review(altered));
  }
}
process.stdout.write(JSON.stringify(result));
