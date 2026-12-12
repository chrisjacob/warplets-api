import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {encode58} from '../../../server/base58.mjs';
import {rankHolders} from '../holders.mjs';
import {auditWhitelist} from '../audit.mjs';
import {applyWhitelist,initWhitelist,lookupEligibility,ownHolderRank,previewWhitelist} from '../whitelist.mjs';
import {openingHash,recordHash,cutHash,replayHistory,MAX_POSITIONS,MAX_MOVES} from './replay.mjs';

const day=86_400_000,snapshotMs=1_730_000_000_000,slot=60,launchId='third';
const age=days=>snapshotMs-days*day;
const [a,b,c,d]=[1,2,3,4].map(n=>encode58(Buffer.alloc(32,n)));
const units=tokens=>String(BigInt(tokens)*1_000_000_000n);
const balance=(wallet,tokens=0,locked=0)=>({wallet,walletUnits:units(tokens),
  stakedUnits:'0',unvestedUnits:units(locked)});
const transfer=(from,to,units,meme='first')=>({meme,kind:'transfer',from,to,units});
const change=(kind,wallet,amount)=>({meme:'first',kind,wallet,units:units(amount)});
const tx=(sequence,slot,days,moves,txIndex=0)=>({sequence,slot,atMs:age(days),txIndex,
  eventId:'tx-'+sequence,finalized:true,moves});

function fixture() {
  const opening={launchId,slot:10,atMs:age(100),finalized:true,fromInception:true,
    registrations:[a,b,c,d].map(wallet=>({wallet,registeredAtMs:wallet===a?snapshotMs:age(1)})),
    memes:[
      {meme:'first',decimals:9,balances:[balance(a,110_000),balance(b),balance(c,10_000),balance(d,9_999,1_000_000)]},
      {meme:'second',decimals:0,balances:[a,b,c,d].map(wallet=>balance(wallet))},
    ]};
  const records=[
    tx(1,11,90,[transfer(null,a,'1000000','second')]),
    tx(2,20,70,[change('stake',a,110_000)]),
    tx(3,30,30,[change('unstake',a,110_000),transfer(a,c,units(110_000)),transfer(c,a,units(110_000))]),
    tx(4,40,10,[transfer(a,b,units(10_000))]),
    tx(5,41,9,[change('claim',d,1)]),
    tx(6,50,2,[transfer(c,null,'1')],7),
    tx(7,50,2,[transfer(null,c,'1')],8),
    tx(8,slot,0,[change('stake',a,100_000)]),
  ];
  return {opening,records,cut:{snapshotMs,slot,finalized:true,complete:true,count:records.length}};
}

// In this synthetic fixture the independent producer retains both pins.
// Altered evidence must still match those original values unless a test
// explicitly exercises structural checks against freshly pinned bad facts.
function pins({opening,records,cut}) {
  const openingSha256=openingHash(opening);
  const transcriptSha256=cutHash(records.reduce(recordHash,openingSha256),cut);
  return {launchId,slot,snapshotMs,openingSha256,transcriptSha256};
}
function replay(capture) {return replayHistory(capture,pins(capture));}

test('late registration backfills historical memes, atomic stake and transfers, no inherited clock',()=>{
  const capture=fixture(),expected=pins(capture);
  const {snapshot,ranks,executable}=replayHistory({...capture,records:capture.records.values()},expected);
  assert.equal(executable,false);
  assert.deepEqual(replayHistory(structuredClone(capture),expected),{snapshot,ranks,executable});
  assert.equal(snapshot.evidence,expected.transcriptSha256);
  assert.deepEqual(ranks,rankHolders(snapshot.histories,snapshotMs));
  assert.deepEqual(ranks.map(({wallet,meme,days,scoreQuarters})=>[wallet,meme,days,scoreQuarters]),
    [[a,'second',90,540],[b,'first',10,40]]);
  const first=snapshot.histories.filter(h=>h.meme==='first');
  const [owner,recipient,dipped,locked]=first;
  assert.equal(owner.registeredAtMs,snapshotMs);
  assert.equal(owner.events.length,5);
  assert.equal(owner.events[1].stakedUnits,units(110_000));
  assert.equal(owner.events[2].walletUnits,units(110_000));
  assert.equal(owner.events.at(-1).stakedUnits,units(100_000));
  assert.equal(owner.events.at(-1).walletUnits,'0');
  assert.equal(recipient.events.at(-1).walletUnits,units(10_000));
  assert.equal(rankHolders(first,snapshotMs)[0].scoreQuarters,500);
  assert.deepEqual(dipped.events.slice(-2).map(e=>e.atMs),[age(2),age(2)]);
  assert.equal(dipped.events.at(-2).walletUnits,String(BigInt(units(10_000))-1n));
  assert.equal(locked.events.at(-1).unvestedUnits,units(999_999));
  assert.equal(locked.events.at(-1).walletUnits,units(10_000));
  assert.deepEqual(rankHolders([dipped,locked],snapshotMs),[]);
});

test('a one-atom dip within one second changes a tier while a round trip inside one transaction does not',()=>{
  const capture=fixture();
  const firstScore=()=>{
    const {histories}=replay(capture).snapshot;
    return rankHolders([histories[0]],snapshotMs)[0];
  };
  capture.records[5].moves=[transfer(a,null,'1')];
  capture.records[6].moves=[transfer(null,a,'1')];
  assert.equal(firstScore().days,100);
  assert.equal(firstScore().boosterQuarters,4);
  capture.records[5].moves.push(...capture.records[6].moves);
  capture.records[6].moves=[transfer(null,b,'1')];
  assert.equal(firstScore().boosterQuarters,5);
  capture.records[3].atMs++;
  assert.equal(replay(capture).ranks.some(r=>r.wallet===b),false);
});

test('omitted dip and recovery, changed opening, different movement and changed cut break original pins',()=>{
  const capture=fixture(),trusted=pins(capture);
  const mutate=fn=>{
    const changed=structuredClone(capture);
    fn(changed);
    assert.throws(()=>replayHistory(changed,trusted),/pin mismatch/);
  };
  mutate(x=>{x.opening.registrations[0].registeredAtMs--;});
  mutate(x=>{x.opening.memes[0].balances[0].walletUnits=units(110_001);});
  mutate(x=>{x.records[1].eventId='fork';});
  mutate(x=>{x.records[2].moves[1].units=x.records[2].moves[2].units=units(100_000);});
  mutate(x=>{x.records.splice(5,2);x.records[5].sequence=6;x.cut.count=6;});
  assert.throws(()=>replayHistory(capture,{...trusted,slot:slot+1}),/Stale/);
  assert.throws(()=>replayHistory(capture,{...trusted,snapshotMs:snapshotMs+1}),/Stale/);
  assert.throws(()=>replayHistory(capture,{...trusted,launchId:'another'}),/opening/);
});

test('missing, duplicate, conflicting, nonfinal, reordered and stale evidence fails even if repinned',()=>{
  for(const alter of [
    x=>x.records.splice(1,1),x=>x.records.pop(),x=>x.records.reverse(),
    x=>{x.records[5]=structuredClone(x.records[4]);},
    x=>{x.records[6].eventId=x.records[5].eventId;},
    x=>{x.records[6].txIndex=7;},x=>{x.records[6].txIndex=6;},x=>{x.records[6].atMs++;},
    x=>{x.records[1].slot=10;},x=>{x.records[3].atMs=age(31);},x=>{x.records.at(-1).slot++;},
    x=>{x.records.at(-1).atMs--;},x=>{x.records[0].finalized=false;},
    x=>{x.cut.finalized=false;},x=>{x.cut.complete=false;},x=>{x.opening.fromInception=false;},
    x=>{x.opening.finalized=false;},x=>{x.opening.registrations[0].registeredAtMs++;},
    x=>{x.opening.registrations[1].wallet=a;},x=>{x.opening.memes[1].meme='first';},
    x=>{x.opening.memes[1].balances.pop();},x=>{x.opening.memes[1].balances[0].wallet=b;},
  ]) {
    const changed=fixture();
    alter(changed);
    assert.throws(()=>replay(changed),TypeError);
  }
});

test('invalid balances or routes fail the whole capture without mutating inputs',()=>{
  const capture=fixture();
  for(const invalid of [
    transfer(a,a,'1'),transfer(a,null,'01'),transfer(null,b,'0'),transfer(a,b,'1','unknown'),
    transfer(a,'unknown','1'),transfer(d,b,units(10_000)),transfer(null,b,units(1_000_000_000)),
    change('stake',null,1),change('unstake',b,1),change('claim',d,1_000_001),change('stake',d,10_000),
  ]) {
    const changed=structuredClone(capture);
    changed.records[0].moves.push(invalid);
    const before=structuredClone(changed);
    assert.throws(()=>replay(changed),TypeError);
    assert.deepEqual(changed,before);
  }
  capture.opening.memes[0].balances[1].walletUnits=units(1_000_000_000);
  assert.throws(()=>replay(capture),/exceed original supply/);
});

test('movement and registry bounds, explicit empty registry and finalized quiet period',()=>{
  const capture=fixture();
  const expected=pins(capture);
  const {opening,records,cut}=capture;
  assert.throws(()=>replayHistory({...capture,cut:{...cut,count:MAX_MOVES+1}},expected),TypeError);
  records[0].moves=Array(17).fill(transfer(null,b,'1'));
  assert.throws(()=>replay(capture),/batch size/);
  opening.registrations=Array(MAX_POSITIONS).fill(opening.registrations[0]);
  assert.throws(()=>replayHistory(capture,expected),/Too many wallet/);
  opening.registrations=[];
  for(const meme of opening.memes) meme.balances=[];
  records.length=0;
  cut.count=0;
  assert.throws(()=>replay(capture),/empty registry/);
  opening.emptyAttested=true;
  const {snapshot}=replay(capture);
  assert.equal(snapshot.complete,true);
  assert.equal(snapshot.emptyAttested,true);
  assert.deepEqual(snapshot.histories,[]);
  const quiet=fixture();
  quiet.records=[];
  quiet.cut.count=0;
  assert.equal(replay(quiet).ranks[0].days,100);
});

test('review, apply and audit the projected static snapshot in an isolated regular whitelist',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  initWhitelist(db);
  const {snapshot,ranks}=replay(fixture());
  const envelope={launchId,kind:'regular',operator:'fixture'};
  const observe={...envelope,requestId:'card-cut',expectedVersion:0,action:'observe',slot,
    latestIndex:2,at:snapshotMs/1000,cards:[],complete:true,emptyAttested:true,evidence:'no-cards'};
  applyWhitelist(db,observe,previewWhitelist(db,observe).digest);
  const command={...envelope,requestId:'static-cut',expectedVersion:1,action:'snapshot',...snapshot};
  const reviewed=previewWhitelist(db,command);
  assert.equal(lookupEligibility(db,launchId,a).eligible,false);
  assert.throws(()=>applyWhitelist(db,{...command,evidence:'other'},reviewed.digest),/Review digest/);
  const receipt=applyWhitelist(db,command,reviewed.digest);
  assert.deepEqual(receipt,reviewed);
  assert.deepEqual(applyWhitelist(db,command,reviewed.digest),reviewed);
  assert.deepEqual(auditWhitelist(db,launchId),reviewed);
  assert.equal(receipt.ranked,ranks.length);
  assert.deepEqual(ownHolderRank(db,launchId,a),{rank:1,score:135});
  assert.deepEqual(ownHolderRank(db,launchId,b),{rank:2,score:10});
  assert.equal(lookupEligibility(db,launchId,c).eligible,false);
  assert.equal(lookupEligibility(db,launchId,d).eligible,false);
  assert.throws(()=>previewWhitelist(db,{...command,expectedVersion:2,requestId:'later'}),/static/);
});
