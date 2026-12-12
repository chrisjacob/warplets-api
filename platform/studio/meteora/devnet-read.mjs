// Explicit opt-in. Read only public program accounts, never a wallet or local RPC configuration.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';

const endpoint = 'https://api.devnet.solana.com';
const genesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const programs = [
  {
    name: 'Presale',
    id: 'presSVxnf9UU8jMxhgSMqaRwNiT36qeBdNeTRKjTdbj',
    // SDK tests/fixtures/presale.so at d128068
    length: 774288,
    digest: '0b4945aacdbb2b19b293f66f64a799d5b8cdf3d45ec071cb31a8a4bad5136362',
  },
  {
    name: 'DAMM v2',
    id: 'cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG',
    // SDK tests/fixtures/cp_amm.so at 10e8ca3
    length: 1429448,
    digest: '586ed1f98c38db6cc4f3f03382575a2ae82671c0532a29aeddd8aa77c56924c9',
  },
];

async function read(method, params = []) {
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert.ok(response.ok, 'Devnet HTTP status ' + response.status);
  const { id, result, error } = await response.json();
  assert.equal(id, 1);
  if (error) throw Error('Devnet RPC error ' + error.code);
  return result;
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function decode(account, executable, kind) {
  assert.ok(account, 'Missing devnet account');
  assert.equal(account.owner, loader.toBase58());
  assert.equal(account.executable, executable);
  assert.equal(account.data[1], 'base64');
  const bytes = Buffer.from(account.data[0], 'base64');
  assert.equal(bytes.readUInt32LE(), kind);
  return bytes;
}

assert.equal(await read('getGenesisHash'), genesis);
const keys = programs.flatMap(({ id }) => [
  id, PublicKey.findProgramAddressSync([new PublicKey(id).toBuffer()], loader)[0].toBase58(),
]);
const { context, value } = await read('getMultipleAccounts', [
  keys, { encoding: 'base64', commitment: 'finalized' },
]);
console.log(JSON.stringify({ observedUtc: new Date().toISOString(), genesis, slot: context.slot }));
for (const [i, { name, id, length, digest }] of programs.entries()) {
  const program = decode(value[2 * i], true, 2);
  const programData = new PublicKey(program.subarray(4, 36)).toBase58();
  assert.equal(programData, keys[2 * i + 1]);
  const data = decode(value[2 * i + 1], false, 3);
  const slot = Number(data.readBigUInt64LE(4));
  assert.ok(Number.isSafeInteger(slot) && slot <= context.slot);
  assert.ok([0, 1].includes(data[12]));
  const binary = data.subarray(45);
  assert.equal(binary.readUInt32BE(), 0x7f454c46, 'Expected ELF');
  const matchesFixture = binary.length >= length &&
    sha256(binary.subarray(0, length)) === digest && binary.subarray(length).every(x => x === 0);
  console.log(JSON.stringify({
    name, id, programData, lastDeployedSlot: slot, upgradeable: data[12] === 1,
    allocatedBytes: binary.length, allocatedSha256: sha256(binary), matchesFixture,
  }));
  if (!matchesFixture) process.exitCode = 1;
}
