import test from 'node:test';
import assert from 'node:assert/strict';
import {SOL} from '../economics.mjs';
import {label} from '../operators/demo.mjs';
import {closedSale,launch,sha} from './fixture.mjs';
import {reviewClose,reviewedBeneficiaries} from './clearance.mjs';
import {propose} from './propose.mjs';

async function run(t) {
  const context=await closedSale();
  t.after(()=>context.operator.dispose());
  return context;
}
const recover=operator=>operator.observe({saleId:'regular',kind:'recover',eventId:'recover',at:launch,
  finalized:true,noPool:true,recovered:120n*SOL});

test('signed opening, eligibility audit and full payout bytes agree on one frozen sale',async t=>{
  const {operator,opening,manifest,pins}=await run(t);
  const snapshot=operator.privateSettlement();
  snapshot.allocations[0].accepted++;
  const result=await reviewClose(operator,opening,[manifest],pins);
  assert.equal(result.quote,'120000000000');
  assert.equal(result.refunds,'970000000000');
  assert.equal(result.lpTokens,'400000000000000000');
  assert.equal(result.qualified,100);
  assert.equal(result.beneficiaries,100);
  assert.equal(result.manifestSha256,sha(manifest));
  assert.equal(result.executable,false);
  assert.equal(result.chainVerified,false);
  assert.equal(result.custodyVerified,false);
  assert.ok(Object.isFrozen(result));
  const wallets=reviewedBeneficiaries(operator,result,result.reviewDigest);
  assert.ok(Object.isFrozen(wallets));
  assert.ok(wallets.includes(label(101)));
  assert.ok(!JSON.stringify(result).includes(label(101)));
  assert.throws(()=>reviewedBeneficiaries(operator,{...result},result.reviewDigest));
  assert.throws(()=>reviewedBeneficiaries(operator,result,'0'.repeat(64)));
  const other=await run(t);
  assert.throws(()=>reviewedBeneficiaries(other.operator,result,result.reviewDigest));
  assert.equal(operator.demand().status,'awaiting-pool');
  recover(operator);
  assert.throws(()=>reviewedBeneficiaries(operator,result,result.reviewDigest));
  assert.throws(()=>operator.privateSettlement());
});

test('valid alternative ledger, altered pins and changed signed bytes cannot replace the sale',async t=>{
  const {operator,opening,manifest,pins,source}=await run(t);
  for (const patch of [{opensAt:pins.opensAt-1},{saleId:'other'},{closeId:'late'},{accessDigest:sha('access')},
    {registrySha256:sha('keys')},{ledgerSha256:sha('deposit')},{envelopeSha256:sha('price')},{mint:'abc'}]) {
    await assert.rejects(reviewClose(operator,opening,[manifest],{...pins,...patch}));
  }
  // Preserve aggregate demand and all economic totals but redirect a buyer.
  const redirected=source.replace(label(100),label(10000)).trimEnd().split('\n');
  const altered=redirected.shift()+'\n'+redirected.sort().join('\n')+'\n';
  const substituted=Buffer.from(await propose([Buffer.from(altered)]));
  await assert.rejects(reviewClose(operator,opening,[substituted],{...pins,ledgerSha256:sha(altered)}),/mismatch/);
  const changed=source.replace('10x-ledger-v2\tregular','10x-ledger-v2\tother');
  const other=Buffer.from(await propose([Buffer.from(changed)]));
  await assert.rejects(reviewClose(operator,opening,[other],{...pins,ledgerSha256:sha(changed)}),/mismatch/);
  opening.message[10]^=1;
  await assert.rejects(reviewClose(operator,opening,[manifest],pins));
  assert.equal(operator.demand().status,'awaiting-pool');
});

test('a recovery during streamed manifest verification invalidates the cut',async t=>{
  const {operator,opening,manifest,pins}=await run(t);
  async function* raced() {
    recover(operator);
    yield manifest;
  }
  await assert.rejects(reviewClose(operator,opening,raced(),pins),/Pending sale changed/);
  assert.equal(operator.demand().refund,1090n*SOL);
});
