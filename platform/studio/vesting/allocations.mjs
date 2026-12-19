// Trusted Sale replay only. Construct a single pre-claim snapshot immediately
// after activation. No transaction creation, RPC, signing or release authority.
import { signerKey } from '../../security/ed25519.mjs';
import { encodeRecordedLeafPayload } from '../../claims/recorded-codecs.mjs';
import { DAY, RESERVES, compare, requireTime } from '../economics.mjs';
import { TOKEN_CAP } from '../presale.mjs';
import { launchedEntitlements } from '../settlement/distributions.mjs';
import { requireInput as check } from '../access/validation.mjs';

// Encode parameters independently of the display row. Tree construction and
// preflight compare the actual program bytes against the reviewed entitlement.
export function vestingPayload(wallet, tokens, start, end) {
  check(typeof tokens === 'bigint' && tokens > 0n && tokens <= TOKEN_CAP, 'Invalid vesting amount');
  check(requireTime(end) === requireTime(start) + 30 * DAY, 'Invalid vesting interval');
  const claimantHex = Buffer.from(signerKey(wallet)).toString('hex');
  const schedule = { kind: 'linear', startsAtSeconds: String(start), endsAtSeconds: String(end) };
  const payload = encodeRecordedLeafPayload({ claimantHex, amountUnits: String(tokens), schedule });
  return Buffer.from(payload).toString('hex');
}

export function allocations(sale, beneficiaries) {
  const demand = sale.demand(() => false);
  const { status, launchedAt } = demand;
  check(status === 'launched' && launchedAt !== null, 'Requires successful activation');
  check(Array.isArray(beneficiaries) && beneficiaries.length >= 40 &&
    new Set(beneficiaries).size === beneficiaries.length, 'Expected unique funded beneficiaries');
  const book = launchedEntitlements(sale.privateLaunchedCut(), demand, sale.terms.deadline);
  const end = requireTime(launchedAt + 30 * DAY);
  let total = 0n;
  const rows = [...beneficiaries].sort(compare).map(wallet => {
    const { tokens, released, claimed, claimable, refund, pendingRefund } = sale.balance(wallet, launchedAt);
    const due = book.get(wallet);
    check(due && tokens === due.tokens && tokens > 0n && refund === due.refund && pendingRefund === 0n &&
      released === 0n && claimed === 0n && claimable === 0n, 'Invalid vesting allocation');
    total += tokens;
    return Object.freeze({ wallet, tokens, payload: vestingPayload(wallet, tokens, launchedAt, end) });
  });
  check(total === RESERVES.presale, 'Incomplete presale allocation');
  return Object.freeze({ start: launchedAt, end, total, rows: Object.freeze(rows), executable: false });
}
