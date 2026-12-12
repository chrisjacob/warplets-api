import test from 'node:test';
import assert from 'node:assert/strict';
import {RESERVES,SOL,sum} from '../economics.mjs';
import {TOKEN_CAP} from '../presale.mjs';
import {genesisExamples} from './genesis-comparison.mjs';

const cases=genesisExamples();

test('documentation comparison conserves all deposits, including dust, and ideal token weights',()=>{
  for (const {studio,genesis,basis,executable} of Object.values(cases)) {
    assert.equal(basis,'documentation-only');
    assert.equal(executable,false);
    assert.equal(studio.accepted+studio.refund,studio.funded);
    assert.equal(genesis.proceeds+genesis.refund+genesis.quoteDust,studio.funded);
    assert.equal(sum(genesis.allocations.map(row=>row.tokenNumerator)),
      genesis.success?RESERVES.presale*genesis.tokenDenominator:0n);
    for (const [i,row] of genesis.allocations.entries()) {
      assert.equal(row.wallet,studio.allocations[i].wallet);
      assert.equal(row.filled+row.refund,studio.allocations[i].committed);
    }
  }
});

test('ten 100 SOL and ninety 1 SOL bids cannot be corrected by a bucket-wide soft cap',()=>{
  const {studio,genesis}=cases.mixed;
  assert.equal(studio.accepted,120n*SOL);
  assert.equal(studio.refund,970n*SOL);
  assert.equal(genesis.proceeds,400n*SOL);
  assert.equal(genesis.refund,690n*SOL-90n);
  assert.equal(genesis.quoteDust,90n);
  for (const [i,row] of genesis.allocations.entries()) {
    const large=i<10;
    assert.equal(studio.allocations[i].accepted,(large?3n:1n)*SOL);
    assert.equal(row.filled,large?36_697_247_707n:366_972_478n);
    assert.equal(row.tokenNumerator*1090n,(large?100n:1n)*RESERVES.presale*genesis.tokenDenominator);
    if (large) {
      assert.equal(studio.allocations[i].tokens,TOKEN_CAP);
      assert.ok(row.tokenNumerator>TOKEN_CAP*genesis.tokenDenominator);
    }
  }
});

test('41 equal 10 SOL bids leave one lamport even though both methods route exactly 400 SOL',()=>{
  const {studio,genesis}=cases.rounding;
  assert.equal(studio.accepted,400n*SOL);
  assert.equal(genesis.proceeds,studio.accepted);
  assert.equal(studio.refund,10n*SOL);
  assert.equal(genesis.refund,10n*SOL-1n);
  assert.equal(genesis.quoteDust,1n);
  for (const [i,row] of genesis.allocations.entries()) {
    assert.equal(row.filled,9_756_097_561n);
    assert.equal(studio.allocations[i].accepted,i===40?9_756_097_560n:9_756_097_561n);
    assert.ok(row.tokenNumerator<TOKEN_CAP*genesis.tokenDenominator);
  }
  assert.equal(studio.allocations.at(-1).wallet,'w041');
});

test('a SOL floor does not enforce 40 eligible wallets or continuing admission',()=>{
  for (const [scenario,total] of [[cases.tooFew,78n*SOL],[cases.lostAccess,40n*SOL]]) {
    const {studio,genesis}=scenario;
    assert.equal(studio.qualifying,39);
    assert.equal(studio.success,false);
    assert.equal(studio.refund,total);
    assert.equal(genesis.success,true);
    assert.equal(genesis.proceeds,total);
    assert.equal(genesis.refund,0n);
  }
  assert.equal(cases.lostAccess.studio.allocations.at(-1).tokens,0n);
  const {allocations,tokenDenominator}=cases.lostAccess.genesis;
  assert.equal(allocations.at(-1).tokenNumerator,TOKEN_CAP*tokenDenominator);
});

test('controls agree wallet by wallet at the exact floor and on a full below-floor refund',()=>{
  for (const {studio,genesis} of [cases.exactFloor,cases.belowFloor]) {
    assert.equal(genesis.success,studio.success);
    assert.equal(genesis.proceeds,studio.accepted);
    assert.equal(genesis.refund,studio.refund);
    assert.equal(genesis.quoteDust,0n);
    for (const [i,row] of genesis.allocations.entries()) {
      assert.equal(row.filled,studio.allocations[i].accepted);
      assert.equal(row.refund,studio.allocations[i].refund);
      assert.equal(row.tokenNumerator,studio.allocations[i].tokens*genesis.tokenDenominator);
    }
  }
  assert.equal(cases.exactFloor.studio.accepted,40n*SOL);
  assert.equal(cases.belowFloor.studio.refund,39n*SOL);
});
