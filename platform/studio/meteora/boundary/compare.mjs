// Private child of compare.py. Only public VM addresses, account bytes and amounts enter.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Presale, PRESALE_PROGRAM_ID} from '@meteora-ag/presale';
import {NATIVE_MINT, TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {PublicKey} from '@solana/web3.js';
import BN from 'bn.js';
import {Sale} from '../../sale.mjs';
import {DAY, SOL} from '../../economics.mjs';

const {buyers, funds, start, end, withdrawal, mint, address, mints, state} =
  JSON.parse(readFileSync(0,'utf8'));
const owner=buyers.at(-1), at=end-1;
assert.equal(buyers.length,40);
assert.equal(new Set(buyers).size,40);
assert.deepEqual(funds,[...Array(39).fill(100_000_000_000),2_000_000_000]);
assert.ok([1_000_000_000,1_000_000_001].includes(withdrawal));

// Bind the SDK to the live-in-memory presale account immediately before withdrawal.
Date.now=()=>at*1000;
const account=new PublicKey(address);
const client=await Presale.create({
  async getLatestBlockhash() {return {blockhash:PublicKey.default.toBase58(),lastValidBlockHeight:1};},
  async getAccountInfoAndContext(key) {
    assert.ok(account.equals(key));
    return {context:{slot:1},value:{owner:PRESALE_PROGRAM_ID,data:Buffer.from(state,'base64')}};
  },
  async getAccountInfo(key) {return (await this.getAccountInfoAndContext(key)).value;},
  async getMultipleAccountsInfo(keys) {
    assert.deepEqual(keys,[new PublicKey(mint),NATIVE_MINT]);
    return mints.map(raw=>({owner:TOKEN_PROGRAM_ID,data:Buffer.from(raw,'base64')}));
  },
},account,PRESALE_PROGRAM_ID);
client.setComputeUnitOptimization(false);
assert.equal(client.presaleAccount.totalDeposit.toString(),String(3902n*SOL));
const tx=await client.withdraw({owner:new PublicKey(owner),registryIndex:new BN(0),amount:new BN(withdrawal)});
const packets=tx.instructions.map(ix=>({program:ix.programId,keys:ix.keys,data:ix.data.toString('base64')}));

// Model the full event sequence. An allocation is a conditional entitlement.
// No synthetic activation or payment approval is invented to unlock the successful sale.
const saleId='boundary', read=()=>true;
const sale=new Sale({saleId,opensAt:start,observedAt:start,usdMicrosPerSol:100_000_000n});
assert.equal(sale.terms.deadline,end);
for (const [i,wallet] of buyers.entries()) sale.observe({
  saleId,at:start,kind:'deposit',eventId:'deposit'+i,wallet,amount:BigInt(funds[i]),
},read);
sale.observe({saleId,at,kind:'withdraw',eventId:'withdraw',wallet:owner,amount:BigInt(withdrawal)},read);
sale.observe({saleId,at:end,kind:'close',eventId:'close'},read);
const {current,peak,qualifying,feasible,accepted,refund,status}=sale.demand(read);
const rows=buyers.map(wallet=>{
  const {tokens,refundable,pendingRefund,claimable}=sale.balance(wallet,end+30*DAY);
  return {wallet,tokens,refundable,pendingRefund,claimable};
});
process.stdout.write(JSON.stringify({packets,current,peak,qualifying,feasible,accepted,refund,status,rows},
  (_,value)=>typeof value==='bigint'?String(value):value));
