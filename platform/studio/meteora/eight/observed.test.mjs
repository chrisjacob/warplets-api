// A dependency-free audit of the recorded VM amounts. Regenerate with compare.py.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {RESERVES,SOL,sum} from '../../economics.mjs';
import {compare,examples} from '../../settlement/cases.mjs';

const native=readFileSync(new URL('./observed.tsv',import.meta.url));
const {inputs,expected}=await examples();
const parse=text=>text.trimEnd().split('\n').slice(1).map(line=>line.split('\t'));
const actual=parse(native.toString('ascii')),target=parse(expected),orders=parse(inputs);

test('all 379 recorded native rows compare in canonical order and 300 differ',async()=>{
  assert.equal(createHash('sha256').update(native).digest('hex'),
    '91223794ea1e1f3160727d6e308a67c3d305e76250869721b72bcef9a6be8413');
  assert.deepEqual(await compare([native]),{scope:'synthetic arithmetic only',cases:8,walletRows:379,
    differences:300,first:{scenario:'mixed',wallet:'w001',column:'accepted_lamports'},executable:false});
});

test('native balance deltas reconcile both vaults and each wallet, including pre-close withdrawals',()=>{
  // Measured creator SOL, quote residual, token residual, claims above 10M,
  // differences from Studio in retained quote and in token units respectively.
  const observations={
    mixed:[400n,90n,20n,10,100,100],
    rounding:[400n,1n,31n,0,1,41],
    tooFew:[78n,0n,16n,39,39,39],
    lostAccess:[40n,0n,0n,0,40,40],
    exactFloor:[40n,0n,0n,0,0,0],
    belowFloor:[0n,0n,0n,0,0,0],
    withdrawExact:[400n,9n,5n,39,40,40],
    withdrawOneMore:[400n,9n,25n,39,40,40],
  };
  for(const [name,[creator,quoteDust,tokenDust,above,quoteChanges,tokenChanges]] of Object.entries(observations)){
    const rows=[];
    for(const [i,[scenario,wallet,gross,withdrawn]] of orders.entries()) {
      if(name!==scenario)continue;
      assert.deepEqual(actual[i].slice(0,2),[name,wallet]);
      const [retained,refund,tokens]=actual[i].slice(2).map(BigInt);
      const net=BigInt(gross)-BigInt(withdrawn);
      assert.equal(retained+refund,net);
      rows.push({net,retained,refund,tokens,quoteChanged:actual[i][2]!==target[i][2],
        tokenChanged:actual[i][4]!==target[i][4]});
    }
    const total=sum(rows.map(r=>r.net));
    const distributed=creator?RESERVES.presale:0n;
    assert.ok(total>0n);
    assert.equal(sum(rows.map(r=>r.retained)),creator*SOL+quoteDust);
    assert.equal(sum(rows.map(r=>r.tokens))+tokenDust,distributed);
    assert.equal(rows.filter(r=>r.tokens>RESERVES.presale/40n).length,above);
    assert.equal(rows.filter(r=>r.quoteChanged).length,quoteChanges);
    assert.equal(rows.filter(r=>r.tokenChanged).length,tokenChanges);
    // Check the deposit-share floor hypothesis against observed balances.
    for(const row of rows) {
      assert.equal(row.refund,(total-creator*SOL)*row.net/total);
      assert.equal(row.tokens,distributed*row.net/total);
    }
  }
});

test('native amounts are identical for two 40 SOL books that differ only in final eligibility',()=>{
  const select=(rows,name)=>rows.filter(row=>row[0]===name).map(row=>row.slice(1));
  assert.deepEqual(select(actual,'lostAccess'),select(actual,'exactFloor'));
  assert.notDeepEqual(select(target,'lostAccess'),select(target,'exactFloor'));
  assert.deepEqual(select(orders,'lostAccess').filter(row=>row.at(-1)==='0'),
    [['w040','1000000000','0','0']]);
});

test('a zero native refund can hide unpaid principal and an exact refund can hide a wrong allocation',()=>{
  const rows=actual.map(([name,wallet,,paid,units],i)=>{
    const [book,subject,,due,approved]=target[i];
    assert.deepEqual([name,wallet],[book,subject]);
    return {name,paid:BigInt(paid),due:BigInt(due),tokensMatch:units===approved};
  });
  const zero=rows.filter(r=>!r.paid);
  const unpaid=zero.filter(r=>r.due>0n);
  assert.equal(zero.length,119);
  assert.equal(unpaid.length,79);
  assert.deepEqual([...new Set(unpaid.map(r=>r.name))],['tooFew','lostAccess']);
  assert.equal(sum(unpaid.map(r=>r.due)),118n*SOL);
  assert.equal(zero.filter(r=>!r.due&&r.tokensMatch).length,40);

  const positive=rows.filter(r=>r.paid>0n);
  assert.equal(positive.length,260);
  assert.equal(positive.filter(r=>r.paid<r.due).length,90);
  assert.equal(positive.filter(r=>r.paid>r.due).length,91);
  const exact=positive.filter(r=>r.paid===r.due);
  assert.equal(exact.filter(r=>!r.tokensMatch).length,40);
  assert.equal(exact.filter(r=>r.tokensMatch).length,39);
});
