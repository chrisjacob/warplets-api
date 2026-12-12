import { signerKey } from '../../security/ed25519.mjs';
import { canonicalJson, utf8 } from '../../security/canonical.mjs';
import { sha256Sync } from '../../security/node-crypto.mjs';

export function requireInput(test, message) {
  if (!test) throw new TypeError(message);
}

export function fields(object, required, optional = []) {
  requireInput(object && Object.getPrototypeOf(object) === Object.prototype &&
    required.every(name => Object.hasOwn(object, name)) &&
    Object.keys(object).every(name => required.includes(name) || optional.includes(name)),
    'Unexpected or missing fields.');
}

export function id(value) {
  requireInput(typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/.test(value),
    'Expected an identifier.');
  return value;
}

export function walletKey(wallet) {
  requireInput(typeof wallet === 'string', 'Expected a Solana wallet address.');
  try { signerKey(wallet); }
  catch { throw new TypeError('Expected a Solana wallet address.'); }
  return wallet;
}

export function integer(n, min = 0, max = Number.MAX_SAFE_INTEGER) {
  requireInput(Number.isSafeInteger(n) && n >= min && n <= max, 'Expected an integer in range.');
  return n;
}

export function list(values, max = 20_000, min = 1) {
  requireInput(Array.isArray(values) && values.length >= min && values.length <= max,
    'Invalid batch size.');
  return values;
}

export const digest = data => sha256Sync(utf8(canonicalJson(data)));
