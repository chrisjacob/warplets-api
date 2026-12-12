// The two post-transfer owners agree. Only the first change preceded close.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SOL} from '../../economics.mjs';
import {rehearseEscrow} from '../model.mjs';
import {samplePolicy,verifyAll} from '../exercise.mjs';

const {entered,before,after,opensAt,deadline}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(before,after);
assert.notEqual(entered,before);

function outcome(owner,when) {
  const lab=rehearseEscrow({...samplePolicy,opensAt,earliestActivation:deadline,
    reference:{observedAt:opensAt,usdMicrosPerSol:100_000_000n}});
  const book=lab.public;
  assert.equal(book.policy.deadline,deadline);
  for(let i=0;i<39;i++)lab.admit('holder'+i).deposit(0,SOL);
  lab.admit(entered,'bound').deposit(0,SOL);
  lab.advance(when);
  if(when<deadline) {
    lab.transfer('bound',entered,owner);
    lab.advance(deadline);
    assert.equal(book.summary().phase,'refunding');
    assert.equal(book.collect(entered).quote,SOL);
    for(let i=0;i<39;i++)assert.equal(book.collect('holder'+i).quote,SOL);
    assert.equal(book.summary().held,0n);
  } else {
    assert.throws(()=>lab.transfer('bound',entered,owner),/closed/);
    verifyAll(book);
    assert.equal(book.summary().phase,'ready');
    assert.equal(book.summary().held,40n*SOL);
    assert.equal(book.summary().paidToPool,0n);
  }
  return String(book.summary().accepted);
}

console.log(JSON.stringify({early:outcome(before,deadline-1),late:outcome(after,deadline+1),executable:false}));
