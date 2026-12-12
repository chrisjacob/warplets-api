// Canonical TSV with LF terminators. The submitted rows double as a projection
// of the frozen source ledger, checked against an independently supplied hash.
export const SOURCE = '10x-ledger-v1';
export const RESULT = '10x-result-v1';
export const PRECISE_SOURCE = '10x-ledger-v2';
export const PRECISE_RESULT = '10x-result-v2';
export const MAX_ROWS = 100_000;
export const U64 = (1n << 64n) - 1n;
export const encode = fields => fields.join('\t') + '\n';

export function check(ok, message) {
  if (!ok) throw Error(message);
}

export function natural(text, maximum = U64) {
  check(typeof text === 'string' && /^(0|[1-9][0-9]{0,24})$/.test(text), 'Expected canonical unsigned integer');
  const amount = BigInt(text);
  check(amount <= maximum, 'Integer exceeds bound');
  return amount;
}

export function identifier(text) {
  check(typeof text === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(text), 'Invalid identifier');
  return text;
}

export function header(fields, expected) {
  const precise=fields[0]===(expected===SOURCE?PRECISE_SOURCE:PRECISE_RESULT);
  check((precise||fields[0]===expected) && fields.length === (expected === SOURCE ? 5 : 9), 'Invalid header');
  const sale = identifier(fields[1]);
  const cut = identifier(fields[2]);
  const observedAt = Number(natural(fields[3], 253370764799n));
  if(precise) {
    const mantissa=natural(fields[4],(1n<<63n)-1n);
    check(mantissa>0n,'Missing opening rate');
    return {sale,cut,observedAt,usdMicrosPerSol:(mantissa+50n)/100n,mantissa,exponent:-8};
  }
  const usdMicrosPerSol = natural(fields[4]);
  check(usdMicrosPerSol > 0n, 'Missing opening rate');
  return {sale, cut, observedAt, usdMicrosPerSol};
}

export function entry(fields, prior) {
  const wallet = identifier(fields[0]);
  check(wallet > prior, 'Wallet rows must be unique and in ASCII order');
  const committed = natural(fields[1]);
  check(fields[2] === '0' || fields[2] === '1', 'Missing eligibility');
  return {wallet, committed, eligible:fields[2] === '1'};
}

export async function* lines(buffers) {
  let tail = '', count = 0;
  for await (const buffer of buffers) {
    check(Buffer.isBuffer(buffer), 'Expected binary file');
    // Keep input bytes intact, including invalid high bytes. Field grammars
    // reject everything outside ASCII. Never buffer an unbounded line.
    const records = (tail + buffer.toString('latin1')).split('\n');
    tail = records.pop();
    check(tail.length <= 320, 'Line too long');
    for (const line of records) {
      check(line.length <= 320, 'Line too long');
      check(++count <= MAX_ROWS + 1, 'Too many rows');
      yield line.split('\t');
    }
  }
  check(count && !tail.length, 'Missing file or final LF');
}
