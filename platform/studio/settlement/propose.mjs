// Reference producer only. The independent verifier never loads this module.
import {settle} from '../presale.mjs';
import {SOURCE, RESULT, PRECISE_RESULT, lines, entry, header, encode, check} from './format.mjs';

function witness(rows, accepted) {
  if (!accepted) return [0, 0n];
  const weights = rows.filter(r => r.eligible && r.committed).map(r => r.committed);
  weights.sort((a,b) => a === b ? 0 : a > b ? -1 : 1);
  const cap = accepted / 40n;
  let weight = weights.reduce((total,value) => total + value, 0n);
  let left = accepted, count = 0;
  for (const amount of weights) {
    if (amount * left <= weight * cap) break;
    weight -= amount;
    left -= cap;
    count++;
  }
  return [count, weight];
}

export async function propose(buffers) {
  const rows = [];
  let metadata, prior = '';
  for await (const fields of lines(buffers)) {
    if (!metadata) {
      metadata = header(fields, SOURCE);
      continue;
    }
    check(fields.length === 3, 'Invalid ledger row');
    const row = entry(fields, prior);
    rows.push(row);
    prior = row.wallet;
  }
  const {sale,cut,observedAt,usdMicrosPerSol,mantissa} = metadata;
  const {accepted,feasible,allocations} = settle(rows, metadata);
  const out = [encode([mantissa?PRECISE_RESULT:RESULT,sale,cut,observedAt,mantissa??usdMicrosPerSol,feasible,accepted,...witness(rows,accepted)])];
  for (const [i,allocation] of allocations.entries()) {
    const {wallet,committed,accepted,refund,tokens} = allocation;
    check(wallet === rows[i].wallet, 'Reference allocations out of order');
    out.push(encode([wallet,committed,rows[i].eligible ? 1 : 0,accepted,refund,tokens]));
  }
  return out.join('');
}

export function fixture(size) {
  // Deliberately include withdrawals, exclusions, tied bids and large wallets.
  const out = [encode([SOURCE,'demo','cut1',1_700_000_000,100_000_000])];
  for (let i = 0; i < size; i++) {
    const amount = i % 71 === 0 ? 0 : (i < 10 ? 100_000_000_000 : 100_000_000 + i % 11);
    out.push(encode(['buyer' + String(i).padStart(6,'0'),amount,i % 101 === 0 ? 0 : 1]));
  }
  return out.join('');
}
