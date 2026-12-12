// Trusted Sale replay only. Construct a single pre-claim snapshot immediately
// after activation. No transaction creation, RPC, signing or release authority.
import { signerKey } from '../../security/ed25519.mjs';
import { encodeRecordedLeafPayload } from '../../claims/recorded-codecs.mjs';
import { DAY, RESERVES, compare, requireTime } from '../economics.mjs';
import { TOKEN_CAP } from '../presale.mjs';
import { requireInput as check } from '../access/validation.mjs';

export function allocations(sale, beneficiaries) {
  const { status, launchedAt } = sale.demand(() => false);
  check(status === 'launched' && launchedAt !== null, 'Requires successful activation');
  check(Array.isArray(beneficiaries) && beneficiaries.length >= 40 &&
    new Set(beneficiaries).size === beneficiaries.length, 'Expected unique funded beneficiaries');
  const end = requireTime(launchedAt + 30 * DAY);
  const schedule = { kind: 'linear', startsAtSeconds: String(launchedAt), endsAtSeconds: String(end) };
  let total = 0n;
  const rows = [...beneficiaries].sort(compare).map(wallet => {
    const claimantHex = Buffer.from(signerKey(wallet)).toString('hex');
    const { tokens, released, claimed } = sale.balance(wallet, launchedAt);
    check(tokens > 0n && tokens <= TOKEN_CAP && released === 0n && claimed === 0n, 'Invalid vesting allocation');
    total += tokens;
    const payload = encodeRecordedLeafPayload({ claimantHex, amountUnits: String(tokens), schedule });
    return Object.freeze({ wallet, tokens, payload: Buffer.from(payload).toString('hex') });
  });
  check(total === RESERVES.presale, 'Incomplete presale allocation');
  return Object.freeze({ start: launchedAt, end, total, rows: Object.freeze(rows), executable: false });
}
