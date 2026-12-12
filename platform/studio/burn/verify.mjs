// Narrow local evidence verifier. No signing, network access or transaction construction.
// The caller supplies a trusted, precomputed obligation. Account snapshots and finality
// come from a simulator, so a passing result never authorizes a real settlement.
import { createPublicKey, verify } from 'node:crypto';
import { decode58, encode58 } from '../../server/base58.mjs';
import { signerKey, signatureBytes } from '../../security/ed25519.mjs';
import { digest, fields, id, integer, requireInput as check } from '../access/validation.mjs';
import { RESERVES, SUPPLY, TOKEN as PREVIEW_UNIT } from '../economics.mjs';

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const NATIVE_MINT = 'So11111111111111111111111111111111111111112';
const reserveLimit = (category, decimals) => RESERVES[category] / PREVIEW_UNIT * 10n ** BigInt(decimals);

function bytes(value, length) {
  check(typeof value === 'string' && value.length === Math.ceil(length / 3) * 4, 'Wrong encoded length');
  const buffer = Buffer.from(value, 'base64');
  check(buffer.length === length && buffer.toString('base64') === value, 'Non-canonical data');
  return buffer;
}

// Exactly one legacy instruction, owner = payer = sole signer. Three writable
// accounts (owner, mint and source) and one readonly classic Token Program.
// Every compact length in this restricted layout must use exactly one byte.
function signedBurn(plan, transaction) {
  const tx = bytes(transaction, 246);
  const message = tx.subarray(65);
  check(tx[0] === 1 && message.subarray(0, 4).equals(Buffer.from([1, 0, 1, 4])), 'Unexpected signer or header');
  const keys = Array.from({ length: 4 }, (_, n) => encode58(message.subarray(4 + n * 32, 36 + n * 32)));
  const ix = message.subarray(4 + 4 * 32 + 32);
  const [count, program, accounts, source, mint, owner, length, discriminator] = ix;
  check(count === 1 && program === 3 && accounts === 3 && owner === 0 && length === 10
    && discriminator === 15, 'Expected a single BurnChecked instruction');
  check([1, 2].includes(source) && mint === 3 - source && new Set(keys).size === 4
    && keys[program] === TOKEN && keys[source] === plan.source
    && keys[mint] === plan.mint && keys[owner] === plan.authority, 'Account mismatch');
  check(ix.readBigUInt64LE(8) === plan.amount && ix[16] === plan.decimals, 'Unexpected amount or decimals');
  const signature = encode58(tx.subarray(1, 65));
  const key = createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), signerKey(plan.authority)]),
    type: 'spki', format: 'der',
  });
  check(verify(null, message, key, signatureBytes(signature)), 'Invalid burn signature');
  return signature;
}

function account(snapshot, address, size) {
  fields(snapshot, ['address', 'program', 'data']);
  check(snapshot.address === address && snapshot.program === TOKEN, 'Wrong account or program owner');
  return bytes(snapshot.data, size);
}

function balances(plan, cut) {
  fields(cut, ['mint', 'source']);
  const mint = account(cut.mint, plan.mint, 82);
  const source = account(cut.source, plan.source, 165);
  check(mint.readUInt32LE(0) === 0 && mint.readUInt32LE(46) === 0, 'Mint and freeze authorities must be revoked');
  check(mint[44] === plan.decimals && mint[45] === 1, 'Unexpected mint precision or status');
  check(encode58(source.subarray(0, 32)) === plan.mint && encode58(source.subarray(32, 64)) === plan.authority,
    'Reserve mint or authority mismatch');
  check(source[108] === 1 && source.readUInt32LE(72) === 0 && source.readUInt32LE(109) === 0
    && source.readBigUInt64LE(121) === 0n && source.readUInt32LE(129) === 0, 'Unsupported source state');
  const amount = source.readBigUInt64LE(64), supply = mint.readBigUInt64LE(36);
  // Only these two fields may differ across the isolated operation.
  mint.fill(0, 36, 44);
  source.fill(0, 64, 72);
  return { mint, source, amount, supply };
}

export function verifyBurn(plan, record) {
  fields(plan, ['id', 'category', 'source', 'mint', 'authority', 'decimals', 'amount', 'minSlot']);
  id(plan.id);
  check(['cards', 'stake', 'earn'].includes(plan.category), 'Unknown reserve');
  for (const address of [plan.source, plan.mint, plan.authority]) {
    check(typeof address === 'string' && address !== NATIVE_MINT, 'Invalid reserve account');
    decode58(address, 32);
  }
  integer(plan.decimals, 0, 10); // 1B whole tokens must fit a u64 mint.
  const originalSupply = SUPPLY / PREVIEW_UNIT * 10n ** BigInt(plan.decimals);
  const reserve = reserveLimit(plan.category, plan.decimals);
  check(typeof plan.amount === 'bigint' && plan.amount > 0n && plan.amount <= reserve, 'Invalid burn obligation');
  fields(record, ['network', 'simulatedFinality', 'err', 'slot', 'transaction', 'before', 'after']);
  check(record.network === 'local-litesvm' && record.simulatedFinality === 'finalized'
    && record.err === null, 'Expected successful simulated finality');
  integer(record.slot, integer(plan.minSlot, 1));
  const signature = signedBurn(plan, record.transaction);
  const before = balances(plan, record.before), after = balances(plan, record.after);
  check(before.supply <= originalSupply && before.amount <= before.supply && before.amount <= reserve,
    'Impossible source balance or supply');
  check(before.amount - after.amount === plan.amount && before.supply - after.supply === plan.amount,
    'Balance and supply deltas must match the obligation');
  check(before.mint.equals(after.mint) && before.source.equals(after.source), 'Other account data changed');
  return Object.freeze({
    ...plan, slot: record.slot, signature, simulated: true, instructionIndex: 0,
    supplyBefore: before.supply, supplyAfter: after.supply,
    balanceBefore: before.amount, balanceAfter: after.amount,
    digest: digest([{ ...plan, amount: String(plan.amount) }, record]),
  });
}

// One journal spans all reserves. A real deployment requires durable, atomic
// uniqueness and trusted finalized data.
export class BurnJournal {
  #receipts = new Map();
  #signatures = new Set();
  #latest = new Map();
  #totals = new Map();

  total(category, mint) { return this.#totals.get(category + ':' + mint) ?? 0n; }

  record(plan, record) {
    const receipt = verifyBurn(plan, record);
    const old = this.#receipts.get(receipt.id);
    if (old) {
      check(old.digest === receipt.digest, 'Conflicting burn replay');
      return old;
    }
    const { signature, mint, category, amount, decimals } = receipt;
    check(!this.#signatures.has(signature), 'Burn signature already credited');
    const last = this.#latest.get(mint);
    check(!last || (receipt.slot >= last.slot && receipt.supplyBefore <= last.supplyAfter && decimals === last.decimals),
      'Inconsistent burn history');
    const cumulative = this.total(category, mint) + amount;
    check(cumulative <= reserveLimit(category, decimals), 'Reserve exceeded');
    this.#receipts.set(receipt.id, receipt);
    this.#signatures.add(signature);
    this.#latest.set(mint, receipt);
    this.#totals.set(category + ':' + mint, cumulative);
    return receipt;
  }
}
