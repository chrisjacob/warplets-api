// Explicit offline entry points only. Never discover scripts, forward user flags or run npm.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const studio = import.meta.dirname;
const lab = resolve(studio, 'cards/probes/.local/lab');
const python = resolve(lab, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const env = { PATH: dirname(process.execPath) }; // Python helpers spawn this same Node by name.
for (const name of ['SystemRoot', 'TEMP', 'TMP']) if (process.env[name]) env[name] = process.env[name];
const isolated = ['-I', '-B', '-u'];
const sample = [
  ['meteora/replay/replay.py'], // Explicit legacy baseline, including the atomic pool lock.
  ['burn/replay.py'],
  ['stake-lab/replay.py'],
  ['claims/replay.py'],
  ['claims/batch/vm/replay.py'],
  ['activation/replay.py'],
  ['activation/cycle.py'],
];
const extended = [
  ['activation/replay.py', '--founding'],
  ['activation/cycle.py', '--community'],
  ['cards/probes/replay.py'],
  ['cards/probes/bound.py'],
  ['claims/batch/vm/replay.py', '--full'],
  ['claims/batch/vm/replay.py', '--full', '--versioned'],
  ['meteora/boundary/compare.py'],
  ['meteora/eight/compare.py'],
  ['meteora/exit/replay.py'],
  ['meteora/liquidity-proof/replay.py'],
  ['meteora/atomic-open/replay.py'],
  ['meteora/atomic-vesting/replay.py'],
  ['escrow/vm/replay.py'],
  ['meteora/early/compare.py'],
  ['meteora/eligibility/compare.py'],
  ['settlement/transfers/replay.py'],
  ['meteora/schedule/compare.py'],
  ['meteora/buy/replay.py'],
  ['meteora/versioned/replay.py'],
  ['meteora/versioned/reserves.py'],
  ['vesting/replay.py'],
  ['vesting/replay.py', '--depth-14'],
  ['escrow/vm/card-cut.py'],
  ['escrow/vm/core-listener.py'],
];
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || !['--check', '--full'].includes(args[0]))) {
  console.error('Usage: node platform/studio/vm-check.mjs [--check | --full]');
  process.exit(1);
}
const cases = args.length ? [...sample, ...extended] : sample;
let failed = false, unavailable = false;
function check(label, test) {
  try {
    test();
    console.log('OK', label);
  } catch (error) {
    const missing = error.code === 'ENOENT';
    if (missing) unavailable = true;
    else failed = true;
    console.error(missing ? 'UNAVAILABLE' : 'FAILED', label, error.message);
  }
}
function probe(file, argv, cwd) {
  const result = spawnSync(file, argv, { cwd, env, windowsHide: true, encoding: 'utf8', timeout: 30000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const error = Error(result.stderr.trim() || 'Probe exited ' + result.status);
    if (result.status === 2 || /ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND|ModuleNotFoundError/.test(error.message)) error.code = 'ENOENT';
    throw error;
  }
}
check('Node ' + process.versions.node, () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert(major > 22 || (major === 22 && minor >= 16), 'Requires Node >=22.16');
});
check('isolated solders 0.29.0, signature checks and SPL Token image', () => {
  probe(python, [...isolated, '-c', `
import hashlib, sys
from pathlib import Path
assert sys.prefix != sys.base_prefix and Path(sys.prefix).resolve() == Path(sys.argv[1]).resolve()
assert __debug__ and sys.flags.isolated and sys.version_info >= (3, 10)
import solders
assert solders.__version__ == "0.29.0" and Path(solders.__file__).resolve().is_relative_to(Path(sys.prefix).resolve())
from solders.litesvm import LiteSVM
from solders.pubkey import Pubkey
from solders.token import ID as TOKEN
vm = LiteSVM()
program = vm.get_account(TOKEN)
assert vm.get_sigverify() and program.executable
image = vm.get_account(Pubkey.from_bytes(program.data[4:36])).data[45:]
assert hashlib.sha256(image).hexdigest() == "53e587eee80c786bcfba1450397d92179a0f01def776d19fb4ddf690d64431cc"
`, lab], studio);
});
const json = (...parts) => JSON.parse(readFileSync(resolve(studio, ...parts), 'utf8'));
for (const [dir, count] of [['cards/probes', 3], ['claims', 1], ['meteora/replay', 2]]) {
  check(dir + ' SHA-256 (' + count + ' images)', () => {
    const pins = Object.entries(json(dir, 'pins.json'));
    assert.equal(pins.length, count);
    for (const [id, hash] of pins) {
      assert.match(id, /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
      assert.match(hash, /^[a-f0-9]{64}$/);
      const bytes = readFileSync(resolve(studio, dir, '.local', id + '.so'));
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, id + ' pin mismatch');
    }
  });
}
function imports(dir, names) {
  check(dir + ' pinned Node imports', () => {
    const { dependencies, devDependencies } = json(dir, 'package.json');
    for (const specifier of names) {
      const name = specifier.split('/').slice(0, 2).join('/');
      const installed = json(dir, 'node_modules', name, 'package.json');
      assert.equal(installed.name, name);
      assert.equal(installed.version, (dependencies ?? devDependencies)[name], name + ' pin mismatch');
    }
    probe(process.execPath, ['--no-addons', '--input-type=module', '-e',
      'for (const name of process.argv.slice(1)) await import(name)', 'node:sqlite', ...names], resolve(studio, dir));
  });
}
imports('cards/probes', ['@metaplex-foundation/mpl-core', '@metaplex-foundation/mpl-core-candy-machine',
  '@metaplex-foundation/umi', '@metaplex-foundation/umi-bundle-defaults', '@noble/hashes/sha3', '@solana/web3.js']);
imports('meteora', ['@meteora-ag/cp-amm-sdk', '@meteora-ag/presale', '@solana/spl-token', '@solana/web3.js', 'bn.js']);
if (args.length) {
  imports('../beacon', ['@noble/curves/bls12-381.js']);
  check('historical Quicknet fixture', () => json('../beacon/fixtures/round-30000000.json'));
}
check(cases.length + ' allowlisted invocations', () => {
  for (const [file] of cases) assert(statSync(resolve(studio, file)).isFile(), file);
});
if (failed || unavailable) process.exit(failed ? 1 : 2);
if (args[0] === '--check') {
  console.log('READY. No replays executed.');
} else {
  const start = Date.now();
  for (const [file, ...flags] of cases) {
    console.log('\nRUN', file, ...flags);
    const result = spawnSync(python, [...isolated, resolve(studio, file), ...flags],
      { cwd: studio, env, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] });
    if (result.status !== 0) {
      console.error('FAILED', file, ...flags, result.error?.message ?? result.signal ?? result.status);
      process.exit(1);
    }
  }
  console.log('PASS', cases.length, 'offline VM exercises in', ((Date.now() - start) / 1000).toFixed(1), 's');
}
