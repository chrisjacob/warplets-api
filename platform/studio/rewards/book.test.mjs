import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ParticipationBook, encodeEvent, decodeEvent } from './book.mjs';
import { Pool, STAKE_POLICY } from './pool.mjs';
import { DAY, RESERVES, TOKEN, SUPPLY, budget, emissionEnd, emitted } from '../economics.mjs';

const start=Date.parse('2026-12-13T15:00:00Z')/1000;
const second=start+31*DAY;
const end=emissionEnd(start);
const price=10_000_000n;
const founder='J';
const hash=s=>createHash('sha256').update(s).digest('hex');
const traits={model:'A',backdrop:'B',symbol:'C'};
const fields=(wallet,amount,meme='one')=>({wallet,amount,meme});
function fixture() {
  let slot=1;
  const book=new ParticipationBook({founder});
  const events=[];
  const make=(kind,at,value={})=>({kind,at,eventId:'event'+slot,slot:slot++,order:0,...value});
  function run(kind,at,value) {
    const event=make(kind,at,value);
    const receipt=book.apply(event);
    events.push(event);
    return receipt;
  }
  const open=(id,at,founding=false)=>run('open',at,{id,founding,priceLamports:price,...(founding?{opensAt:at}:{})});
  const launch=(id,at,successful=true)=>run('launch',at,{id,successful});
  const mint=(id,assetId,at,ticket=0,owner='Alice')=>run('mint',at,{id,assetId,owner,paidLamports:price,
    draw:{proofId:hash(assetId),ticket,attributes:traits}});
  const credit=(wallet,amount,at=start,source='received')=>run('credit',at,{...fields(wallet,amount),evidence:'tx'+slot,source});
  const claim=(assetId,amount,at,version=1,wallet='Alice')=>run('claimCard',at,{...fields(wallet,amount),assetId,version});
  open('one',start-1,true);
  return {book,run,open,launch,mint,credit,claim,events,make};
}
function conserved(pool) {
  if (pool.category==='stake') assert.equal(pool.toBurn,0n);
  assert.equal(pool.reserve,pool.future+pool.paid+pool.claimable+pool.roundingReserve+pool.toBurn+(pool.toTreasury??0n));
  assert.equal(pool.accrued,pool.earned+pool.roundingReserve+pool.toBurn+(pool.toTreasury??0n));
  assert.equal(pool.paid+pool.claimable,pool.earned);
}
test('pending founding mint, failed attempt, then prospective accrual after actual launch',()=>{
  const {book,launch,mint}=fixture();
  mint('one','A',start-1);
  launch('one',start,false);
  assert.equal(book.latestIndex,0);
  assert.throws(()=>book.audit('one',start),/No successful/);
  launch('one',second);
  assert.equal(book.cardBalance('one','A',second).claimable,0n);
  assert.equal(book.cardBalance('one','A',second+1).claimable,emitted('cards',second,second+1));
  assert.equal(book.audit('one',emissionEnd(second)).cards.earned,RESERVES.cards);
  assert.equal(book.audit('one',emissionEnd(second)).stake.toTreasury,RESERVES.stake);
});

test('zero-weight burn before mint, all active memes during 12h gap, independent token denominators',()=>{
  const {book,launch,mint,open}=fixture();
  launch('one',start);
  mint('one','A',start+DAY,500); // 2X
  const idle=budget('cards',start,start,start+DAY);
  assert.equal(book.audit('one',second).cards.toBurn,idle);
  open('two',second);
  launch('two',second);
  const delayed=second+DAY/2;
  assert.throws(()=>mint('two','B',delayed-1),/unavailable/);
  mint('two','B',delayed,500);
  for(const [meme,activation,empty] of [['one',start,idle],['two',second,0n]]) {
    const gap=emitted('cards',activation,delayed)-empty;
    assert.equal(book.cardBalance(meme,'A',delayed).earned,gap);
    assert.equal(book.cardBalance(meme,'B',delayed).earned,0n);
    const later=delayed+DAY;
    const after=budget('cards',activation,delayed,later);
    assert.equal(book.cardBalance(meme,'A',later).earned,gap+after/2n);
    assert.equal(book.cardBalance(meme,'B',later).earned,after/2n);
    conserved(book.audit(meme,later).cards);
  }
  open('failed',second+DAY);
  launch('failed',second+DAY,false);
  assert.equal(book.latestIndex,2);
  open('three',second+2*DAY);
  launch('three',second+2*DAY);
  assert.equal(book.cardBalance('two','A',second+3*DAY).weight,0n);
  assert.equal(book.cardBalance('three','B',second+3*DAY).earned,emitted('cards',second+2*DAY,second+3*DAY));
});

test('NFT claim before and after transfer and retirement uses current owner, version and lifetime paid',()=>{
  const {book,run,launch,mint,open,claim}=fixture();
  launch('one',start);
  mint('one','A',start);
  const due=book.cardBalance('one','A',second).claimable;
  claim('A',due/3n,second);
  open('two',second);
  launch('two',second);
  run('transfer',second,{assetId:'A',from:'Alice',to:'Bob',version:1});
  assert.throws(()=>claim('A',1n,second,1),/Owner/);
  assert.throws(()=>claim('A',1n,second,1,'Bob'),/version/);
  assert.equal(book.cardBalance('one','A',end).earned,due);
  const remaining=due-due/3n;
  const receipt=claim('A',remaining,end,2,'Bob');
  assert.equal(book.stakeBalance('one','Bob',end).liquid,remaining);
  assert.throws(()=>claim('A',1n,end,2,'Bob'),/Insufficient/);
  assert.equal(book.cardBalance('one','A',end).claimable,0n);
  assert.equal(receipt.latestIndex,2);
  const audit=book.audit('one',end);
  assert.equal(audit.cards.toBurn,RESERVES.cards-due);
  conserved(audit.cards);
});

test('inactive pair upgrade reactivates primary only, without retroactive or pre-mint accrual',()=>{
  const {book,launch,mint,run,open}=fixture();
  launch('one',start);
  mint('one','A',start);
  mint('one','B',start);
  open('two',second);launch('two',second);
  const at=second+DAY;
  const before=book.cardBalance('one','A',at);
  assert.equal(before.weight,0n);
  const pair={primary:'A',secondary:'B',owner:'Alice',primaryVersion:1,secondaryVersion:1,
    paidUsd:1n,draw:{proofId:hash('upgrade'),ticket:0}};
  assert.throws(()=>run('upgrade',at,{...pair,paidUsd:2n}),/fee/);
  assert.deepEqual(book.cardBalance('one','A',at),before);
  run('upgrade',at,pair);
  assert.equal(book.cardBalance('two','A',at).weight,2n);
  assert.equal(book.cardBalance('two','B',at).weight,0n);
  assert.equal(book.audit('two',at).cards.toBurn,emitted('cards',second,at));
  assert.equal(book.cardBalance('one','A',at+DAY).earned,before.earned+budget('cards',start,at,at+DAY));
  assert.equal(book.cardBalance('one','B',at+DAY).earned,before.earned);
  conserved(book.audit('one',end).cards);
});

test('claimed principal only, founder disclosure, partial and full unstake, empty intervals and reward restake',()=>{
  const {book,run,launch,mint,credit}=fixture();
  launch('one',start);
  mint('one','A',start,999,founder); // 10X has no influence on Stake
  assert.throws(()=>run('stake',start,fields('A',1n)));
  assert.throws(()=>run('credit',start,{...fields('A',1n),source:'unvested',evidence:'p'}));
  const at=start+DAY;
  credit(founder,2n*TOKEN,at);
  credit('A',6n*TOKEN,at);
  run('stake',at,fields(founder,2n*TOKEN));
  run('stake',at,fields('A',6n*TOKEN));
  assert.throws(()=>run('stake',at,fields('A',1n)));
  const checkpoint=at+DAY;
  const interim=book.audit('one',checkpoint);
  const gross=budget('stake',start,at,checkpoint);
  assert.ok(interim.founder.founder);
  assert.ok(gross/4n-interim.founder.earned<=1n);
  assert.ok(gross*3n/4n-book.stakeBalance('one','A',checkpoint).earned<=1n);
  run('unstake',checkpoint,fields('A',4n*TOKEN));
  const later=checkpoint+DAY;
  const amount=book.stakeBalance('one','A',later).claimable;
  run('claimStake',later,fields('A',amount));
  assert.throws(()=>run('claimStake',later,fields('A',1n)));
  run('stake',later,fields('A',amount));
  run('unstake',later,fields('A',2n*TOKEN+amount));
  assert.throws(()=>run('unstake',later,fields('A',1n)));
  run('unstake',later,fields(founder,2n*TOKEN));
  const final=book.audit('one',end);
  assert.equal(final.stake.weight,0n);
  assert.equal(final.stake.toTreasury,emitted('stake',start,at)+budget('stake',start,later,end));
  assert.equal(final.liquid,8n*TOKEN+amount);
  assert.throws(()=>run('stake',end,fields('A',1n)));
  run('claimStake',end,fields(founder,final.founder.claimable));
  conserved(book.audit('one',end).stake);
});

test('monotone replay, immutable receipts, no repeated funding evidence or retroactive balance',()=>{
  const {book,run,make,events,credit,launch}=fixture();
  launch('one',start);
  const first=credit('A',TOKEN);
  const entry=events.at(-1);
  assert.equal(book.apply(entry),first);
  assert.throws(()=>book.apply({...entry,amount:9n}),/Conflicting/);
  assert.throws(()=>run('credit',start,{...fields('A',1n),source:'received',evidence:entry.evidence}),/already/);
  assert.throws(()=>book.apply({...entry,eventId:'later'}),/ambiguous/);
  assert.throws(()=>book.apply(make('stake',start,{...fields('A',1n),extra:'X'})),/fields/);
  const stake=make('stake',start+DAY,fields('A',TOKEN));
  book.apply(stake);
  assert.throws(()=>book.stakeBalance('one','A',start));
  const other=new ParticipationBook({founder});
  for(const event of [...events,stake])other.apply(decodeEvent(JSON.parse(JSON.stringify(encodeEvent(event)))));
  assert.deepEqual(other.audit('one',end),book.audit('one',end));
});

test('a payment cannot reappear as a credit, claim or returned principal under another identity',()=>{
  const {book,launch,mint,open,run,credit}=fixture();
  mint('one','A',start-1,489); // 2X stays active at the second launch.
  launch('one',start);
  open('two',start);
  launch('two',start);
  credit('Alice',TOKEN);
  run('stake',start,fields('Alice',TOKEN));
  const at=start+DAY;
  const account=fields('Alice',1n);
  const external={...account,source:'received'};
  for (const kind of ['claimCard','claimStake','unstake']) {
    const details=kind==='claimCard'?{...account,assetId:'A',version:1}:account;
    const signature=kind+'-payment';
    const paid=run(kind,at,{...details,eventId:signature});
    const after=book.audit('one',at);
    assert.throws(()=>run('credit',at,{...external,evidence:signature}),/already recorded/);
    assert.throws(()=>run('credit',at,{...external,wallet:'Bob',meme:'two',evidence:signature}),/already recorded/);
    assert.deepEqual(book.audit('one',at),after);
    assert.equal(book.stakeBalance('two','Bob',at).liquid,0n);

    const evidence=kind+'-credit';
    run('credit',at,{...external,evidence});
    const before=book.audit('one',at);
    assert.throws(()=>run(kind,at,{...details,eventId:evidence}),/already recorded/);
    assert.deepEqual(book.audit('one',at),before);
    assert.equal(paid.result.liquid,after.liquid);
  }
  assert.equal(book.stakeBalance('one','Alice',at).liquid,6n);
  assert.throws(()=>run('stake',at,fields('Alice',7n)),/available/);
  // A rejected payment cannot reserve its identity or prevent a valid retry.
  assert.throws(()=>run('unstake',at,{...fields('Alice',TOKEN),eventId:'fresh'}),/Insufficient/);
  run('credit',at,{...external,eventId:'fresh',evidence:'fresh'});
  assert.equal(book.stakeBalance('one','Alice',at).liquid,7n);
});

test('fixed-point accumulator matches exact rational reference within one atom, reads cannot harvest dust',()=>{
  const pool=new Pool('stake',start);
  const weights=new Map();
  const claimed=new Map();
  const exact=new Map();
  let seed=251;
  for(let step=0;step<500;step++) {
    seed=(seed*48271)%2147483647;
    const at=start+step*79;
    const wallet=String(seed%7);
    const weight=BigInt((seed%11))*TOKEN;
    pool.setWeight(wallet,weight,at);
    weights.set(wallet,weight);
    const total=[...weights.values()].reduce((s,w)=>s+w,0n);
    const delta=budget('stake',start,at,at+79);
    for(const [key,balance] of weights) {
      if (!total) continue;
      const [numerator,denom]=exact.get(key)??[0n,1n];
      const n=numerator*total + balance*delta*denom;
      const d=total*denom;
      let a=n,b=d;
      while(b)[a,b]=[b,a%b];
      exact.set(key,[n/a,d/a]);
      const position=pool.position(key,at+79);
      assert.ok(n/d>=position.earned && n/d-position.earned<=1n);
      const paid=position.claimable/2n;
      if (paid) pool.pay(key,paid,at+79);
      claimed.set(key,paid+(claimed.get(key)??0n));
      assert.equal(pool.position(key,at+79).paid,claimed.get(key));
    }
    conserved(pool.audit(at+79));
  }
  assert.throws(()=>pool.setWeight('over',SUPPLY+1n,end));
  conserved(pool.audit(end));
});

test('external credit evidence cannot fund principal from ring-fenced reserves',()=>{
  const {book,run,credit,launch}=fixture();
  launch('one',start);
  assert.throws(()=>credit('A',SUPPLY/100n+1n,start,'claimed-presale'),/presale allocation/);
  assert.throws(()=>run('credit',start,{...fields('A',RESERVES.earn+1n),source:'claimed-earn',evidence:'E'}),/Earn reserve/);
  assert.throws(()=>run('credit',start,{...fields('A',SUPPLY),source:'received',evidence:'T'}),/encroach/);
  assert.equal(book.audit('one',start).credited,0n);
});

test('claimed amounts cannot outrun per-wallet and whole reserve vesting or first emissions',()=>{
  const {book,run,credit,launch}=fixture();
  launch('one',start);
  assert.throws(()=>credit('A',1n,start,'claimed-presale'),/vested/);
  assert.throws(()=>run('credit',start,{...fields('A',1n),source:'claimed-earn',evidence:'E'}),/Earn reserve/);
  assert.throws(()=>credit('A',RESERVES.liquidity+1n),/encroach/);
  const at=start+15*DAY;
  const halfCap=SUPPLY/200n;
  for(let i=0;i<40;i++) credit('W'+i,halfCap,at,'claimed-presale');
  assert.throws(()=>credit('W0',1n,at,'claimed-presale'),/allocation cap/);
  assert.throws(()=>credit('W40',1n,at,'claimed-presale'),/vested presale reserve/);
  assert.equal(book.audit('one',at).credited,RESERVES.presale/2n);
});

test('closed Card pools report zero current weight while liquid stake remains withdrawable',()=>{
  const {book,run,mint,credit,launch}=fixture();
  launch('one',start);
  mint('one','A',start);
  credit('A',1n);
  run('stake',start,fields('A',1n));
  const closed=book.cardBalance('one','A',end+1);
  assert.equal(closed.weight,0n);
  assert.equal(book.audit('one',end).cards.weight,0n);
  assert.equal(book.audit('one',end).stake.weight,1n);
  mint('one','B',end+1);
  assert.deepEqual(book.cardBalance('one','A',end+1),closed);
  run('unstake',end+1,fields('A',1n));
  assert.equal(book.stakeBalance('one','A',end+1).liquid,1n);
});

test('T20 · ten UTC calendar months clamp across February and preserve partial periods exactly',()=>{
  assert.equal(STAKE_POLICY.emptyPool,'treasury');
  assert.equal(STAKE_POLICY.months,10);
  assert.equal(STAKE_POLICY.withdrawalLock,false);
  assert.equal(STAKE_POLICY.founderSeedDisclosureRequired,true);
  assert.equal(STAKE_POLICY.independentMultisigRequired,true);
  assert.equal(STAKE_POLICY.automaticDisposition,false);
  assert.equal(STAKE_POLICY.executable,false);
  assert.throws(()=>new Pool('stake',start,'unknown'),/Unsupported/);
  for(const [year,day] of [[2026,28],[2027,29]]){
    const from=Date.UTC(year,3,30,23,59,17)/1000;
    const until=Date.UTC(year+1,1,day,23,59,17)/1000;
    assert.equal(emissionEnd(from),until);
    const pool=new Pool('stake',from);
    assert.equal(pool.audit(from).toTreasury,0n);
    assert.equal(pool.audit(from).treasuryDecision,'none');
    const first=from+43,last=until-17;
    pool.setWeight('one',TOKEN,first);
    // The first and last incomplete periods belong to Treasury. The middle
    // belongs only to the staker, even after the full principal exit.
    pool.setWeight('one',0n,last);
    const principal=pool.position('one',until);
    assert.equal(principal.weight,0n);
    assert.equal(principal.claimable,budget('stake',from,first,last));
    const idle=budget('stake',from,from,first)+budget('stake',from,last,until);
    const final=pool.audit(until);
    assert.equal(final.toTreasury,idle);
    assert.equal(final.treasuryDecision,'pending');
    assert.equal(final.toBurn,0n);
    assert.equal(final.roundingReserve,0n);
    assert.equal(idle+principal.claimable,RESERVES.stake);
    pool.pay('one',principal.claimable,until+DAY);
    assert.equal(pool.audit(until+DAY).toTreasury,idle);
    conserved(pool.audit(until+DAY));
  }
});

test('T20 · multi-holder rounding, earned balances and Card reserves never enter Treasury',()=>{
  const pool=new Pool('stake',start);
  pool.setWeight('a',TOKEN,start);
  pool.setWeight('b',2n*TOKEN,start);
  const exit=start+DAY;
  pool.setWeight('a',0n,exit);
  pool.setWeight('b',0n,exit);
  const paid=pool.position('b',exit).claimable;
  pool.pay('b',paid,exit+1);
  const final=pool.audit(end);
  assert.ok(final.roundingReserve>0n);
  assert.equal(final.toTreasury,budget('stake',start,exit,end));
  assert.equal(final.paid,paid);
  assert.equal(final.claimable,pool.position('a',end).claimable);
  assert.equal(final.toBurn,0n);
  assert.equal(final.future,0n);
  conserved(final);
  const cards=new Pool('cards',start).audit(end);
  assert.equal(cards.toBurn,RESERVES.cards);
  assert.equal(cards.toTreasury,undefined);
});
