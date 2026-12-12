// Construct and decode instructions only. No signing, simulation or submission.
import assert from 'node:assert/strict';
import test from 'node:test';
import { some, isNone } from '@metaplex-foundation/umi';
import * as cm from '@metaplex-foundation/mpl-core-candy-machine';
import * as core from '@metaplex-foundation/mpl-core';
import { PublicKey } from '@solana/web3.js';
import { config, destination, guardSerializer, key, signer, sizes, umi } from './fixture.mjs';

test('SDK wraps a 1,000-line machine with shared default guards, free from phase overrides', async () => {
  const setup = await cm.create(umi, config);
  const [allocate, init, guard, wrap] = setup.items.map(i => i.instruction);
  assert.equal(init.programId, cm.MPL_CORE_CANDY_MACHINE_CORE_PROGRAM_ID);
  assert.equal(guard.programId, cm.MPL_CORE_CANDY_GUARD_PROGRAM_ID);
  assert.equal(wrap.programId, guard.programId);
  assert.deepEqual(sizes, { machine: 17790, guard: 164, counter: 2 });
  assert.equal(Buffer.from(allocate.data).readBigUInt64LE(12), BigInt(sizes.machine));
  const [machine] = cm.getInitializeCandyMachineInstructionDataSerializer().deserialize(init.data);
  assert.equal(machine.itemsAvailable, 1000n);
  assert.ok(machine.isMutable && machine.configLineSettings.value.isSequential && isNone(machine.hiddenSettings));
  assert.equal(Buffer.from(guard.data).readUInt32LE(8), guard.data.length - 12);
  const [data, offset] = guardSerializer.deserialize(guard.data.slice(12));
  assert.equal(offset, guard.data.length - 12);
  assert.deepEqual(data.guards.mintLimit.value, { limit: 10, id: 1 });
  assert.equal(data.guards.startDate.value.date, 1_800_000_000n);
  assert.equal(data.guards.solPayment.value.lamports.basisPoints, 10_000_000n);
  assert.equal(data.guards.solPayment.value.destination, destination);
  assert.ok(isNone(data.guards.endDate));
  assert.deepEqual(data.groups.map(g => g.label), ['first', 'later']);
  for (const g of data.groups) assert.ok(Object.values(g.guards).every(isNone));
});

test('both phases pass the same writable mint counter, derived from minter even for a gift', () => {
  const candyMachine = config.candyMachine.publicKey;
  const candyGuard = cm.findCandyGuardPda(umi, { base: candyMachine })[0];
  const mint = (label, minter, payer, owner) => cm.mintV1(umi, {
    candyMachine, collection: config.collection, asset: signer(9), minter, payer,
    owner, group: some(label), mintArgs: { mintLimit: some({ id: 1 }), solPayment: some({ destination }) },
  }).items[0].instruction;
  const first = mint('first', signer(5), signer(5), key(5));
  const later = mint('later', signer(5), signer(6), key(7));
  const other = mint('later', signer(6), signer(6), key(7));
  const derive = (user, id) => PublicKey.findProgramAddressSync([
    Buffer.from('mint_limit'), Buffer.of(id), ...[user, candyGuard, candyMachine].map(k => new PublicKey(k).toBuffer()),
  ], new PublicKey(cm.MPL_CORE_CANDY_GUARD_PROGRAM_ID))[0].toBase58();
  assert.notDeepEqual(first.data, later.data);
  for (const ix of [first, later]) {
    assert.equal(ix.programId, cm.MPL_CORE_CANDY_GUARD_PROGRAM_ID);
    assert.equal(ix.keys[0].pubkey, candyGuard);
    assert.equal(ix.keys[5].pubkey, key(5));
    assert.ok(ix.keys[4].isSigner && ix.keys[5].isSigner);
    assert.equal(ix.keys[9].pubkey, core.MPL_CORE_PROGRAM_ID);
    assert.equal(ix.keys.at(-2).pubkey, destination);
    assert.equal(ix.keys.at(-1).pubkey, derive(key(5), 1));
    assert.ok(ix.keys.at(-1).isWritable && !ix.keys.at(-1).isSigner);
  }
  assert.equal(other.keys.at(-1).pubkey, derive(key(6), 1));
  assert.notEqual(later.keys.at(-1).pubkey, other.keys.at(-1).pubkey);
  assert.notEqual(derive(key(5), 1), derive(key(5), 2));
});

test('Core encodes a 5% collection royalty target and two distinct asset attribute updates', () => {
  const creation = core.createCollection(umi, {
    collection: signer(4), name: 'Fixture', uri: 'https://example.invalid/collection',
    plugins: [{ type: 'Royalties', basisPoints: 500, creators: [{ address: destination, percentage: 100 }],
      ruleSet: core.ruleSet('None') }],
  }).items[0].instruction;
  const [data] = core.getCreateCollectionV2InstructionDataSerializer().deserialize(creation.data);
  const royalty = data.plugins.value[0].plugin;
  assert.equal(royalty.__kind, 'Royalties');
  assert.equal(royalty.fields[0].basisPoints, 500);
  assert.equal(royalty.fields[0].ruleSet.__kind, 'None');
  const update = (asset, level) => core.updatePlugin(umi, {
    asset, collection: config.collection,
    plugin: { type: 'Attributes', attributeList: [
      { key: 'Level', value: String(level) }, { key: 'Model', value: 'Comet' },
      { key: 'Backdrop', value: 'Night' }, { key: 'Symbol', value: 'Star' },
    ] },
  });
  const pair = update(key(6), 2).add(update(key(7), 1));
  assert.equal(pair.items.length, 2);
  for (const [i, { instruction }] of pair.items.entries()) {
    assert.equal(instruction.programId, core.MPL_CORE_PROGRAM_ID);
    assert.equal(instruction.keys[0].pubkey, key(6 + i));
    const [change] = core.getUpdatePluginV1InstructionDataSerializer().deserialize(instruction.data);
    assert.equal(change.plugin.__kind, 'Attributes');
    const { attributeList } = change.plugin.fields[0];
    assert.deepEqual(attributeList.map(row => row.key), ['Level', 'Model', 'Backdrop', 'Symbol']);
    assert.equal(attributeList[0].value, String(2 - i));
  }
});
