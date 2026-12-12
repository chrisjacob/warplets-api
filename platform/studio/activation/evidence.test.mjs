import test from 'node:test';
import assert from 'node:assert/strict';
import {checkActivation,PROFILE,receiptDigest} from './evidence.mjs';
import {key,receipt} from './fixture.mjs';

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
