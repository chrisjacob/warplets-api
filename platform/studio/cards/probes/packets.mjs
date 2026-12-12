// Encode instructions for the isolated Python LiteSVM process. stdin contains
// disposable public addresses and the simulator's rent figure. No key material.
import { readFileSync } from 'node:fs';
import { createNoopSigner, publicKey, signerIdentity, lamports, some } from '@metaplex-foundation/umi';
import * as core from '@metaplex-foundation/mpl-core';
import * as cm from '@metaplex-foundation/mpl-core-candy-machine';
import { umi, config, sizes } from './fixture.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const keys = input.keys.map(k => publicKey(k));
const signer = i => createNoopSigner(keys[i]);
const [admin, candyMachine, collection, destination, buyer, receiver] = keys;
const assets = keys.slice(6, 17);
umi.use(signerIdentity(signer(0)));
umi.rpc.getRent = async n => {
  if (n !== sizes.machine) throw Error('Unexpected machine size');
  return lamports(BigInt(input.rent));
};
const candyGuard = cm.findCandyGuardPda(umi, { base: candyMachine })[0];
const counter = cm.findMintCounterPda(umi, { user: buyer, candyMachine, candyGuard, id: 1 })[0];
const guards = { ...config.guards, solPayment: some({ ...config.guards.solPayment.value, destination }) };
const pack = builder => builder.items.map(({ instruction: ix }) => ({
  program: ix.programId, keys: ix.keys, data: Buffer.from(ix.data).toString('base64'),
}));
const setup = core.createCollection(umi, {
  collection: signer(2), updateAuthority: admin, name: 'Local fixture', uri: 'https://example.invalid/',
  plugins: [{ type: 'Royalties', basisPoints: 500, creators: [{ address: destination, percentage: 100 }],
    ruleSet: { type: 'ProgramAllowList', addresses: [publicKey('11111111111111111111111111111111')] } }],
});
const create = await cm.create(umi, {
  ...config, candyMachine: signer(1), collection, collectionUpdateAuthority: signer(0), guards,
});
const lines = Array.from({ length: 1000 }, (_, i) => ({
  name: String(i + 1).padStart(4, '0'), uri: String(i + 1).padStart(4, '0') + '.json',
}));
const load = [];
for (let i = 0; i < lines.length; i += 40) {
  load.push(pack(cm.addConfigLines(umi, { candyMachine, index: i, configLines: lines.slice(i, i + 40) })));
}

const mint = (i, payment = destination, payer = 4, minter = 4) => pack(cm.mintV1(umi, {
  collection, candyMachine, asset: signer(6 + i), payer: signer(payer), minter: signer(minter),
  owner: i <= 10 ? buyer : keys[minter], group: some(i < 5 ? 'first' : 'later'),
  mintArgs: { solPayment: some({ destination: payment }), mintLimit: some({ id: 1 }) },
}));
const transfer = pack(core.transferV1(umi, {
  asset: assets[0], collection, payer: signer(4), authority: signer(4), newOwner: receiver,
}));
const returnGift = pack(core.transferV1(umi, {
  asset: assets[0], collection, payer: signer(5), authority: signer(5), newOwner: buyer,
}));
function attributes(i, level, add = false, who = 0) {
  const method = add ? core.addPlugin : core.updatePlugin;
  return pack(method(umi, {
    asset: assets[i], collection, authority: signer(who),
    plugin: { type: 'Attributes', attributeList: [
      { key: 'Level', value: String(level) }, { key: 'Model', value: 'Test' },
      { key: 'Backdrop', value: 'Night' }, { key: 'Symbol', value: 'Star' },
    ] },
  }));
}
const duplicate = pack(cm.updateCandyGuard(umi, {
  candyGuard, guards, groups: [{ label: 'first', guards: { mintLimit: guards.mintLimit } }],
}));
const resize = who => pack(cm.updateCandyMachine(umi, {
  candyMachine, authority: signer(who), data: {
    itemsAvailable: 1001n, maxEditionSupply: 0n, isMutable: true, hiddenSettings: null,
    configLineSettings: config.configLineSettings,
  },
}));
const ownerGuard = pack(cm.updateCandyGuard(umi, {
  candyGuard, guards, groups: config.groups, payer: signer(4), authority: signer(4),
}));
process.stdout.write(JSON.stringify({
  setup: pack(setup), create: pack(create), load, duplicate, counter, candyGuard,
  resizeByOwner: resize(4), resizeByAuthority: resize(0), ownerGuard,
  mints: assets.map((_, i) => mint(i)), wrongPayment: mint(0, receiver), transfer, returnGift,
  sponsored: mint(10, destination, 0), gift: mint(10, destination, 5, 5),
  remaining: input.minters.map((n, i) => mint(i + 11, destination, n, n)),
  reveal: [...attributes(1, 1, true), ...attributes(2, 1, true)],
  invalidPair: [...attributes(1, 2), ...attributes(2, 4, false, 4)],
  validPair: [...attributes(1, 2), ...attributes(2, 4)],
}));
