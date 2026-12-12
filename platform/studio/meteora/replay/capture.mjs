// Explicit run only. Read public devnet program bytes into ignored local cache.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {PublicKey} from '@solana/web3.js';

const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const pins = JSON.parse(await readFile(new URL('./pins.json', import.meta.url)));

async function read(method, params = []) {
  const response = await fetch('https://api.devnet.solana.com', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(20_000),
    headers:{'content-type':'application/json'}, body:JSON.stringify({jsonrpc:'2.0', id:1, method, params}),
  });
  assert.ok(response.ok, 'Devnet HTTP status ' + response.status);
  const {id, result, error} = await response.json();
  assert.equal(id, 1);
  if (error) throw Error('Devnet RPC error ' + error.code);
  return result;
}

assert.equal(await read('getGenesisHash'), 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG');
const keys = Object.keys(pins).flatMap(id => [
  id, PublicKey.findProgramAddressSync([new PublicKey(id).toBuffer()], loader)[0].toBase58(),
]);
const {context, value} = await read('getMultipleAccounts', [keys, {
  encoding:'base64', commitment:'finalized',
}]);
function account(i, kind) {
  assert.equal(value[i]?.owner, loader.toBase58());
  assert.equal(value[i].executable, kind === 2);
  assert.equal(value[i].data[1], 'base64');
  const bytes = Buffer.from(value[i].data[0], 'base64');
  assert.equal(bytes.readUInt32LE(), kind);
  return bytes;
}

console.log({observedUtc:new Date().toISOString(), finalizedSlot:context.slot});
for (const [i, id] of Object.keys(pins).entries()) {
  const program = account(2*i, 2);
  const data = account(2*i+1, 3);
  assert.equal(new PublicKey(program.subarray(4)).toBase58(), keys[2*i+1]);
  const deployedSlot = Number(data.readBigUInt64LE(4));
  assert.ok(Number.isSafeInteger(deployedSlot) && deployedSlot <= context.slot);
  const binary = data.subarray(45);
  assert.equal(createHash('sha256').update(binary).digest('hex'), pins[id], 'Program changed, review required');
  const dir = new URL('./.local/', import.meta.url);
  await mkdir(dir, {recursive:true});
  const file = new URL(id + '.so', dir);
  try {
    await writeFile(file, binary, {flag:'wx'});
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    assert.deepEqual(await readFile(file), binary);
  }
  console.log({id, deployedSlot, bytes:binary.length, digest:pins[id]});
}
