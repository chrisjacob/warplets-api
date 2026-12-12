// Private deterministic simulation. Nothing here can release real funds.
// A trusted inspector pin is mandatory even in this local-only bridge.
import {reviewedBeneficiaries} from '../settlement/clearance.mjs';
import {digest,requireInput as check} from '../access/validation.mjs';
import {DAY,RESERVES,requireTime,compare} from '../economics.mjs';
import {TOKEN_CAP} from '../presale.mjs';
import {allocations,vestingPayload} from '../vesting/allocations.mjs';
import {checkActivation} from './evidence.mjs';
import {checkVestingClock} from './vesting-clock.mjs';

export function rehearseRelease({operator,review,reviewDigest,activation,receiptSha256,at,forecast}) {
  const receipt=structuredClone(activation);
  const beneficiaries=reviewedBeneficiaries(operator,review,reviewDigest);
  const {saleId,mint,quote,lpTokens,closedAt}=review;
  const proof=checkActivation(receipt,{saleId,mint,at,lpQuote:BigInt(quote),
    lpTokens:BigInt(lpTokens),receiptSha256});
  check(receipt.createdAt>=closedAt,'Pool created before close');
  // A conflicting forecast vetoes the transition. Never use it to select
  // beneficiaries, amounts, or the root. Rebuild from the reviewed book.
  const proposed=structuredClone(forecast);
  if (proposed!==undefined) {
    checkVestingClock(proposed,proof.at);
    check(proposed.leaves.length===beneficiaries.length,'Wrong beneficiary count');
  }
  const finish=requireTime(at+30*DAY);
  let expected=0n;
  for (const [index,wallet] of [...beneficiaries].sort(compare).entries()) {
    const {tokens,claimed,released}=operator.balance(wallet,at);
    check(tokens>0n && tokens<=TOKEN_CAP && claimed===0n && released===0n,'Unexpected pending allocation');
    if (proposed) {
      const leaf=proposed.leaves[index];
      const exact=Object.hasOwn(leaf,'tokens')?
        !Object.hasOwn(leaf,'amount') && leaf.tokens===tokens:leaf.amount===String(tokens);
      check(leaf.wallet===wallet && exact &&
        leaf.payload===vestingPayload(wallet,tokens,at,finish),'Vesting leaf differs from reviewed beneficiary');
    }
    expected+=tokens;
  }
  check(beneficiaries.length>=40 && expected===RESERVES.presale,'Incomplete beneficiary set');

  // Synchronous transition of a disposable offline ledger only. The flags model
  // an assumed success case. They are never a certificate of cluster finality.
  const observation=operator.observe({saleId,eventId:'simulatedPool',kind:'activate',at,
    lpQuote:proof.lpQuote,lpTokens:proof.lpTokens,permanentlyLocked:true,authoritiesRevoked:true,finalized:true});
  check(observation.sale?.status==='launched','Simulation did not activate');
  const plan=allocations(operator,beneficiaries);
  const planDigest=digest(['studio.vesting.simulation.v1',reviewDigest,receiptSha256,
    plan.start,plan.end,plan.rows.map(row=>row.payload)]);
  return Object.freeze({saleId,reviewDigest,receiptSha256,planDigest,beneficiaries:plan.rows.length,
    acceptedLamports:quote,refundLamports:review.refunds,vestingAtoms:String(plan.total),
    startsAt:plan.start,endsAt:plan.end,simulation:true,chainVerified:false,custodyVerified:false,executable:false});
}
