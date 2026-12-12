// Offline Earn price evidence. The caller independently checks completeness,
// provenance, pool identity, block times, outage classification and finality.
import { decode58 } from '../../server/base58.mjs';
import { digest, fields, id, integer, list, requireInput as check } from '../access/validation.mjs';
import { WSOL } from '../activation/evidence.mjs';
import { DAY, SUPPLY, TOKEN, requireTime } from '../economics.mjs';
import { openingReviewer } from '../oracle/opening.mjs';
import { decodeJupiterPrice } from './prices.mjs';

const WINDOW = 300, MAX_GAP = 30, MAX_DEVIATION_BPS = 200n, MAX_IMPACT_BPS = 100n;
const SCALE = 1n << 128n;
const ceil = (x, y) => (x + y - 1n) / y;
const difference = (a,b) => a > b ? a-b : b-a;

// Both mints have nine decimals. Reserves must exclude unearned fee balances.
// Integrate the price in SOL before applying the current signed SOL/USD rate.
function corroborate({window, at, slot}, sol, usd) {
  const [whole, fraction=''] = usd.split('.');
  const price = BigInt(whole + fraction), scale = 10n ** BigInt(fraction.length);
  const size = ceil(10n * TOKEN * scale, price);
  const rows = list(window, WINDOW+1, 2);
  check(rows[0].at === at-WINDOW && rows.at(-1).at === at && rows.at(-1).slot === slot,
    'Incomplete price window');
  let elapsed = 0n, integral = 0n, last, tail;
  for (const row of rows) {
    fields(row,['at','slot','baseAtoms','quoteLamports']);
    const tick = requireTime(row.at);
    integer(row.slot,1,slot);
    if (last) {
      const dt = tick-last.at;
      check(row.slot > last.slot && dt > 0 && dt <= MAX_GAP, 'Missing or disordered price observations');
      elapsed += BigInt(dt);
      integral += tail * BigInt(dt);
    }
    for (const n of [row.baseAtoms,row.quoteLamports])
      check(typeof n === 'string' && /^[1-9][0-9]{0,19}$/.test(n), 'Invalid active reserve');
    const a = BigInt(row.baseAtoms), b = BigInt(row.quoteLamports);
    check(a <= SUPPLY && b < (1n<<64n) && size < a, 'Bad reserves or insufficient liquidity');
    // Local pre-fee constant-product depth diagnostic at the $10 threshold.
    // Simulate acquiring and selling the same number of atoms, rounding against the user.
    const bid = b*size/(a+size), ask = ceil(b*size,a-size);
    for (const cost of [bid,ask]) check(cost > 0n &&
      difference(cost*a,b*size)*10_000n <= MAX_IMPACT_BPS*b*size, 'Insufficient two-way depth');
    tail = SCALE*b/a;
    last = row;
  }
  check(elapsed === BigInt(WINDOW),'Incomplete price coverage');
  check(sol.exponent === -8 && sol.signatureVerified && sol.registrySlot <= slot, 'Invalid SOL reference');
  const candidate = price*100_000_000n*SCALE;
  for (const [ratio, seconds] of [[integral,elapsed],[tail,1n]]) {
    // Bound both sides of the Q128 flooring error. No percentage rounding.
    for (const bound of [ratio,ratio+seconds]) {
      const reference = bound*sol.mantissa*scale;
      check(difference(reference,candidate*seconds)*10_000n <= MAX_DEVIATION_BPS*reference,
        'Price outside time-weighted or latest pool bound');
    }
  }
  return {windowSeconds:WINDOW, samples:rows.length, twapQ128:String(integral/elapsed),
    lastQ128:String(tail), depthAtoms:String(size)};
}

// One independent digest per synthetic cut. Include the original provider
// bytes and the exact signed SOL envelope, never private signing material.
export function priceCutDigest(input) {
  const {sol,...rest} = input;
  const {message,registrySha256} = sol;
  return digest(['10x.local.earn.quote.v1',rest,registrySha256,Buffer.from(message).toString('base64')]);
}

// One ordered reviewer per local market. Rebuild in order after restart.
// No request here can fetch data, alter an account or submit a transaction.
export function priceReviewer({meme,mint,pool}) {
  id(meme);
  for (const key of [mint,pool]) decode58(key,32);
  check(new Set([mint,pool,WSOL]).size === 3, 'Invalid market identity');
  let lastAt = 0, lastSlot = 0, blockedAt = 0, blockedSlot = 0, cache, latest, busy = false;
  return async function review(input, expectedDigest) {
    check(!busy, 'Finish the previous cut first');
    busy = true;
    const prior = cache;
    // No fallback across an invalid cut, including a missing Jupiter mint.
    cache = undefined;
    try {
      const cut = structuredClone(input);
      fields(cut,['at','slot','meme','mint','pool','quoteMint','provider','window','sol']);
      const {at,slot,provider,sol} = cut;
      check(cut.meme === meme && cut.mint === mint && cut.pool === pool && cut.quoteMint === WSOL,
        'Wrong market');
      check(priceCutDigest(cut) === expectedDigest, 'Unreviewed market evidence');
      check(requireTime(at) > lastAt && integer(slot,1) > lastSlot, 'Stale market cut');
      lastAt = at;
      lastSlot = slot;
      let selected;
      if (provider.status === 'current') {
        fields(provider,['status','raw','observedAt']);
        const row = decodeJupiterPrice(provider.raw,mint);
        const time = requireTime(provider.observedAt);
        check(time <= at && at-time <= 60 && row.blockId <= slot, 'Future or stale Jupiter evidence');
        check(row.blockId > blockedSlot && time > blockedAt, 'Need a fresh source block after a hold');
        check(!latest || row.blockId > latest.blockId && time >= latest.observedAt ||
          row.blockId === latest.blockId && time === latest.observedAt && row.usd === latest.usd,
          'Regressing or conflicting Jupiter evidence');
        selected = {...row,observedAt:time,pin:expectedDigest};
      } else {
        fields(provider,['status','priorDigest']);
        check(provider.status === 'transient-outage' && prior && prior.pin === provider.priorDigest &&
          at-prior.observedAt <= DAY, 'No usable validated price');
        selected = prior;
      }
      fields(sol,['registry','registrySha256','message','reviewAt']);
      check(sol.reviewAt === at, 'Wrong SOL cut');
      const verify = openingReviewer(sol.registry,{opensAt:at,reviewAt:at,registrySha256:sol.registrySha256});
      const spot = await verify(sol.message);
      const bounds = corroborate(cut,spot,selected.usd);
      const {source,blockId,usd,observedAt,pin} = selected;
      latest = selected;
      cache = selected; // An outage never restarts the age or changes the original digest.
      return {price:{meme,source,blockId,usd,observedAt,status:provider.status,quality:'accepted',
        crossCheck:{source:'official-pool-twap',at,passed:true}},
        evidence:{...bounds,mint,pool,at,slot,priceDigest:pin,cutDigest:expectedDigest,
          solEnvelope:spot.envelopeSha256,chainVerified:false,executable:false}};
    } catch (error) {
      blockedSlot = lastSlot;
      blockedAt = lastAt;
      throw error;
    } finally {busy = false;}
  };
}
