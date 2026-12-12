import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DAY,RESERVES,SOL} from '../economics.mjs';
import {U64} from '../settlement/format.mjs';
import {rehearseEscrow,batchLimit} from './model.mjs';
import {opensAt,samplePolicy,poolFixture,certificate,verifyAll,replay} from './exercise.mjs';

const founding={founding:true,noticeAt:opensAt+3*DAY};
const make=(options={})=>rehearseEscrow({...samplePolicy,...options});
function fill(lab,n,amount=()=>SOL) {
  return Array.from({length:n},(_,i)=>{
    const actor=lab.admit('w'+i);
    actor.deposit(0,amount(i));
    return actor;
  });
}
function mixed() {
  const lab=make();
  fill(lab,100,i=>i<10?100n*SOL:SOL);
  lab.advance(lab.public.policy.deadline);
  return lab;
}
function unchanged(book,operation) {
  const before=book.summary();
  assert.throws(operation);
  assert.deepEqual(book.summary(),before);
}

test('replaying all funding, withdrawals and close decisions yields exact published bytes after collection',async()=>{
  const {result,summaries}=await replay();
  assert.equal(result.sha256,'630690ab2f172244dd86ad8181043167ee49398e084316a251b5b158d8aeef4e');
  assert.equal(result.differences,0);
  assert.equal(result.walletRows,379);
  assert.equal(result.executable,false);
  assert.equal(result.custodyVerified,false);
  assert.deepEqual(summaries.map(s=>s.pages),[7,3,0,0,3,0,3,0]);
});

test('immutable sale, distinct permissions, one position across withdrawal and redeposit',()=>{
  const policy=structuredClone(samplePolicy);
  const lab=make(policy),book=lab.public;
  policy.reference.usdMicrosPerSol=1n;
  assert.ok(Object.isFrozen(book.policy.terms));
  assert.equal(book.policy.terms.minRaise,40n*SOL);
  for(const role of ['admit','earlyClose','advance','transfer','atomicOpen','withdraw','deposit'])
    assert.equal(book[role],undefined);
  const holder=lab.admit('first');
  unchanged(book,()=>holder.deposit(0,SOL/10n-1n));
  holder.deposit(0,100n*SOL);
  unchanged(book,()=>holder.deposit(0,SOL));
  unchanged(book,()=>holder.deposit(1,1n));
  unchanged(book,()=>lab.admit('first','different'));
  unchanged(book,()=>holder.withdraw(1,100n*SOL-1n));
  holder.withdraw(1,100n*SOL);
  assert.equal(book.summary().qualified,0);
  holder.deposit(2,SOL);
  assert.equal(book.summary().positions,1);
  assert.equal(book.position(0).committed,SOL);
  assert.throws(()=>{book.position(0).committed=0n;});
  unchanged(book,()=>lab.advance(opensAt-1));
  unchanged(book,()=>lab.earlyClose());
  lab.advance(book.policy.deadline);
  unchanged(book,()=>holder.withdraw(3,SOL));
  unchanged(book,()=>lab.admit('late'));
  assert.equal(book.collect('first').quote,SOL);
  assert.equal(book.collect('first').quote,0n);
  assert.throws(()=>make({graceSeconds:0}));
  assert.throws(()=>make({noticeAt:opensAt+1}));
});

test('a full withdrawal keeps the funded Card spent and retains a zero position',()=>{
  const lab=make(),book=lab.public;
  const alice=lab.admit('alice','original');
  alice.deposit(0,SOL);
  lab.transfer('original','alice','bob');
  assert.equal(book.summary().qualified,0);
  unchanged(book,()=>alice.deposit(1,SOL));
  alice.withdraw(1,SOL);
  unchanged(book,()=>lab.admit('bob','original'));
  unchanged(book,()=>lab.admit('alice','substitute'));
  assert.equal(book.position(0).committed,0n);
  assert.equal(book.summary().positions,1);
  lab.advance(book.policy.deadline);
  assert.equal(book.collect('alice').quote,0n);
});

test('unused Card transfers release the place but leave old funding handles inert',()=>{
  const lab=make(),book=lab.public;
  const old=lab.admit('alice','asset');
  lab.transfer('asset','alice','bob');
  unchanged(book,()=>lab.admit('other','asset'));
  lab.transfer('asset','bob','carol');
  const current=lab.admit('carol','asset');
  unchanged(book,()=>old.deposit(0,SOL));
  current.deposit(0,SOL);
  assert.equal(book.position(0).wallet,'carol');
  unchanged(book,()=>lab.transfer('asset','bob','alice'));
  lab.transfer('asset','carol','alice');
  unchanged(book,()=>old.deposit(0,SOL));
  assert.equal(book.summary().qualified,0);
  lab.advance(book.policy.deadline);
  assert.equal(book.collect('carol').quote,SOL);
});

test('unresolved reacquisition holds settlement and cannot block expiry refunds',()=>{
  const lab=make(),book=lab.public;
  fill(lab,40);
  lab.admit('used','asset').deposit(0,SOL);
  lab.transfer('asset','used','next');
  lab.transfer('asset','next','used');
  assert.equal(book.summary().unresolved,1);
  lab.advance(book.policy.deadline);
  assert.equal(book.summary().phase,'hold');
  unchanged(book,()=>book.proposeCheck(certificate(book)));
  lab.advance(book.summary().expiresAt);
  assert.equal(book.collect('used').quote,SOL);
  assert.equal(book.collect('w0').quote,SOL);
});

test('early founding close requires the notice, live capacity and funded count at the exact cut',()=>{
  const lab=make(founding),book=lab.public;
  const owners=fill(lab,40,i=>i<39?100n*SOL:2n*SOL);
  unchanged(book,()=>lab.admit('unvetted','asset'));
  lab.advance(founding.noticeAt-1);
  unchanged(book,()=>lab.earlyClose());
  owners[39].withdraw(1,SOL+1n);
  lab.advance(founding.noticeAt);
  assert.equal(book.summary().qualified,40);
  unchanged(book,()=>lab.earlyClose());
  owners[39].withdraw(2,SOL-1n);
  assert.equal(book.summary().qualified,39);
  unchanged(book,()=>lab.earlyClose());
  lab.admit('expansion').deposit(0,SOL);
  lab.earlyClose();
  assert.equal(book.summary().closedAt,founding.noticeAt);
  assert.equal(book.summary().canClear,false);
  unchanged(book,()=>owners[0].withdraw(1,SOL));
  unchanged(book,()=>lab.admit('late'));
  assert.equal(verifyAll(book),3);
  assert.equal(book.summary().accepted,40n*SOL);
  assert.equal(book.allocation('w39').tokens,0n);
});

test('UTC anniversary uses calendar years, with no fresh grace period after a late keeper',()=>{
  for(const [date,end,days] of [['2023-03-01','2024-03-01',366],['2024-02-29','2025-02-28',365],
    ['2025-03-01','2026-03-01',365]]) {
    const start=Date.parse(date+'T23:59:45Z')/1000;
    const lab=make({opensAt:start,founding:true,earliestActivation:start+3*DAY,reference:{observedAt:start,usdMicrosPerSol:100_000_000n}});
    const book=lab.public;
    assert.equal(book.policy.deadline,Date.parse(end+'T23:59:45Z')/1000);
    assert.equal(book.policy.deadline-start,days*DAY);
    fill(lab,40);
    lab.advance(book.policy.deadline-1);
    unchanged(book,()=>lab.earlyClose());
    lab.advance(book.policy.deadline+60*DAY);
    assert.equal(book.summary().phase,'refunding');
    assert.equal(book.summary().closedAt,book.policy.deadline);
    assert.equal(book.collect('w39').quote,SOL);
  }
});

test('each proposal has a separate bounded cursor and failed pages cannot certify or block an honest verifier',()=>{
  const lab=mixed(),book=lab.public;
  const good=certificate(book);
  const bad=book.proposeCheck({...good,tokenCut:null});
  const abandoned=book.proposeCheck(good);
  const honest=book.proposeCheck(good);
  good.tokenCut.wallet='different';
  for(const n of [0,batchLimit+1,1.5])unchanged(book,()=>honest.step(0,n));
  assert.equal(abandoned.step(0,1).next,1);
  assert.equal(honest.step(0,12).next,12);
  for(const offset of [0,11,13])unchanged(book,()=>honest.step(offset,1));
  for(let i=0;i<96;i+=16)bad.step(i,16);
  for(let i=0;i<2;i++)unchanged(book,()=>bad.step(96,16));
  unchanged(book,()=>book.collect('w0'));
  unchanged(book,()=>book.allocation('w0'));
  unchanged(book,()=>lab.atomicOpen(poolFixture(book)));
  for(let offset=12;offset<100;offset+=16)honest.step(offset,16);
  assert.equal(book.summary().phase,'ready');
  unchanged(book,()=>abandoned.step(1,1));
  unchanged(book,()=>honest.step(100,1));
  unchanged(book,()=>book.collect('w0'));
  unchanged(book,()=>book.proposeCheck(certificate(book)));
});

test('full refunds without a verifier, midway and after certification, including at exact expiry',()=>{
  for(const mode of ['none','half','verified']) {
    const lab=mixed(),book=lab.public;
    const pending=book.proposeCheck(certificate(book));
    if(mode==='half')pending.step(0,16);
    if(mode==='verified')verifyAll(book);
    const {expiresAt}=book.summary();
    lab.advance(expiresAt-1);
    unchanged(book,()=>book.collect('w0'));
    lab.advance(expiresAt);
    unchanged(book,()=>pending.step(mode==='half'?16:0,1));
    unchanged(book,()=>lab.atomicOpen(poolFixture(book)));
    for(let i=0;i<100;i++) {
      const wallet='w'+i;
      assert.equal(book.collect(wallet).quote,(i<10?100n:1n)*SOL);
      assert.equal(book.collect(wallet).quote,0n);
      assert.equal(book.allocation(wallet).tokens,0n);
    }
    assert.equal(book.summary().returned,1090n*SOL);
    assert.equal(book.summary().paidToPool+book.summary().held,0n);
  }
});

test('exact pool destination, reserves, lock and trading clock must all agree in one transition',()=>{
  const lab=mixed(),book=lab.public;
  verifyAll(book);
  lab.advance(book.summary().expiresAt-1);
  const original=poolFixture(book);
  for(const patch of [{mint:'another'},{pool:'alternate'},{saleId:'other'},{lpQuote:400n*SOL},
    {lpTokens:1n},{presaleTokens:1n},{permanentlyLocked:false},{freezeRevoked:false},{mintRevoked:false},
    {tradableAt:original.tradableAt+1},{tradableAt:original.tradableAt-1},{destination:'creator'}])
    unchanged(book,()=>lab.atomicOpen({...original,...patch}));
  assert.equal(book.summary().held,1090n*SOL);
  const started=lab.atomicOpen(original);
  assert.equal(started.paidToPool,120n*SOL);
  assert.equal(started.held,970n*SOL);
  unchanged(book,()=>lab.atomicOpen(original));
  assert.equal(book.collect('w0').quote,97n*SOL);
  assert.equal(book.collect('w0').tokens,0n);
  lab.advance(started.launchAt+15*DAY);
  assert.equal(book.collect('w0').tokens,RESERVES.presale/80n);
  assert.equal(book.collect('w0').tokens,0n);
  assert.equal(book.summary().phase,'active');
  lab.advance(started.launchAt+365*DAY);
  assert.equal(book.collect('w0').tokens,RESERVES.presale/80n);
  for(let i=0;i<100;i++)book.collect('w'+i);
  const final=book.summary();
  assert.equal(final.distributed,RESERVES.presale);
  assert.equal(final.returned+final.paidToPool,final.principal);
  assert.equal(final.held,0n);
});

test('an immediate pool configuration cannot open early or move the refund boundary',()=>{
  const at=opensAt+10*DAY;
  const lab=make({earliestActivation:at}),book=lab.public;
  fill(lab,40);
  lab.advance(book.policy.deadline);
  verifyAll(book);
  assert.equal(book.summary().expiresAt,at+book.policy.graceSeconds);
  lab.advance(at-1);
  unchanged(book,()=>lab.atomicOpen(poolFixture(book)));
  lab.advance(at);
  assert.equal(lab.atomicOpen(poolFixture(book)).launchAt,at);
  assert.throws(()=>make({earliestActivation:opensAt-1}));
});

test('u64 aggregate overflow and invalid changes leave both wallet and sums untouched',()=>{
  const lab=make({reference:{observedAt:opensAt,usdMicrosPerSol:3n}}),book=lab.public;
  const {maxCommit}=book.policy.terms;
  const count=Number(U64/maxCommit);
  fill(lab,count,()=>maxCommit);
  const last=lab.admit('overflow');
  unchanged(book,()=>last.deposit(0,maxCommit));
  assert.equal(book.summary().positions,count);
  last.deposit(0,book.policy.terms.minCommit);
  assert.equal(book.summary().positions,count+1);
});
