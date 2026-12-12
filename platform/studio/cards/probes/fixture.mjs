// Offline Umi fixture. Public keys are synthetic. The RPC adapter cannot send.
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { createNoopSigner, lamports, publicKey, signerIdentity, some } from '@metaplex-foundation/umi';
import * as cm from '@metaplex-foundation/mpl-core-candy-machine';
import * as core from '@metaplex-foundation/mpl-core';
import { MINT_LIMIT, SUPPLY } from '../cards.mjs';

export const key = n => publicKey(new Uint8Array(32).fill(n));
export const signer = n => createNoopSigner(key(n));
export const umi = createUmi('http://127.0.0.1:1')
  .use(signerIdentity(signer(1))).use(core.mplCore()).use(cm.mplCandyMachine());
umi.rpc = { getCluster: () => 'devnet', getRent: async () => lamports(0n) };
export const destination = key(3);
export const config = {
  candyMachine: signer(2), collection: key(4), collectionUpdateAuthority: signer(1),
  itemsAvailable: BigInt(SUPPLY), isMutable: true,
  configLineSettings: some({
    prefixName: 'Card #', nameLength: 4, prefixUri: 'https://example.invalid/', uriLength: 9,
    isSequential: true,
  }),
  guards: {
    solPayment: some({ lamports: lamports(10_000_000n), destination }),
    startDate: some({ date: 1_800_000_000n }),
    mintLimit: some({ id: 1, limit: MINT_LIMIT }),
  },
  // Both test labels inherit all default guards. A real single phase needs no groups.
  groups: [{ label: 'first', guards: {} }, { label: 'later', guards: {} }],
};

export const guardSerializer = cm.getCandyGuardDataSerializer(umi, umi.programs.get('mplCoreCandyGuard'));
export const sizes = {
  machine: cm.getCandyMachineSize(config.itemsAvailable, config.configLineSettings),
  guard: cm.CANDY_GUARD_DATA + guardSerializer.serialize(config).length,
  counter: cm.getMintCounterSize(),
};

export const pack = builder => builder.items.map(({ instruction: ix }) => ({
  program: ix.programId, keys: ix.keys, data: Buffer.from(ix.data).toString('base64'),
}));

export function attributePacket(asset, collection, authority, { level, attributes }, add = false) {
  const method = add ? core.addPlugin : core.updatePlugin;
  return pack(method(umi, {
    asset, collection, authority,
    plugin: { type: 'Attributes', attributeList: [
      { key: 'Level', value: String(level) }, { key: 'Model', value: attributes.model },
      { key: 'Backdrop', value: attributes.backdrop }, { key: 'Symbol', value: attributes.symbol },
    ] },
  }));
}
