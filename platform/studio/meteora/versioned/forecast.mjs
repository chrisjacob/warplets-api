// Counterexample fixture. Commit a prospective timestamp without activation
// evidence to find out what the underlying programs enforce independently.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {closedSale,launch} from '../../settlement/fixture.mjs';
import {reviewClose} from '../../settlement/clearance.mjs';
import {DAY,RESERVES,SOL} from '../../economics.mjs';
import {signerKey} from '../../../security/ed25519.mjs';
import {encodeRecordedLeafPayload} from '../../../claims/recorded-codecs.mjs';
import {buildPlan} from '../../vesting/tree.mjs';

const {mint,wallets}=JSON.parse(readFileSync(0,'utf8'));
const {operator,opening,pins,manifest}=await closedSale(mint,'regular',wallets);
try {
  const review=await reviewClose(operator,opening,[manifest],pins);
  const cut=operator.privateSettlement();
  assert.equal(cut.accepted,120n*SOL);
  assert.equal(review.beneficiaries,100);
  const start=launch, end=launch+30*DAY;
  const schedule={kind:'linear',startsAtSeconds:String(start),endsAtSeconds:String(end)};
  const rows=cut.allocations.map(({wallet,tokens})=>({
    wallet,tokens,payload:Buffer.from(encodeRecordedLeafPayload({
      claimantHex:Buffer.from(signerKey(wallet)).toString('hex'),amountUnits:String(tokens),schedule,
    })).toString('hex'),
  }));
  // Never mark the pending application book as activated or use these
  // forecast leaves with a real distributor. This input is VM-only.
  assert.equal(operator.demand().status,'awaiting-pool');
  process.stdout.write(JSON.stringify(buildPlan({start,end,total:RESERVES.presale,rows},review.closedAt,7)));
} finally {operator.dispose();}
