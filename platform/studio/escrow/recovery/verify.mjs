// Windows-only. Two fresh local builds, then pass exactly those bytes to LiteSVM.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const here = import.meta.dirname
const root = resolve(here, '../../../..')
const base = join(root, 'platform/.local/anza-1.58')
const python = resolve(here, '../../cards/probes/.local/lab/Scripts/python.exe')
// Windows Cargo also needs the MSVC runtime, available beside the lab's base Python.
const pythonHome = readFileSync(resolve(dirname(python), '../pyvenv.cfg'), 'utf8')
  .match(/^home = (.+)$/m)[1]
const cargo = join(base, 'rust/bin/cargo.exe')
const rustc = join(base, 'rust/bin/rustc.exe')
const target = 'sbpf-solana-solana'

async function check(file, expected) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(join(base, file))) hash.update(bytes)
  assert.equal(hash.digest('hex'), expected, file)
}

assert.equal(process.platform, 'win32')
assert.equal(process.arch, 'x64')
assert.equal(process.argv.length, 2, 'No flags or alternative inputs supported')
await check('platform-tools-windows-x86_64.tar.bz2', '4e13969c0e291e59db4a4514c28383598d78f8aa9a3f0e221423c1554d2f0f8d')
await check('rust/bin/cargo.exe', '3ce87ab9d2dc4cf76191640401dbee78a6311d6ce1f8ba06c175749ec0f27d2a')
await check('rust/bin/rustc.exe', 'f15713d237bba380b41948376b9f64f5d5baacb2450728ae974656bb9916743c')
await check('rust/lib/rustlib/x86_64-pc-windows-msvc/bin/rust-lld.exe',
  '4c9c06fb2692a20d196eeafc4a505843e0ec9dd1766c6bad8fac91b96ffe4a8f')

const { SystemRoot, TEMP, TMP, USERPROFILE } = process.env
const env = {
  SystemRoot, TEMP, TMP, USERPROFILE,
  PATH: [join(base, 'rust/bin'), join(base, 'llvm/bin'), join(SystemRoot, 'System32'), dirname(process.execPath), pythonHome].join(';'),
  CARGO_HOME: join(base, 'cache'),
  RUSTC: rustc,
  CARGO_ENCODED_RUSTFLAGS: '--remap-path-prefix=' + root + '=/workspace',
}
const options = { cwd: here, env, windowsHide: true }
assert.match(execFileSync(rustc, ['-vV'], options).toString(), /commit-hash: 1e20dd0d58d5fc0fda2a882f3638a337d51df93e/)
assert.match(execFileSync(cargo, ['-V'], options).toString(), /^cargo 1\.95\.0 \(bbbd3a760 2026-07-09\)/)

function build() {
  const dir = mkdtempSync(join(base, 'rebuild-'))
  try {
    execFileSync(cargo, ['build', '--release', '--offline', '--locked', '--target', target,
      '--manifest-path', join(here, 'Cargo.toml'), '--target-dir', dir], options)
    return readFileSync(join(dir, target, 'release/recovery_lab.so'))
  } finally {
    rmSync(dir, { recursive: true })
  }
}

const first = build()
assert(first.equals(build()), 'Two clean builds produced different programs')
assert(!first.includes(root), 'Program contains the absolute checkout path')
console.log('PASS byte-identical offline builds', first.length, 'bytes')
for (const script of ['check.py', 'properties.py']) {
  execFileSync(python, ['-I', '-B', join(here, script)], {
    ...options,
    input: first,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
}
