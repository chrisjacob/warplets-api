import test from 'node:test';
import assert from 'node:assert/strict';
import { studioHistory } from './history.mjs';
import { DAY, RESERVES, sum } from './economics.mjs';

const snapshot=studioHistory();

test('only payments made before transfer in the selected token are attributed to a seller',()=>{
  let positive=0, unpaidOnTransferred=0;
  for (const {id,cards} of snapshot.collections) for (const card of cards) {
    const sold=card.assetId===id+'-03';
    for (const {meme,beforeTransfer,paid} of card.rewards) {
      assert.equal(beforeTransfer,sold&&id===meme?paid:'0');
      if (BigInt(beforeTransfer)>0n) positive++;
      else if (sold) unpaidOnTransferred++;
    }
  }
  assert.equal(positive,11);
  assert.ok(unpaidOnTransferred>0);
});

test('each successful mint cohort anchors to a launch and skips the failed month',()=>{
  const {launches,collections,latestIndex,asOf}=snapshot;
  assert.deepEqual(studioHistory(),snapshot);
  assert.equal(snapshot.executable,false);
  assert.equal(snapshot.simulation,true);
  assert.equal(launches.length,12);
  assert.equal(latestIndex,11);
  const skipped=launches.filter(l=>!l.id);
  assert.equal(skipped.length,1);
  assert.equal(skipped[0].status,'Refunded');
  const successful=launches.filter(l=>l.id);
  assert.equal(successful.length,collections.length);
  for (const [i,c] of collections.entries()) {
    assert.equal(c.launchIndex,latestIndex-i);
    assert.equal(c.age,i);
    assert.equal(c.id,successful[i].id);
    assert.equal(c.opensAt,c.launchedAt+(c.id==='10X'?-DAY:DAY/2));
    assert.equal(c.launchedAt,successful[i].at);
    assert.equal(c.minted,c.cards.length);
    assert.equal(c.active,c.cards.filter(a=>a.level>c.age).length);
    assert.equal(c.holders,new Set(c.cards.map(a=>a.ownerLabel)).size);
    for (const card of c.cards) {
      assert.ok(card.mintedAt>=c.opensAt && card.mintedAt<=asOf);
      assert.equal(card.remaining,Math.max(card.level-i,0));
      assert.equal(card.canPair,i<10&&card.level<10);
    }
  }
});

test('all cross-token balances reconcile to their own public token reserve with no pooled conversion',()=>{
  const rewards=snapshot.collections.flatMap(c=>c.cards.flatMap(a=>a.rewards));
  for(const {id,cards} of snapshot.launches.filter(l=>l.id)) {
    const rows=rewards.filter(r=>r.meme===id);
    const paid=sum(rows.map(r=>BigInt(r.paid)));
    const due=sum(rows.map(r=>BigInt(r.claimable)));
    assert.equal(paid,BigInt(cards.paid));
    assert.equal(due,BigInt(cards.claimable));
    assert.equal(paid+due+BigInt(cards.toBurn)+BigInt(cards.roundingReserve),BigInt(cards.accrued));
    assert.equal(BigInt(cards.accrued)+BigInt(cards.future),RESERVES.cards);
  }
});

test('retirement preserves unpaid amounts and a late mint never earns old rewards',()=>{
  const oldest=snapshot.collections.at(-1);
  assert.equal(oldest.active,0);
  const card=oldest.cards[2];
  assert.equal(card.ownerLabel,'Collector F');
  assert.equal(card.status,'Reward Period Complete');
  assert.equal(card.version,2);
  assert.equal(card.rewards.length,2);
  assert.ok(BigInt(card.rewards[0].paid)>0n);
  assert.ok(BigInt(card.rewards[0].claimable)>0n);
  assert.deepEqual(oldest.cards.at(-1).rewards,[]);
  assert.equal(snapshot.launches.at(-1).status,'Emissions complete');
  assert.equal(snapshot.collections[1].cards[0].canPair,true);
  assert.equal(snapshot.collections[1].cards[0].weight,0);
  assert.ok(snapshot.collections[0].cards[2].rewards.length>1);
});
