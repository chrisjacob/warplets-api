import { DatabaseSync } from 'node:sqlite';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { applyWhitelist, initWhitelist, previewWhitelist } from './whitelist.mjs';
import { auditWhitelist } from './audit.mjs';
import { requireInput } from './validation.mjs';

function loadCommand(path) {
  const file = openSync(path, 'r');
  try {
    const meta = fstatSync(file);
    requireInput(meta.isFile() && meta.size <= 16 * 1024 * 1024, 'Use a JSON file of at most 16 MiB.');
    const bytes = readFileSync(file);
    requireInput(bytes.length === meta.size, 'File size changed during import.');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } finally {
    closeSync(file);
  }
}

export function runAccessCommand([operation, input, reviewedDigest, ...rest], directory) {
  const database = fileURLToPath(new URL('studio.sqlite', directory));
  requireInput(!rest.length && input && ['audit', 'apply', 'preview'].includes(operation) &&
    (operation === 'apply' ? /^[a-f0-9]{64}$/.test(reviewedDigest) : reviewedDigest === undefined),
    'Use preview <file>, apply <file> <reviewed-digest>, or audit <launchId>.');
  const command = operation === 'audit' ? null : loadCommand(input);
  if (operation === 'apply') mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = operation === 'preview' && !existsSync(database) ? ':memory:' : database;
  const db = new DatabaseSync(path, { readOnly: operation === 'audit' });
  try {
    initWhitelist(db);
    if (operation === 'audit') return auditWhitelist(db, input);
    return operation === 'apply' ? applyWhitelist(db, command, reviewedDigest) : previewWhitelist(db, command);
  } finally {
    db.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const result = runAccessCommand(process.argv.slice(2), new URL('../../.local/', import.meta.url));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    // Avoid dumping JSON excerpts, private paths, handles, labels or flags.
    console.error(error instanceof TypeError && !error.code ? error.message : 'Access command failed. Check local inputs.');
    process.exitCode = 1;
  }
}
