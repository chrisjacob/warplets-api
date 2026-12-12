// Decode the actual Core account at each local cut before projecting the
// synthetic level, launch age, holder histories and opening price.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {withdrawalSale,opensAt} from '../../settlement/failure.mjs';
import {reviewClose,reviewRefunds} from '../../settlement/clearance.mjs';
import {refundDigest} from '../../settlement/refunds.mjs';
import {SOL} from '../../economics.mjs';

const sdk=createRequire(new URL('../../cards/probes/package.json',import.meta.url));
const core=sdk('@metaplex-foundation/mpl-core');
const {publicKey}=sdk('@metaplex-foundation/umi');
const {wallets,asset,successor,mint,collection,cuts,net}=JSON.parse(readFileSync(0,'utf8'));
const original=wallets[40];
const owners=cuts.map(({data,program,slot,at},i)=>{
  assert.equal(program,core.MPL_CORE_PROGRAM_ID);
  assert.equal(slot,[500000010,500000012,500000013][i]);
  assert.equal(at,[opensAt,opensAt+2,opensAt+2*86400][i]);
  const card=core.deserializeAssetV1({publicKey:publicKey(asset),data:Buffer.from(data,'base64'),
    owner:publicKey(program),executable:false,lamports:0n,rentEpoch:0n});
  assert.deepEqual(card.updateAuthority,{type:'Collection',address:collection});
  return card.owner;
});
assert.equal(owners[0],original);
const transferred=owners[1]===successor;
assert.deepEqual(owners,[original,transferred?successor:original,transferred?successor:original]);
const {operator,opening,manifest,pins}=await withdrawalSale({wallets,asset,successor,mint,transferred});
try {
  const demand=operator.demand();
  assert.equal(demand.current,40n*SOL);
  assert.equal(demand.peak,41n*SOL+1n);
  const cut=transferred?operator.privateRefundCut():operator.privateSettlement();
  const amounts=new Map(cut.allocations.map(row=>[row.wallet,Number(row.committed)]));
  assert.deepEqual(wallets.map(wallet=>amounts.get(wallet)),net);
  if (transferred) {
    const report=await reviewRefunds(operator,opening,[manifest],pins,refundDigest(pins.fundingDigest,[]));
    assert.equal(report.outstanding,String(40n*SOL));
    assert.equal(report.qualified,39);
    assert.equal(operator.balance(original,cut.closedAt).refundable,SOL);
  } else {
    const report=await reviewClose(operator,opening,[manifest],pins);
    assert.equal(report.quote,String(40n*SOL));
    assert.equal(report.qualified,40);
  }
  process.stdout.write(JSON.stringify({transferred,qualified:demand.qualifying,
    accepted:String(demand.accepted),refund:String(demand.refund)}));
} finally {operator.dispose();}
