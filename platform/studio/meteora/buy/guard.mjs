// Synthetic exact-in instructions for the pinned local VM only.
// Intentionally build negative controls after testing the application's refusal.
// No connection, secret, wallet or transaction submission mechanism.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {PublicKey} from '@solana/web3.js';
import {NATIVE_MINT,TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync} from '@solana/spl-token';
import * as damm from '@meteora-ag/cp-amm-sdk';
import BN from 'bn.js';
import {SOL} from '../../economics.mjs';
import {previewBuy} from '../../launch/quote.mjs';
import {reviewBuy} from '../../launch/protection.mjs';

const start=1_700_000_000;
const amounts=new Map([['dust',2n],['repeat',SOL/10n],['compete',6n*SOL]]);
const cases=new Set([...amounts.keys(),'delay','at-minimum','one-short','queued','fee','expired','step']);
const profiles=new Map([
  ['nine-second',[10,'9','89000000']],
  ['sdk',[90,'1','9888888']],
]);
async function exercise({kind,payer,mint,market,second,at}) {
  assert.ok(cases.has(kind));
  assert.equal(market.dynamic,0);
  assert.equal(market.mode,2);
  assert.equal(market.compoundingBps,5000);
  assert.equal(market.protocolPercent,20);
  assert.equal(market.activationType,1);
  assert.equal(market.activation,start);
  assert.equal(market.cliff,'900000000');
  const schedule=kind==='fee'?'sdk':'nine-second';
  assert.deepEqual([market.periods,market.frequency,market.reduction],profiles.get(schedule));
  const tokenAMint=new PublicKey(mint), trader=new PublicKey(payer);
  const pool=damm.deriveCustomizablePoolAddress(tokenAMint,NATIVE_MINT);
  const source={poolId:pool.toBase58(),activationMs:start*1000,observedMs:(start+second)*1000,
    contextSlot:10,blockHeight:10,active:true,dynamicFee:false,compoundingFeeBps:5000,schedule,
    tokenReserveUnits:BigInt(market.amountA),quoteReserveLamports:BigInt(market.amountB)};
  const spendLamports=amounts.get(kind)??SOL;
  const config={spendLamports,slippageBps:kind==='at-minimum'||kind==='one-short'?0:100,
    lastValidBlockHeight:110,...(kind==='step'?{acknowledged:true,maxFeeBps:9000}:{})};
  const quote=previewBuy({...source,...config,elapsedSeconds:second});
  // Ordinary trading review. Delayed inclusion and out-of-policy rates are
  // denied locally. Probe whether the standalone program also enforces that.
  let verdict='within-limits';
  try {
    const {recheck,limits}=reviewBuy(source,config,source.observedMs);
    assert.equal(limits.minimumUnits,quote.minimumUnits);
    const ms=(start+at)*1000;
    recheck({...source,contextSlot:11,blockHeight:kind==='expired'?111:11,observedMs:ms},ms,true);
  } catch (err) {
    if (!(err instanceof RangeError)) throw err;
    verdict=err.message;
  }
  const minimum=quote.minimumUnits+(kind==='one-short'?1n:0n);
  const amm=new damm.CpAmm({});
  const tx=await amm.swap2({
    payer:trader,pool,tokenAMint,tokenBMint:NATIVE_MINT,
    inputTokenMint:NATIVE_MINT,outputTokenMint:tokenAMint,
    tokenAVault:damm.deriveTokenVaultAddress(tokenAMint,pool),
    tokenBVault:damm.deriveTokenVaultAddress(NATIVE_MINT,pool),
    tokenAProgram:TOKEN_PROGRAM_ID,tokenBProgram:TOKEN_PROGRAM_ID,referralTokenAccount:null,
    amountIn:new BN(String(spendLamports)),minimumAmountOut:new BN(String(minimum)),
    swapMode:damm.SwapMode.ExactIn,
    poolState:{poolFees:{baseFee:{baseFeeInfo:{data:Array(32).fill(0)}}}},
  });
  const swaps=tx.instructions.filter(ix=>ix.programId.equals(damm.CP_AMM_PROGRAM_ID));
  assert.equal(swaps.length,1);
  const {name,data}=damm.cpAmmCoder.instruction.decode(swaps[0].data);
  assert.equal(name,'swap2');
  const params=data._params;
  assert.deepEqual(Object.keys(params).sort(),['amount_0','amount_1','swap_mode']);
  assert.equal(params.swap_mode,damm.SwapMode.ExactIn);
  assert.equal(params.amount_0.toString(),String(spendLamports));
  assert.equal(params.amount_1.toString(),String(minimum));
  return {kind,verdict,expected:String(quote.expectedUnits),minimum:String(minimum),
    fee:String(quote.feeLamports),spend:String(spendLamports),pool,
    recipient:getAssociatedTokenAddressSync(tokenAMint,trader),
    packets:tx.instructions.map(ix=>({program:ix.programId,keys:ix.keys,data:ix.data.toString('base64')}))};
}
for await (const line of createInterface({input:process.stdin})) {
  console.log(JSON.stringify(await exercise(JSON.parse(line))));
}
