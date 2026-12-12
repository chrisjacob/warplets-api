// One-pass, bounded independent verifier. Do not import the proposer or settle.
// A successful review is evidence about arithmetic relative to a pinned input.
import {createHash} from 'node:crypto';
import {SOURCE, RESULT, PRECISE_SOURCE, U64, MAX_ROWS, lines, entry, header, encode, natural, check} from './format.mjs';

const SALE = 400_000_000n * 1_000_000_000n; // Nine decimal fixture.
const SIZE = 40n; // One percent of supply is one fortieth of this sale.
const min = (a,b) => a < b ? a : b;

function terms({mantissa,usdMicrosPerSol}) {
  const rate=mantissa??usdMicrosPerSol;
  const unit = mantissa?100_000_000_000_000_000n:1_000_000_000_000_000n;
  const down = dollars => dollars * unit / rate;
  const up = dollars => (dollars * unit + rate - 1n) / rate;
  const low = up(10n), high = down(10_000n), floor = up(4_000n), ceiling = down(40_000n);
  check(high >= low && ceiling >= floor && ceiling <= U64, 'Unrepresentable opening terms');
  return {low, high, floor, ceiling};
}

// For a fixed denominator every row receives floor or ceiling. Conservation
// fixes how many extras are needed. Two frontier rows certify their ordering.
function rounding(label,frontier) {
  const ahead = (a,b) => a.rem > b.rem || (a.rem === b.rem && a.wallet < b.wallet);
  return (wallet,numerator,denominator,received) => {
    let {weakestWinner,strongestLoser}=frontier;
    const floor = numerator / denominator;
    const row = {wallet, rem:numerator % denominator};
    if (received === floor) {
      if (!strongestLoser || ahead(row,strongestLoser)) strongestLoser = row;
    } else {
      check(row.rem && received === floor + 1n, label + ' outside quota');
      if (!weakestWinner || ahead(weakestWinner,row)) weakestWinner = row;
    }
    check(!weakestWinner || !strongestLoser || ahead(weakestWinner,strongestLoser),
      label + ' remainder order');
    frontier.weakestWinner=weakestWinner;
    frontier.strongestLoser=strongestLoser;
  };
}

function start(fields) {
  const metadata = header(fields, RESULT);
  const bounds = terms(metadata);
  const feasible = natural(fields[5], bounds.ceiling);
  const accepted = natural(fields[6], bounds.ceiling);
  check(accepted === (feasible >= bounds.floor ? feasible : 0n), 'Wrong success decision');
  const saturated = natural(fields[7], BigInt(MAX_ROWS));
  const weight = natural(fields[8], BigInt(MAX_ROWS) * U64);
  const cap = feasible / SIZE;
  const remaining = accepted - cap * saturated;
  if (accepted) check(remaining > 0n && remaining <= weight, 'Invalid proportional witness');
  else check(!saturated && !weight, 'Failed sale has allocation witness');
  return {metadata,bounds,feasible,accepted,saturated,weight,cap,remaining};
}

// Shared streaming projection. The callback is synchronous. Matching these
// hashes alone says nothing about whether the allocations are valid.
export async function projectManifest(buffers, expectedLedgerSha256, visit) {
  check(typeof expectedLedgerSha256 === 'string' && /^[a-fA-F0-9]{64}$/.test(expectedLedgerSha256),
    'Supply an independent ledger SHA-256 digest');
  const ledger = createHash('sha256'), manifest = createHash('sha256');
  const allocationRows = createHash('sha256');
  let first=true;
  for await (const fields of lines(buffers)) {
    // Reconstruct the exact original bytes, even for invalid non-ASCII rows.
    const line=encode(fields);
    manifest.update(line,'latin1');
    if (first) {
      const metadata=header(fields,RESULT);
      ledger.update(encode([metadata.mantissa?PRECISE_SOURCE:SOURCE,...fields.slice(1,5)]));
    } else {
      check(fields.length === 6, 'Invalid allocation row');
      allocationRows.update(line,'latin1');
      ledger.update(encode(fields.slice(0,3)),'latin1');
    }
    visit(fields,first,line);
    first=false;
  }
  const snapshot = ledger.digest('hex');
  check(snapshot === expectedLedgerSha256.toLowerCase(), 'Ledger digest mismatch');
  return {ledgerSha256:snapshot,manifestSha256:manifest.digest('hex'),allocationSha256:allocationRows.digest('hex')};
}

// Internal arithmetic only. Saved state must come from a previously verified
// checkpoint pinned outside the submitted data. Discard the object on error.
export function allocationWitness(headerFields, saved={}) {
  const spec=start(headerFields);
  const quote=structuredClone(saved.quote??{}),token=structuredClone(saved.token??{});
  const quoteQuota = rounding('Quote',quote), tokenQuota = rounding('Token',token);
  let {prior='',count=0,qualifying=0,capacity=0n,nextCapacity=0n,saturatedCount=0n,remainingWeight=0n,
    funded=0n,refunds=0n,proceeds=0n,distributed=0n}=saved;
  function add(fields) {
    check(fields.length === 6, 'Invalid allocation row');
    const {wallet,committed,eligible} = entry(fields, prior);
    prior = wallet;
    check(++count<=MAX_ROWS,'Too many rows');
    const {bounds,accepted,cap,weight,remaining} = spec;
    check(!committed || (committed >= bounds.low && committed <= bounds.high), 'Commitment outside terms');
    const amount = natural(fields[3]), refund = natural(fields[4]), tokens = natural(fields[5]);
    check(amount + refund === committed, 'Wallet balance mismatch');
    check(amount <= cap && tokens <= SALE / SIZE, 'Wallet above cap');
    funded += committed;
    refunds += refund;
    proceeds += amount;
    distributed += tokens;
    if (eligible && committed) {
      qualifying++;
      capacity += min(committed,cap);
      nextCapacity += min(committed,cap + 1n);
    }
    if (!accepted || !eligible || !committed) {
      check(!amount && !tokens, 'Unfunded allocation');
      return;
    }
    const product = committed * remaining;
    if (product > cap * weight) {
      check(amount === cap, 'Incorrect saturated allocation');
      saturatedCount++;
    } else {
      remainingWeight += committed;
      quoteQuota(wallet,product,weight,amount);
    }
    tokenQuota(wallet,amount * SALE,accepted,tokens);
  }
  function checkpoint() {
    return {prior,count,qualifying,capacity,nextCapacity,saturatedCount,remainingWeight,
      funded,refunds,proceeds,distributed,quote:structuredClone(quote),token:structuredClone(token)};
  }
  return {add,checkpoint,finish:()=>finish(spec,checkpoint())};
}

function finish(spec,{count,qualifying,capacity,nextCapacity,saturatedCount,remainingWeight,
  funded,refunds,proceeds,distributed}) {
  const {metadata,bounds,feasible,accepted,saturated,weight,cap} = spec;
  // Within one cap bucket capacity is constant. In later buckets capacity(q)/q
  // is non-increasing, so ruling out the next bucket rules out every later one.
  const next = SIZE * (cap + 1n);
  check(feasible === min(bounds.ceiling,min(capacity,next - 1n)), 'Wrong amount within cap bucket');
  check(next > bounds.ceiling || nextCapacity < next, 'Larger feasible raise exists');
  check(!accepted || qualifying >= Number(SIZE), 'Too few qualifying wallets');
  check(saturatedCount === saturated && remainingWeight === weight, 'Proportional witness mismatch');
  check(proceeds === accepted && funded === refunds + accepted, 'Quote conservation failure');
  check(distributed === (accepted ? SALE : 0n), 'Token conservation failure');
  return {...metadata, count, qualifying, feasible, accepted, funded, refunds, tokens:distributed,
    success:accepted > 0n};
}

export async function verify(buffers, expectedLedgerSha256) {
  let witness;
  const digests=await projectManifest(buffers,expectedLedgerSha256,(fields,first)=>{
    if (first) witness=allocationWitness(fields);
    else witness.add(fields);
  });
  return {...witness.finish(),...digests,executable:false};
}
