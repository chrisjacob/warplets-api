// Manual, read-only devnet observations. Uses only public program IDs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PublicKey } from '@solana/web3.js';
import { MPL_CORE_PROGRAM_ID } from '@metaplex-foundation/mpl-core';
import {
  MPL_CORE_CANDY_MACHINE_CORE_PROGRAM_ID, MPL_CORE_CANDY_GUARD_PROGRAM_ID,
} from '@metaplex-foundation/mpl-core-candy-machine';
import { sizes } from './fixture.mjs';

const genesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const programs = [MPL_CORE_CANDY_MACHINE_CORE_PROGRAM_ID, MPL_CORE_CANDY_GUARD_PROGRAM_ID, MPL_CORE_PROGRAM_ID];
const pins = JSON.parse(await readFile(new URL('./pins.json', import.meta.url)));

async function read(method, params = []) {
  const response = await fetch('https://api.devnet.solana.com', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert.ok(response.ok, 'Devnet HTTP status ' + response.status);
  const { id, result, error } = await response.json();
  assert.equal(id, 1);
  if (error) throw Error('Devnet RPC error ' + error.code);
  return result;
}

assert.equal(await read('getGenesisHash'), genesis);
const keys = programs.flatMap(id => [id,
  PublicKey.findProgramAddressSync([new PublicKey(id).toBuffer()], loader)[0].toBase58()]);
const { context, value } = await read('getMultipleAccounts', [keys, {
  encoding: 'base64', commitment: 'finalized',
}]);
function account(index, kind) {
  const entry = value[index];
  assert.equal(entry?.owner, loader.toBase58());
  assert.equal(entry.executable, kind === 2);
  assert.equal(entry.data[1], 'base64');
  const bytes = Buffer.from(entry.data[0], 'base64');
  assert.equal(bytes.readUInt32LE(), kind);
  return bytes;
}

console.log({ observed: new Date().toISOString(), genesis, finalizedSlot: context.slot });
for (const [i, id] of programs.entries()) {
  const program = account(2 * i, 2);
  const programData = keys[2 * i + 1];
  assert.equal(new PublicKey(program.subarray(4)).toBase58(), programData);
  const data = account(2 * i + 1, 3);
  const upgradedAtSlot = Number(data.readBigUInt64LE(4));
  assert.ok(Number.isSafeInteger(upgradedAtSlot) && upgradedAtSlot <= context.slot && [0, 1].includes(data[12]));
  const binary = data.subarray(45);
  const sha256IncludingPadding = createHash('sha256').update(binary).digest('hex');
  console.log({
    id, programData, upgradedAtSlot,
    authority: data[12] ? new PublicKey(data.subarray(13, 45)).toBase58() : null,
    bytesAfterHeader: binary.length, sha256IncludingPadding,
  });
  if (process.argv.includes('--capture')) {
    assert.equal(sha256IncludingPadding, pins[id], 'Deployment changed, review before using this binary');
    const dir = new URL('./.local/', import.meta.url);
    await mkdir(dir, { recursive: true });
    const file = new URL(id + '.so', dir);
    try { await writeFile(file, binary, { flag: 'wx' }); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      assert.deepEqual(await readFile(file), binary);
    }
  }
}
for (const [account, bytes] of Object.entries(sizes)) {
  const rentLamports = await read('getMinimumBalanceForRentExemption', [bytes, { commitment: 'finalized' }]);
  assert.ok(Number.isSafeInteger(rentLamports) && rentLamports > 0);
  console.log({ account, bytes, rentLamports });
}
