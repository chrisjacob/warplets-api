// Manual read-only devnet observation. Capture only this reviewed Rewards image.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { REWARDS_PROGRAM } from '../../claims/recorded-codecs.mjs';

const { PublicKey } = createRequire(new URL('../cards/probes/package.json', import.meta.url))('@solana/web3.js');
const pins = JSON.parse(await readFile(new URL('./pins.json', import.meta.url)));
const { program, programData, loader } = JSON.parse(await readFile(
  new URL('../../lab/fixtures/rewards-program.json', import.meta.url)));
assert.equal(program, REWARDS_PROGRAM);
assert.equal(PublicKey.findProgramAddressSync([new PublicKey(program).toBuffer()],
  new PublicKey(loader))[0].toBase58(), programData);

async function read(method, params = []) {
  const res = await fetch('https://api.devnet.solana.com', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert.ok(res.ok, 'HTTP status ' + res.status);
  const response = await res.json();
  assert.equal(response.id, 1);
  assert.ok(response.result);
  return response.result;
}

assert.equal(await read('getGenesisHash'), 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
const { context, value } = await read('getMultipleAccounts', [[program, programData], {
  commitment: 'finalized', encoding: 'base64',
}]);
const [header, data] = value.map((account, i) => {
  assert.equal(account.owner, loader);
  assert.equal(account.executable, i === 0);
  assert.equal(account.data[1], 'base64');
  const raw = Buffer.from(account.data[0], 'base64');
  assert.equal(raw.readUInt32LE(), i + 2);
  return raw;
});
assert.equal(new PublicKey(header.subarray(4)).toBase58(), programData);
const deployedSlot = Number(data.readBigUInt64LE(4));
assert.ok(Number.isSafeInteger(deployedSlot) && deployedSlot <= context.slot && data[12] === 1);
const binary = data.subarray(45);
const digest = createHash('sha256').update(binary).digest('hex');
console.log({ observedUtc: new Date().toISOString(), finalizedSlot: context.slot, deployedSlot, program,
  programData, authority: new PublicKey(data.subarray(13, 45)).toBase58(), digest, length: binary.length });
assert.equal(digest, pins[program], 'Program changed, review required');
const dir = new URL('./.local/', import.meta.url);
const file = new URL(program + '.so', dir);
await mkdir(dir, { recursive: true });
try { await writeFile(file, binary, { flag: 'wx' }); } catch (error) {
  if (error.code !== 'EEXIST') throw error;
  assert.deepEqual(await readFile(file), binary);
}
