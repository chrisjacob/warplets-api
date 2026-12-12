// Use the isolated Core fixture's SDK and inert RPC adapter.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {pack, umi} from '../../cards/probes/fixture.mjs';

const require = createRequire(new URL('../../cards/probes/package.json', import.meta.url));
const core = require('@metaplex-foundation/mpl-core');
const {createNoopSigner, publicKey} = require('@metaplex-foundation/umi');
const input = JSON.parse(readFileSync(0, 'utf8'));
const [admin, collection, asset, buyer, target, oracle, receiver] = input.keys.map(k => publicKey(k));
const authority = createNoopSigner(admin);
const {CAN_LISTEN, CAN_REJECT} = core.CheckResult;
const {Transfer, Burn} = core.HookableLifecycleEvent;
const program = umi.programs.get('mplCore');
assert.equal(program.publicKey, core.MPL_CORE_PROGRAM_ID);
assert.equal(core.getMplCoreErrorFromCode(0x17, program).name, 'NotAvailable');
assert.equal(core.getMplCoreErrorFromCode(0x2e, program).name, 'InvalidPluginAdapterTarget');
assert.equal(core.getMplCoreErrorFromCode(0x22, program).name, 'MissingExternalPluginAdapterAccount');

function encode(scope, type) {
  const onAsset = scope === 'asset', control = type === 'Oracle';
  const flag = control ? CAN_REJECT : CAN_LISTEN;
  const initInfo = core.createExternalPluginAdapterInitInfo({
    type, lifecycleChecks: {transfer: [flag], burn: [flag]},
    ...(control ? {baseAddress: oracle, resultsOffset: {type: 'NoOffset'}} : {hookedProgram: target}),
  });
  const args = {collection, payer: authority, authority, initInfo};
  const packets = pack(onAsset ? core.addExternalPluginAdapterV1(umi, {...args, asset})
    : core.addCollectionExternalPluginAdapterV1(umi, args));
  assert.equal(packets.length, 1);
  assert.equal(packets[0].program, program.publicKey);
  const codec = onAsset ? core.getAddExternalPluginAdapterV1InstructionDataSerializer()
    : core.getAddCollectionExternalPluginAdapterV1InstructionDataSerializer();
  const data = Buffer.from(packets[0].data, 'base64');
  const [decoded, end] = codec.deserialize(data);
  assert.equal(end, data.length);
  assert.deepEqual(Buffer.from(codec.serialize(decoded)), data);
  assert.equal(decoded.initInfo.__kind, type);
  const [fields] = decoded.initInfo.fields;
  assert.equal(control ? fields.baseAddress : fields.hookedProgram, control ? oracle : target);
  assert.deepEqual(fields.lifecycleChecks, [[Transfer, {flags: control ? 4 : 1}], [Burn, {flags: control ? 4 : 1}]]);
  return packets;
}

function check(scope, raw) {
  const onAsset = scope === 'asset';
  const decode = onAsset ? core.deserializeAssetV1 : core.deserializeCollectionV1;
  const state = decode({publicKey: onAsset ? asset : collection, owner: program.publicKey,
    data: Buffer.from(raw, 'base64'), executable: false, lamports: 0n, rentEpoch: 0n});
  if (onAsset) {
    assert.equal(state.owner, input.action === 'transfer' ? buyer : receiver);
    assert.deepEqual(state.updateAuthority, {type: 'Collection', address: collection});
  } else assert.equal(state.updateAuthority, admin);
  assert.equal(state.lifecycleHooks, undefined);
  assert.equal(state.linkedLifecycleHooks, undefined);
  assert.equal(state.oracles.length, 1);
  const [plugin] = state.oracles;
  assert.equal(plugin.authority.type, 'UpdateAuthority');
  assert.equal(plugin.baseAddress, oracle);
  assert.deepEqual(plugin.resultsOffset, {type: 'NoOffset'});
  assert.deepEqual(plugin.lifecycleChecks, {transfer: [CAN_REJECT], burn: [CAN_REJECT]});
  return state;
}

if (input.action) {
  assert.ok(['transfer', 'burn'].includes(input.action));
  const card = check('asset', input.after.asset);
  const group = check('collection', input.after.collection);
  const owner = createNoopSigner(card.owner);
  const args = {authority: owner, payer: owner};
  const low = {...args, asset, collection};
  const high = {...args, asset: card, collection: group};
  const plain = pack(input.action === 'transfer' ? core.transferV1(umi, {...low, newOwner: receiver})
    : core.burnV1(umi, low));
  const aware = pack(input.action === 'transfer' ? core.transfer(umi, {...high, newOwner: receiver})
    : core.burn(umi, high));
  assert.equal(plain.length, 1);
  assert.deepEqual(aware, [{...plain[0], keys: [...plain[0].keys,
    {pubkey: oracle, isSigner: false, isWritable: false}]}]);
  console.log(JSON.stringify({plain, aware}));
} else {
  const {Pass} = core.ExternalValidationResult;
  const validation = core.oracleValidation('V1', {create: Pass, transfer: Pass, burn: Pass, update: Pass});
  const data = core.getOracleValidationSerializer().serialize(validation);
  assert.deepEqual(core.deserializeOracleValidation(data, {type: 'NoOffset'}), validation);
  const plans = Object.fromEntries(['asset', 'collection'].map(scope =>
    [scope, Object.fromEntries(['LifecycleHook', 'LinkedLifecycleHook', 'Oracle'].map(type =>
      [type, encode(scope, type)]))]));
  console.log(JSON.stringify({...plans, oracleData: Buffer.from(data).toString('base64')}));
}
