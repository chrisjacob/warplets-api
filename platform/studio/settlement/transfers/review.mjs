// Private offline verifier. Only synthetic VM public addresses and observations.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest,fields,walletKey} from '../../access/validation.mjs';
import {SOL} from '../../economics.mjs';
import {withdrawalSale} from '../failure.mjs';
import {reviewRefunds} from '../clearance.mjs';
import {refundDigest} from '../refunds.mjs';
import {receiptRoster} from '../receipts/reconcile.mjs';
import {movementBatch} from '../../activation/movement.mjs';

const raw=readFileSync(0);
assert.ok(raw.length<=128*1024);
const input=JSON.parse(raw);
fields(input,['wallets','escrow','sponsor','asset','successor','mint','funding','refunds','fundingPin','refundPin']);
const {wallets,escrow,sponsor,asset,successor,mint,fundingPin,refundPin}=input;
assert.equal(new Set([...wallets,escrow,sponsor,asset,successor,mint].map(walletKey)).size,46);
const {operator,opening,manifest,pins,funding,deadline,owner}=await withdrawalSale({wallets,mint,asset,successor});
try {
  const seen=new Set();
  movementBatch(funding.slice(0,-1),input.funding,{escrow,sponsor,pin:fundingPin},seen);
  assert.equal(seen.size,43);
  const events=[];
  const review=()=>reviewRefunds(operator,opening,[manifest],pins,refundDigest(pins.fundingDigest,events));
  const initial=await review();
  const rosterCheck=await receiptRoster({manifest,pins,wallets,initial,funding,terms:operator.terms});
  assert.equal(initial.qualified,39);
  assert.equal(initial.outstanding,String(40n*SOL));
  assert.equal(initial.unpaidWallets,40);
  const row=(wallet,amount)=>({kind:'refund',slot:funding.at(-1).slot+1,at:deadline+1,wallet,amount});
  const expected=[row(owner,1n),...wallets.slice(0,39).map(wallet=>row(wallet,SOL)),row(owner,SOL-1n)];
  const signatures=movementBatch(expected,input.refunds,{escrow,sponsor,pin:refundPin},seen);
  for (const [index,{slot, ...payment}] of expected.entries()) {
    const event={saleId:pins.saleId,eventId:digest([initial.reviewDigest,slot,signatures[index]]),...payment};
    events.push(event);
    const receipt=operator.observe(event);
    assert.equal(operator.observe(event),receipt);
    if (!index) {
      const partial=await review();
      assert.equal(partial.paid,'1');
      assert.equal(partial.complete,false);
    }
  }
  const final=await review();
  assert.equal(final.outcome,'failed');
  assert.equal(final.complete,true);
  assert.equal(final.payments,41);
  assert.equal(seen.size,84);
  const allocationCheck=rosterCheck.finish(final,events);
  const evidence=digest(['10x.vm.failed.v2',mint,escrow,sponsor,initial.reviewDigest,fundingPin,refundPin,
    final.reviewDigest,allocationCheck.binding]);
  process.stdout.write(JSON.stringify({...final,evidence,allocationCheck,transfers:seen.size}));
} finally { operator.dispose(); }
