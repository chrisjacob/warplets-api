// Optional, explicit SDK cross-check. Only use the isolated lab installation.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createRequire} from 'node:module';
import {PROGRAM, STORAGE} from './registry.mjs';

const isolated = createRequire(new URL('../meteora/package.json',import.meta.url));
const {PublicKey} = isolated('@solana/web3.js');

test('official Pro Storage and both Core SOL/USD shard-zero addresses derive locally',()=>{
  const derive = (program,seeds) => {
    const [address,bump] = PublicKey.findProgramAddressSync(seeds,new PublicKey(program));
    return [address.toBase58(),bump];
  };
  const hermesId = Buffer.from('ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d','hex');
  const seeds = [Buffer.alloc(2),hermesId];
  assert.deepEqual(derive(PROGRAM,[Buffer.from('storage')]),[STORAGE,255]);
  assert.deepEqual(derive('pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT',seeds),
    ['7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE',252]);
  assert.deepEqual(derive('pyt2F414BA6dPttK6RddPZUdHfapoBN24GL5wbrPCou',seeds),
    ['7AviUf9nL62mcxNbQGKm4nKDQnPjswo6c5MX4D57HmyE',253]);
});
