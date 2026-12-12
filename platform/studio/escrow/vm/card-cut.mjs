// The two post-transfer owners agree. Only the first change preceded close.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SOL} from '../../economics.mjs';
import {rehearseEscrow} from '../model.mjs';
import {samplePolicy,sampleCard,verifyAll} from '../exercise.mjs';

const {entered,before,after,opensAt,deadline,asset,collection,mintedAt}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(before,after);
assert.notEqual(entered,before);

function outcome(owner,when) {
  const lab=rehearseEscrow({...samplePolicy,opensAt,earliestActivation:deadline,
    reference:{observedAt:opensAt,usdMicrosPerSol:100_000_000n}});
  const book=lab.public;
  assert.equal(book.policy.deadline,deadline);
  for(let i=0;i<39;i++)lab.admit('holder'+i).deposit(0,SOL);
  // The prior Level and launch indices are illustrative. Ownership, mint
  // time, Card and collection refer to the VM exercise.
  const card={...sampleCard,collection,mintedAt};
  lab.admit(entered,asset,card).deposit(0,SOL);
  const cut={saleId:book.policy.saleId,closedAt:deadline,asset,wallet:entered,card};
  lab.advance(when);
  if(when<deadline) {
    lab.transfer(asset,entered,owner);
    lab.advance(deadline);
    assert.equal(book.summary().phase,'awaiting-cards');
    lab.confirmCardCut({...cut,owner,changes:1});
    assert.equal(book.summary().phase,'refunding');
    assert.equal(book.collect(entered).quote,SOL);
    for(let i=0;i<39;i++)assert.equal(book.collect('holder'+i).quote,SOL);
    assert.equal(book.summary().held,0n);
  } else {
    assert.throws(()=>lab.transfer(asset,entered,owner),/closed/);
    // A current account is insufficient. Only the synthetic historical
    // observation represents the state at close in this alternate timeline.
    assert.throws(()=>lab.confirmCardCut({...cut,owner,changes:1}),/Invalid Card cutoff/);
    assert.equal(book.summary().phase,'awaiting-cards');
    lab.confirmCardCut({...cut,owner:entered,changes:0});
    verifyAll(book);
    assert.equal(book.summary().phase,'ready');
    assert.equal(book.summary().held,40n*SOL);
    assert.equal(book.summary().paidToPool,0n);
  }
  return String(book.summary().accepted);
}

console.log(JSON.stringify({early:outcome(before,deadline-1),late:outcome(after,deadline+1),executable:false}));
