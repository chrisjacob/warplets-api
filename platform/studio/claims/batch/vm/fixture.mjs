// Public addresses in, unsigned local fixture out. On the second pass rebuild
// every proof from a fresh book and reconcile only the observed VM receipts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openRoster } from '../roster/journal.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { umi } from '../../../cards/probes/fixture.mjs';
import { RewardBook } from '../../../rewards/book.mjs';
import { REWARDS_PROGRAM } from '../../../../claims/recorded-codecs.mjs';
import { BatchLedger } from '../ledger.mjs';
import { accountsFor } from '../tree.mjs';

const probe = createRequire(new URL('../../../cards/probes/package.json', import.meta.url));
const { createNoopSigner, publicKey, signerIdentity } = probe('@metaplex-foundation/umi');
const core = probe('@metaplex-foundation/mpl-core');
const { assets, owners, buyer, authority, collection, mint, seeds, startSlot, observations, balances } =
  JSON.parse(readFileSync(0, 'utf8'));
assert.ok([3, 1000].includes(assets.length));
const start = 1_800_000_000, first = start + 60, second = start + 181;
const meme = 'fixture', priceLamports = 10_000_000n;
const attributes = { model: 'Test', backdrop: 'Night', symbol: 'Star' };
const book = new RewardBook();
const initial = [];
function issue(kind, order, fields) {
  const entry = { kind, order, eventId: 'initial' + order, slot: startSlot, at: start, id: meme, ...fields };
  book.apply(entry);
  initial.push(entry);
}
issue('open', 0, { priceLamports, founding: true, opensAt: start });
issue('launch', 1, { successful: true });
for (const [i, assetId] of assets.entries()) {
  const proofId = createHash('sha256').update(assetId).digest('hex');
  issue('mint', i + 2, { assetId, owner: owners[Math.floor(i / 10)], paidLamports: priceLamports,
    draw: { proofId, ticket: 0, attributes } });
}
const batch = new BatchLedger(book, { meme, mint, authority, assets });
const signer = key => createNoopSigner(publicKey(key));
umi.use(signerIdentity(signer(authority)));
function pack(builder) {
  assert.equal(builder.items.length, 1);
  const { programId, keys, data } = builder.items[0].instruction;
  return { programId, keys, data: Buffer.from(data).toString('base64') };
}
function wrappers(asset, owner) {
  // VM appends the CPI payload and its account metas to this SDK envelope.
  return [REWARDS_PROGRAM, 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'].map(programId =>
    pack(core.executeV1(umi, { asset, collection, payer: signer(owner), programId, instructionData: new Uint8Array() })));
}

if (!observations) {
  // Prospective roots only. Neither this preview nor the VM supplies trust in
  // upstream mints, historical entitlement, or a production authority.
  const cuts = [first, second].map((at, i) => {
    const seed = seeds[i];
    const { total, root, leaves } = batch.preview(at);
    const record = { seed, mint, authority, ...accountsFor(mint, authority, seed),
      total, root, balance: total, claimed: 0n, at, slot: startSlot + i + 1, order: 0 };
    batch.register(record);
    assert.equal(leaves.length, assets.length);
    return { ...record, leaves };
  });
  assert.notEqual(cuts[0].root, cuts[1].root);
  const metadata = { name: 'Local claim drill', uri: 'https://example.invalid/' };
  const createCollection = pack(core.createCollection(umi, {
    ...metadata, collection: signer(collection), updateAuthority: authority,
    plugins: [{ type: 'Royalties', basisPoints: 500, creators: [{ address: authority, percentage: 100 }],
      ruleSet: { type: 'ProgramAllowList', addresses: ['11111111111111111111111111111111'] } }],
  }));
  const cards = assets.map(asset => {
    const { owner, level } = book.card(asset);
    const attributeList = [{ key: 'Level', value: String(level) }, { key: 'Model', value: attributes.model },
      { key: 'Backdrop', value: attributes.backdrop }, { key: 'Symbol', value: attributes.symbol }];
    return { owner, level, wrappers: wrappers(asset, owner), create: pack(core.create(umi, {
      ...metadata, asset: signer(asset), collection: { publicKey: collection }, authority: signer(authority),
      owner, plugins: [{ type: 'Attributes', attributeList }],
    })) };
  });
  const seller = signer(owners[0]);
  const transfer = pack(core.transferV1(umi, { asset: assets[0], collection, payer: seller,
    authority: seller, newOwner: buyer }));
  process.stdout.write(JSON.stringify({ start, cuts, createCollection, cards, transfer,
    buyerWrappers: wrappers(assets[0], buyer) }, (_, v) => typeof v === 'bigint' ? String(v) : v));
} else {
  // Retain the fixed-roster check as an independent comparison. The journal
  // replays the same ordered receipts, reserving each root before its funding.
  const db = new DatabaseSync(':memory:');
  const config = { meme, mint, authority };
  let journal = openRoster(db, config);
  const reopen = () => { journal = openRoster(db, config, journal.checkpoint()); };
  for (let i = 0; i < initial.length; i += 500) journal.append(...initial.slice(i, i + 500));
  const proofs = new Map();
  let count = 0, funded = 0n;
  const snapshot = s => Object.fromEntries(Object.entries(s).map(([k, value]) => [k, BigInt(value)]));
  for (const { kind, ...row } of observations) {
    if (kind === 'transfer') {
      book.apply({ kind, ...row });
      journal.append({ kind, ...row });
    } else if (kind === 'fund') {
      const { leaves } = batch.preview(row.at);
      const account = { ...row, balance: BigInt(row.balance), claimed: BigInt(row.claimed), total: BigInt(row.total) };
      batch.register(account);
      journal.append({ kind: 'cut', at: row.at, slot: row.slot, order: 0,
        seeds: [{ collectionId: meme, seed: row.seed }] });
      if (!proofs.size) reopen();
      const [pending] = journal.pending();
      assert.equal(pending.account.distribution, row.distribution);
      assert.equal(pending.account.root, row.root);
      journal.append({ kind, ...account });
      proofs.set(row.distribution, new Map(leaves.map(l => [l.assetId, l])));
      funded += BigInt(row.total);
    } else {
      assert.equal(kind, 'claim');
      const { assetId, ...record } = row;
      const proof = proofs.get(row.distribution).get(assetId);
      const receipt = { ...record, proof, amount: BigInt(row.amount),
        before: snapshot(row.before), after: snapshot(row.after) };
      assert.equal(batch.accept(receipt).executable, false);
      assert.throws(() => batch.accept(receipt), /Duplicate claim signature/);
      assert.deepEqual(journal.proof(row.distribution, assetId), proof);
      const event = { kind, ...receipt };
      if (!count) {
        const prior = journal.checkpoint();
        journal.append(event); // Lose the seller's first acknowledgement before transfer.
        assert.throws(() => openRoster(db, config, prior), /Unconfirmed/);
        journal = openRoster(db, config, prior, [event]);
      } else journal.append(event);
      const paid = journal.checkpoint();
      assert.deepEqual(journal.append(event), paid);
      count++;
    }
  }
  reopen();
  assert.deepEqual(journal.pending(), []);
  assert.equal(proofs.size, 2);
  assert.equal(count, 2 * assets.length + 1);
  for (const [distribution, leaves] of proofs) {
    for (const asset of assets) {
      const state = batch.counters(distribution, asset);
      assert.deepEqual(journal.counters(distribution, asset), state);
      assert.equal(state.claim, leaves.get(asset).amount);
      assert.equal(state.distributionPaid, state.total);
    }
  }
  assert.equal(book.card(assets[0]).owner, buyer);
  assert.equal(journal.cardBalance(assets[0], second).owner, buyer);
  for (const wallet of [...owners, buyer]) {
    assert.equal(book.stakeBalance(meme, wallet, second).liquid, BigInt(balances[wallet]));
    assert.equal(journal.liquid(wallet, second), BigInt(balances[wallet]));
  }
  const { earned, paid, claimable } = book.audit(meme, second).cards;
  assert.equal(earned, funded);
  assert.equal(paid, earned);
  assert.equal(claimable, 0n);
  const audit = journal.audit(second);
  assert.equal(audit.paid, earned);
  assert.equal(audit.outstanding + audit.reserved + audit.unassigned, 0n);
  console.log('Roster recovered', journal.checkpoint().count, 'observations with no unpaid amount');
  db.close();
  console.log('Reconciled', count, 'claims,', assets.length, 'Cards,', owners.length + 1,
    'wallets,', String(paid), 'base units');
}
