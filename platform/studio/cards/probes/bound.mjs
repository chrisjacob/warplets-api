// Private child of bound.py. No wallet, HTTP handler, entropy fetch or preview API.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { createNoopSigner, publicKey, signerIdentity, some } from '@metaplex-foundation/umi';
import * as cm from '@metaplex-foundation/mpl-core-candy-machine';
import * as core from '@metaplex-foundation/mpl-core';
import { PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { roundTime, leadMs } from '../../../randomness/request-plan.mjs';
import { digest } from '../../access/validation.mjs';
import { mondayUtc } from '../../earn/awards.mjs';
import { openCombinedJournal } from '../../rewards/journal.mjs';
import { openDrawJournal } from '../integration/journal.mjs';
import { recordIntent, bindReveal, reconcileDraw } from '../recovery/replay.mjs';
import { attributePacket, guardSerializer, pack, umi } from './fixture.mjs';

const mode = process.argv[2];
assert.ok(['mint', 'upgrade'].includes(mode) && !process.stdin.isTTY && !process.stdout.isTTY);
const pair = mode === 'upgrade';
const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const receive = async () => JSON.parse((await input.next()).value);
const send = object => process.stdout.write(JSON.stringify(object) + '\n');
const proof = JSON.parse(readFileSync(new URL('../../../beacon/fixtures/round-30000000.json', import.meta.url)));
const at = roundTime(proof.round) / 1000, committedAt = at - leadMs / 1000;
const opensAt = committedAt - 10, start = mondayUtc(opensAt);
const price = 10_000_000n;
const illustrative = pair ? 123_456 : 0; // No USD/SOL conversion.
send({ opensAt, committedAt, at });
const { admin, machine, collection, destination, buyer, assets, mints, prior } = await receive();
const sign = key => createNoopSigner(publicKey(key));
umi.use(signerIdentity(sign(admin)));
assert.equal(new Set([admin, machine, collection, destination, buyer, ...assets]).size, 5 + assets.length);
assert.equal(assets.length, pair ? 2 : 1);
assert.equal(mints.length, assets.length);
const bytes = account => Buffer.from(account.data, 'base64');
const guard = cm.findCandyGuardPda(umi, { base: publicKey(machine) })[0];
const counter = cm.findMintCounterPda(umi, {
  user: publicKey(buyer), candyMachine: publicKey(machine), candyGuard: guard, id: 1,
})[0];

// Compare exact signed instructions, including all account roles after message compilation.
function signed(wire, payer, packets) {
  const raw = Buffer.from(wire, 'base64');
  const tx = Transaction.from(raw);
  assert.ok(tx.verifySignatures());
  assert.deepEqual(tx.serialize(), raw);
  assert.equal(tx.feePayer.toBase58(), payer);
  const flags = new Map([[payer, { isSigner: true, isWritable: true }]]);
  for (const { keys } of packets) for (const k of keys) {
    const f = flags.get(k.pubkey) ?? { isSigner: false, isWritable: false };
    flags.set(k.pubkey, { isSigner: f.isSigner || k.isSigner, isWritable: f.isWritable || k.isWritable });
  }
  assert.deepEqual(tx.instructions.map(ix => ({
    program: ix.programId.toBase58(), data: ix.data.toString('base64'),
    keys: ix.keys.map(k => ({ ...k, pubkey: k.pubkey.toBase58() })),
  })), packets.map(({ program, keys, data }) => ({
    program, data, keys: keys.map(({ pubkey }) => ({ pubkey, ...flags.get(pubkey) })),
  })));
}

function checkAsset(account, i, card) {
  assert.equal(account.program, core.MPL_CORE_PROGRAM_ID);
  const raw = bytes(account);
  const asset = core.deserializeAssetV1({ publicKey: publicKey(assets[i]), data: raw,
    owner: publicKey(account.program), executable: false, lamports: 0n, rentEpoch: 0n });
  assert.equal(asset.owner, buyer);
  assert.deepEqual(asset.updateAuthority, { type: 'Collection', address: collection });
  const ordinal = String(i + 1).padStart(4, '0');
  assert.equal(asset.name, 'Card #' + ordinal);
  assert.equal(asset.uri, 'https://example.invalid/' + ordinal + '.json');
  if (!card) return assert.equal(asset.attributes, undefined);
  assert.equal(card.assetId, assets[i]);
  assert.equal(card.owner, buyer);
  assert.equal(asset.attributes.authority.type, 'UpdateAuthority');
  assert.deepEqual(asset.attributes.attributeList, [
    { key: 'Level', value: String(card.level) }, { key: 'Model', value: card.attributes.model },
    { key: 'Backdrop', value: card.attributes.backdrop }, { key: 'Symbol', value: card.attributes.symbol },
  ]);
}

function checkMint({ tx, before, after, failed, at: minted }, i) {
  assert.equal(failed, false);
  assert.equal(minted, pair ? opensAt : committedAt);
  const expected = pack(cm.mintV1(umi, {
    collection: publicKey(collection), candyMachine: publicKey(machine), asset: sign(assets[i]),
    payer: sign(buyer), minter: sign(buyer), owner: publicKey(buyer), group: some('first'),
    mintArgs: { solPayment: some({ destination: publicKey(destination) }), mintLimit: some({ id: 1 }) },
  }));
  assert.equal(expected[0].keys.at(-1).pubkey, counter);
  signed(tx, buyer, expected);
  assert.equal(before.assets[i], null);
  checkAsset(after.assets[i], i);
  assert.deepEqual(before.guard, after.guard);
  assert.equal(before.guard.program, cm.MPL_CORE_CANDY_GUARD_PROGRAM_ID);
  const [data] = guardSerializer.deserialize(bytes(before.guard).subarray(cm.CANDY_GUARD_DATA));
  assert.equal(data.guards.solPayment.value.lamports.basisPoints, price);
  assert.equal(data.guards.solPayment.value.destination, destination);
  assert.equal(data.guards.startDate.value.date, BigInt(opensAt));
  assert.deepEqual(data.guards.mintLimit.value, { id: 1, limit: 10 });
  for (const [snapshot, n] of [[before, i], [after, i + 1]]) {
    assert.equal(snapshot.machine.program, cm.MPL_CORE_CANDY_MACHINE_CORE_PROGRAM_ID);
    assert.equal(new PublicKey(bytes(snapshot.machine).subarray(40, 72)).toBase58(), guard);
    assert.equal(bytes(snapshot.machine).readBigUInt64LE(104), BigInt(n));
    if (n === 0) assert.equal(snapshot.counter, null);
    else {
      assert.equal(snapshot.counter.program, cm.MPL_CORE_CANDY_GUARD_PROGRAM_ID);
      assert.equal(bytes(snapshot.counter).readUInt16LE(), n);
    }
  }
  assert.equal(BigInt(after.destination - before.destination), price);
  assert.ok(BigInt(before.buyer - after.buyer) > price); // also pays fees and rent
  if (i) assert.deepEqual(before, mints[i - 1].after);
}
mints.forEach(checkMint);
const paid = structuredClone(mints[0]);
paid.after.destination--;
assert.throws(() => checkMint(paid, 0));
assert.deepEqual({ ...prior, assets: mints.at(-1).after.assets }, mints.at(-1).after);
const lineage = digest(['10x.core.lab.mints.v1', machine, collection, destination, buyer, assets, mints]);
const db = new DatabaseSync(':memory:'), log = new DatabaseSync(':memory:');
const initial = openCombinedJournal(db);
const cut = (at, order = 0) => ({ at, slot: at, order });
initial.append([
  { kind: 'earn', eventId: 'week', action: 'open', body: { at: start, start }, slot: start, order: 0 },
  { kind: 'open', eventId: 'founding', id: collection, founding: true,
    opensAt, priceLamports: price, ...cut(start, 1) },
  { kind: 'launch', eventId: 'live', id: collection, successful: true, ...cut(start, 2) },
]);
if (pair) initial.append(assets.map((assetId, i) => ({
  kind: 'mint', eventId: 'seed-' + i, id: collection, owner: buyer, assetId, paidLamports: price,
  ...cut(opensAt, i), draw: { ticket: 0, proofId: digest(['trusted seed', lineage, i]),
    attributes: { model: 'Test', backdrop: 'Night', symbol: 'Star' } },
})));
const prefix = initial.checkpoint();
const reviewed = p => openDrawJournal(db, { expectedHead: p.head });
const priorCards = assets.map((key, i) => {
  const card = pair ? reviewed(prefix).card(key) : undefined;
  checkAsset(prior.assets[i], i, card);
  return card;
});
const event = { owner: buyer, eventId: mode + '-' + lineage, ...(pair
  ? { primary: assets[0], secondary: assets[1], primaryVersion: 1, secondaryVersion: 1,
    rerollArtwork: true, paidUsd: 2n }
  : { id: collection, assetId: assets[0], paidLamports: price }) };
const traitChoices = Object.fromEntries(['model', 'backdrop', 'symbol'].map(k =>
  [k, [{ name: 'Red', weight: 1 }, { name: 'Blue', weight: 3 }]]));
const intent = recordIntent(db, log, prefix, { kind: mode, event, committedAt, traitChoices });
const pin = await bindReveal(db, log, intent.pin, proof, cut(at));
const memoId = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

function plan(result, invalid = false) {
  const value = result.receipt.result;
  const cards = pair ? [value.primary, value.secondary] : [value];
  const commitment = digest(['10x.core.lab.v1', lineage, pin, result.requestDigest,
    result.proofId, result.head, prior, destination, illustrative]);
  const memo = { program: memoId, keys: [], data: Buffer.from(commitment).toString('base64') };
  const packets = cards.flatMap((card, i) => attributePacket(publicKey(assets[i]), publicKey(collection),
    sign(invalid && i === assets.length - 1 ? buyer : admin), card, !pair));
  const payment = pair ? [SystemProgram.transfer({
    fromPubkey: new PublicKey(buyer), toPubkey: new PublicKey(destination), lamports: illustrative,
  })].map(ix => ({
    program: ix.programId.toBase58(), data: ix.data.toString('base64'),
    keys: ix.keys.map(k => ({ ...k, pubkey: k.pubkey.toBase58() })),
  })) : [];
  return { cards, packets: [...packets, memo], signedPackets: [...payment, ...packets, memo] };
}

function matches(observation, expected, failed) {
  const { tx, at: observedAt, before, after } = observation;
  signed(tx, admin, expected.signedPackets);
  assert.equal(observedAt, at);
  assert.equal(observation.failed, failed);
  assert.deepEqual(before, prior);
  if (failed) return assert.deepEqual(after, before);
  assert.deepEqual(after, { ...before, assets: after.assets,
    destination: before.destination + illustrative, buyer: before.buyer - illustrative });
  assert.equal(after.assets.length, assets.length);
  expected.cards.forEach((card, i) => checkAsset(after.assets[i], i, card));
}

await assert.rejects(reconcileDraw(db, log, pin, async result => {
  const rejected = plan(result, true);
  send({ invalid: rejected.packets });
  matches(await receive(), rejected, true);
  return false;
}), /Unverified Card/);
assert.deepEqual(reviewed(prefix).checkpoint(), prefix);
let observed;
// Simulate an interrupted journal write *after* successful VM execution.
// Only the first invocation may request a transaction. Any retry rechecks
// the retained observation and cannot ask the VM for another charge.
db.exec("CREATE TEMP TRIGGER interrupt BEFORE INSERT ON studio_rewards BEGIN SELECT RAISE(ABORT,'lab interruption'); END");
await assert.rejects(reconcileDraw(db, log, pin, async result => {
  const expected = plan(result);
  send({ approved: expected.packets });
  observed = await receive();
  matches(observed, expected, false);
  for (const i of assets.keys()) {
    const stale = structuredClone(observed);
    stale.after.assets[i] = prior.assets[i];
    assert.throws(() => matches(stale, expected, false));
  }
  const short = structuredClone(observed);
  short.after.destination--;
  assert.throws(() => matches(short, expected, false));
  assert.throws(() => matches(observed, plan({ ...result, proofId: '0'.repeat(64) }), false));
  return true;
}), /lab interruption/);
db.exec('DROP TRIGGER interrupt');
assert.deepEqual(reviewed(prefix).checkpoint(), prefix);
const completed = await reconcileDraw(db, log, pin, result => {
  matches(observed, plan(result), false);
  return true;
});
const journal = reviewed(completed.checkpoint);
assert.equal(completed.checkpoint.count, prefix.count + 1);
assert.equal(journal.collection(collection).minted, assets.length);
assets.forEach((asset, i) => {
  const card = journal.card(asset);
  checkAsset(observed.after.assets[i], i, card);
  assert.equal(card.version, pair ? 2 : 1);
  if (pair && !i) assert.deepEqual(card.attributes, priorCards[0].attributes);
});
assert.deepEqual(await reconcileDraw(db, log, pin, () => assert.fail('duplicate posting')), completed);
db.close();
log.close();
send({ confirmed: true });
