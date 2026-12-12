import test from 'node:test';
import assert from 'node:assert/strict';
import {encode58} from '../../server/base58.mjs';
import {checkActivation,DAMM,IMAGE,PROFILE,receiptDigest,WSOL} from './evidence.mjs';

// Synthetic schema fixture only. The optional VM probe separately checks actual
// transaction signatures, SDK instructions, PDAs, balances and poststates.
const key = n => encode58(Buffer.alloc(32,n));
const receipt = {
  format:'10x.offline.damm.activation.v1',saleId:'regular',at:1700000000,createdAt:1699999990,
  mint:key(1),creator:key(2),trader:key(3),pool:key(4),position:key(5),positionMint:key(6),
  tokenAVault:key(7),tokenBVault:key(8),quoteMint:WSOL,program:DAMM,programSha256:IMAGE,
  feeProfile:PROFILE,supply:'1000000000000000000',decimals:9,mintAuthority:null,freezeAuthority:null,
  lpQuote:'120000000000',lpTokens:'400000000000000000',sqrtPriceX64:'10103697841695462',
  liquidity:'4041479136678184800000000000000000',lockedLiquidity:'4041479136676340125592629044838400',
  deadLiquidity:'1844674407370955161600',unlockedLiquidity:'0',vestedLiquidity:'0',
  buyTokens:'333055786844296',creationSha256:'1'.repeat(64),swapSha256:'2'.repeat(64),
  postStateSha256:'3'.repeat(64),chainVerified:false,custodyVerified:false,executable:false,
};
const expected = {saleId:'regular',at:1700000000,mint:key(1),lpQuote:120_000_000_000n,
  lpTokens:400_000_000_000_000_000n,receiptSha256:receiptDigest(receipt)};

test('a pinned receipt remains a local observation after a JSON round-trip',()=>{
  const output = checkActivation(JSON.parse(JSON.stringify(receipt)),expected);
  assert.ok(Object.isFrozen(output));
  assert.deepEqual(output,{...expected,pool:key(4),position:key(5),
    chainVerified:false,custodyVerified:false,executable:false});
  assert.deepEqual(checkActivation(receipt,expected),output);
});

test('trusted opening identity, timing, amounts and digest must each match',()=>{
  for (const patch of [{saleId:'other'},{at:expected.at-1},{mint:key(9)},
    {lpQuote:expected.lpQuote+1n},{lpTokens:expected.lpTokens-1n},
    {receiptSha256:'0'.repeat(64)},{receiptSha256:undefined}]) {
    assert.throws(()=>checkActivation(receipt,{...expected,...patch}));
  }
  for (const patch of [{creator:key(9)},{pool:key(9)},{position:key(9)},
    {trader:key(9)},{tokenBVault:key(9)},{swapSha256:'4'.repeat(64)}]) {
    assert.throws(()=>checkActivation({...receipt,...patch},expected),/pin mismatch/);
  }
});

test('inconsistent economics, authorities, locks or schedule fail even under a new digest',()=>{
  for (const patch of [
    {program:key(9)},{programSha256:'4'.repeat(64)},{quoteMint:key(9)},
    {creator:receipt.trader},{positionMint:receipt.mint},{finalized:true},{executable:true},
    {custodyVerified:true},{chainVerified:true},{createdAt:receipt.at},{decimals:6},
    {supply:'99999'},{mintAuthority:key(1)},{freezeAuthority:key(1)},
    {lpTokens:'0400000000000000000'},{sqrtPriceX64:'10103697841695463'},
    {liquidity:'9'},{deadLiquidity:'1'},{lockedLiquidity:receipt.liquidity},
    {unlockedLiquidity:'1'},{vestedLiquidity:'1'},{buyTokens:'333055786844295'},
    {postStateSha256:receipt.creationSha256},{feeProfile:{...PROFILE,dynamicFee:true}},
    {feeProfile:{...PROFILE,periods:90,secondsPerPeriod:1,reduction:9_888_888}},
    {feeProfile:{...PROFILE,compoundingBps:0}},
  ]) {
    const changed = {...receipt,...patch};
    assert.throws(()=>checkActivation(changed,{...expected,receiptSha256:receiptDigest(changed)}));
  }
});
