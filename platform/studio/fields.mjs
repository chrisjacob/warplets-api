// Shared input grammar. Safe to use in the browser without signer or digest modules.
export function requireInput(test, message) {
  if (!test) throw new TypeError(message);
}

export function fields(object, required, optional = []) {
  requireInput(object && Object.getPrototypeOf(object) === Object.prototype &&
    required.every(name => Object.hasOwn(object, name)) &&
    Object.keys(object).every(name => required.includes(name) || optional.includes(name)),
    'Unexpected or missing fields.');
}

export function integer(n, min = 0, max = Number.MAX_SAFE_INTEGER) {
  requireInput(Number.isSafeInteger(n) && n >= min && n <= max, 'Expected an integer in range.');
  return n;
}
