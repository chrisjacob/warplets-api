// Private simulation only. Authenticating these local inputs does not put an
// operator in control of real funds or bind a program to a settlement root.
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { digest, fields, requireInput as check, walletKey } from '../access/validation.mjs';
import { openingReviewer } from '../oracle/opening.mjs';
import { checkFunding } from './funding.mjs';
import { checkRefunds } from './refunds.mjs';
import { verify } from './verify.mjs';
import { encode } from './format.mjs';
import { FoundingRehearsal } from '../operators/founding.mjs';
import { RegularRehearsal } from '../operators/regular.mjs';

const hex = value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const issued=new WeakMap();

// Closed synthetic sale. The access version and independent input pins
// are local trust anchors supplied separately from the proposer and its output.
async function review(operator,opening,manifest,pins,refunding,refundPin) {
  const founding=operator instanceof FoundingRehearsal;
  check(founding || operator instanceof RegularRehearsal,'Expected a private sale');
  const trusted=structuredClone(pins);
  fields(trusted,['saleId','opensAt','closeId','accessDigest','fundingDigest','ledgerSha256','registrySha256','envelopeSha256','mint',
    ...(founding?['noticeDigest']:[])]);
  const {accessDigest,ledgerSha256,registrySha256,envelopeSha256,mint,closeId,saleId,opensAt}=trusted;
  check([accessDigest,trusted.fundingDigest,ledgerSha256,registrySha256,envelopeSha256].every(hex),'Invalid input pins');
  walletKey(mint);
  const cut=refunding?operator.privateRefundCut():operator.privateSettlement();
  const {terms,deadline,noticeDigest,noticeAt}=operator.terms;
  if (founding) check(hex(trusted.noticeDigest) && trusted.noticeDigest===noticeDigest,'Unreviewed founding notice');
  check(founding===operator.terms.founding && saleId===operator.terms.saleId &&
    opensAt===operator.terms.opensAt && closeId===cut.closeId &&
    cut.closedAt>=(founding?noticeAt:deadline),'Wrong sale or cutoff');
  const access=operator.audit();
  const kind=founding?'founding':'regular';
  check(access.kind===kind && access.digest===accessDigest && access.launchId===saleId && access.version===operator.version,
    'Unreviewed access history');
  const {funding,returns}=operator.privateHistory();
  const totals=checkFunding(funding,operator.terms,cut,operator.demand(),access.version,trusted.fundingDigest);
  const checkPrice=openingReviewer(opening.registry,{registrySha256,opensAt,reviewAt:opening.reviewAt});
  const price=await checkPrice(opening.message);
  check(envelopeSha256===price.envelopeSha256 && isDeepStrictEqual(price.terms,terms),
    'Sale does not use the pinned signed price');
  const result=await verify(manifest,ledgerSha256);
  // Rebuild the payout rows from independent sale state. The verifier already
  // bound its projected source rows to the separately retained net ledger digest.
  const hash=createHash('sha256');
  const beneficiaries=[];
  for (const {wallet,committed,eligible,accepted,refund,tokens} of cut.allocations) {
    walletKey(wallet);
    hash.update(encode([wallet,committed,Number(eligible),accepted,refund,tokens]));
    if (tokens) beneficiaries.push(wallet);
  }
  check(result.success===(cut.accepted>0n) && result.sale===saleId && result.cut===closeId &&
    result.mantissa===price.mantissa && result.exponent===price.exponent &&
    result.observedAt===price.observedAt && result.accepted===cut.accepted && result.refunds===cut.refund &&
    result.tokens===cut.lpTokens && result.allocationSha256===hash.digest('hex'),'Settlement evidence mismatch');
  const record={...trusted,...totals,version:access.version,closedAt:cut.closedAt,deadline,manifestSha256:result.manifestSha256,
    allocationSha256:result.allocationSha256,qualified:result.qualifying,beneficiaries:beneficiaries.length,
    quote:String(result.accepted),refunds:String(result.refunds),lpTokens:String(cut.lpTokens)};
  // No asynchronous gap between checking the current state and issuing a receipt.
  const flags={simulation:true,chainVerified:false,custodyVerified:false,executable:false};
  if (refunding) {
    check(operator.version===access.version && isDeepStrictEqual(returns,operator.privateHistory().returns),
      'Refund history changed during review');
    const summary=checkRefunds(operator,cut,returns,trusted,refundPin);
    return Object.freeze({...summary,saleId,closeId,fundingDigest:trusted.fundingDigest,
      manifestSha256:result.manifestSha256,qualified:result.qualifying,
      reviewDigest:digest(['studio.'+kind+'.refunds.v1',record,summary]),...flags});
  }
  check(result.success && operator.demand().status==='awaiting-pool' &&
    operator.version===access.version,'Pending sale changed');
  const receipt=Object.freeze({...record,reviewDigest:digest(['studio.'+kind+'.review.v2',record]),...flags});
  issued.set(receipt,{operator,beneficiaries:Object.freeze(beneficiaries)});
  return receipt;
}

export function reviewClose(operator,opening,manifest,pins) {
  return review(operator,opening,manifest,pins,false);
}

// Refund summaries never enter the release registry, including after rollback.
export function reviewRefunds(operator,opening,manifest,pins,refundPin) {
  return review(operator,opening,manifest,pins,true,refundPin);
}

// A deserialized receipt cannot recover authority. Rerun reviewClose on
// recovery with the original independently retained pins and observations.
export function reviewedBeneficiaries(operator,receipt,expectedDigest) {
  const record=issued.get(receipt);
  check(record && record.operator===operator && receipt.reviewDigest===expectedDigest &&
    operator.demand().status==='awaiting-pool' && operator.version===receipt.version,
    'Require the current reviewed sale and original digest');
  return record.beneficiaries;
}
