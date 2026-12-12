// LiteSVM only. Adapt the retained lab's Rewards v0.1 instruction layout to
// current Core SDK calls and the monthly cumulative fixture. Public inputs only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { umi } from '../cards/probes/fixture.mjs';
import { REWARDS_PROGRAM } from '../../claims/recorded-codecs.mjs';
import { example, first, second } from './scenario.mjs';

const probe = createRequire(new URL('../cards/probes/package.json', import.meta.url));
const swap = createRequire(new URL('../meteora/package.json', import.meta.url));
const { createNoopSigner, publicKey, signerIdentity } = probe('@metaplex-foundation/umi');
const core = probe('@metaplex-foundation/mpl-core');
const { keccak_256 } = probe('@noble/hashes/sha3');
const { PublicKey, SystemProgram, TransactionInstruction } = swap('@solana/web3.js');
const spl = swap('@solana/spl-token');
const input = JSON.parse(readFileSync(0, 'utf8'));
const [admin, collectionKey, assetKey, mint, alice, bob, seedA, seedB, tmp1, tmp2, tmp3] =
  input.keys.map(address => new PublicKey(address));
const address = key => publicKey(key.toBase58());
const signer = key => createNoopSigner(address(key));
umi.use(signerIdentity(signer(admin)));

const asset = address(assetKey), collection = address(collectionKey);
const { book, balance, position, a, b, partial, attributes, meme } = example({
  assetId: asset, mint: address(mint), alice: address(alice),
});
const system = SystemProgram.programId, token = spl.TOKEN_PROGRAM_ID;
const rewards = new PublicKey(REWARDS_PROGRAM);
const pda = (prefix, ...keys) => PublicKey.findProgramAddressSync(
  [Buffer.from(prefix), ...keys.map(key => key.toBuffer())], rewards);
const [event] = pda('event_authority');
const claimant = new PublicKey(core.findAssetSignerPda(umi, { asset })[0]);
const ata = owner => spl.getAssociatedTokenAddressSync(mint, owner, true);
const read = pubkey => ({ pubkey, isSigner: false, isWritable: false });
const write = pubkey => ({ ...read(pubkey), isWritable: true });
const signed = (pubkey, writable = false) => ({ pubkey, isSigner: true, isWritable: writable });
const u64 = value => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(value);
  return buffer;
};
const hash = (...bytes) => Buffer.from(keccak_256(Buffer.concat(bytes)));
const immediate = Buffer.from([0]);
const ix = (keys, ...parts) => new TransactionInstruction({
  programId: rewards, keys, data: Buffer.concat(parts),
});
const pack = ({ programId, keys, data }) => ({
  program: String(programId), keys, data: Buffer.from(data).toString('base64'),
});
const coreIx = builder => {
  assert.equal(builder.items.length, 1);
  return pack(builder.items[0].instruction);
};
function execute(owner, inner) {
  const outer = coreIx(core.executeV1(umi, {
    asset, collection, payer: signer(owner), programId: address(inner.programId), instructionData: inner.data,
  }));
  outer.keys.push(...inner.keys.map(meta => meta.pubkey.equals(claimant) ? { ...meta, isSigner: false } : meta));
  return outer;
}

function distribution(seed, amount) {
  const [dist, bump] = pda('merkle_distribution', mint, admin, seed);
  const [claim, claimBump] = pda('merkle_claim', dist, claimant);
  const [marker] = pda('revocation', dist, claimant);
  const vault = ata(dist);
  // One real leaf and 1,023 identical padding hashes model the packet size
  // of a 1,000-Card collection. The padding has no claimant or entitlement.
  let root = hash(Buffer.from([0]), hash(claimant.toBuffer(), u64(amount), immediate));
  let filler = hash(Buffer.from('10x.claims.fixture.empty'));
  const proof = [];
  for (let depth = 0; depth < 10; depth++) {
    proof.push(filler);
    root = hash(...[root, filler].sort(Buffer.compare));
    filler = hash(filler, filler);
  }
  const length = Buffer.alloc(4);
  length.writeUInt32LE(proof.length);
  const create = pack(ix([
    signed(admin, true), signed(admin), signed(seed), write(dist), read(mint), write(vault), write(ata(admin)),
    read(system), read(token), read(spl.ASSOCIATED_TOKEN_PROGRAM_ID), read(event), read(rewards),
  ], Buffer.from([5, bump, 0]), u64(amount), root, u64(amount), u64((1n << 63n) - 1n)));

  function payout(owner, temp, requested, sweep = requested, leafAmount = amount) {
    const deposit = ix([
      signed(owner, true), signed(claimant), write(dist), write(claim), read(marker),
      read(mint), write(vault), write(temp), read(system), read(token), read(event), read(rewards),
    ], Buffer.from([6, claimBump]), u64(leafAmount), u64(requested), immediate, length, ...proof);
    return [
      pack(SystemProgram.createAccount({ fromPubkey: owner, newAccountPubkey: temp, space: spl.ACCOUNT_SIZE,
        lamports: input.accountRent, programId: token })),
      pack(spl.createInitializeAccount3Instruction(temp, mint, claimant)),
      execute(owner, deposit),
      execute(owner, spl.createTransferCheckedInstruction(temp, mint, ata(owner), claimant, sweep, 9)),
      execute(owner, spl.createCloseAccountInstruction(temp, owner, claimant)),
    ];
  }
  return { dist, amount: String(amount), root: root.toString('hex'), create, payout };
}
const one = distribution(seedA, a);
const two = distribution(seedB, b);

if (input.receipts) {
  // Receipts come from the local executor after verifying all packet effects.
  const accept = observation => {
    const snapshot = cut => Object.fromEntries(Object.entries(cut).map(([key, n]) => [key, BigInt(n)]));
    const r = { ...observation, amount: BigInt(observation.amount),
      before: snapshot(observation.before), after: snapshot(observation.after) };
    const result = position.accept(r);
    assert.equal(result.executable, false);
    assert.throws(() => position.accept(r), /Duplicate signature/);
  };
  const fund = (at, item) => position.fund({ at, distribution: address(item.dist),
    mint: address(mint), assetId: asset, amount: BigInt(item.amount) });
  const [part, transfer, later, remaining] = input.receipts;
  fund(first, one);
  accept(part);
  assert.equal(balance(first).paid, partial);
  book.apply(transfer);
  fund(second, two);
  accept(later);
  assert.equal(balance(second).claimable, a - partial);
  accept(remaining);
  assert.equal(balance(second).claimable, 0n);
  assert.equal(book.audit(meme, second).cards.paid, a + b);
  assert.equal(book.stakeBalance(meme, address(alice), second).liquid, partial);
  assert.equal(book.stakeBalance(meme, address(bob), second).liquid, a + b - partial);
  console.log('RewardBook reconciled', { first: a, incremental: b, alice: partial, bob: a + b - partial });
} else {
  const metadata = { name: 'Local claim fixture', uri: 'https://example.invalid/' };
  const build = {
    first, second, one, two, partial: String(partial),
    createCollection: coreIx(core.createCollection(umi, {
      ...metadata, collection: signer(collectionKey), updateAuthority: address(admin),
      plugins: [{ type: 'Royalties', basisPoints: 500,
        creators: [{ address: address(admin), percentage: 100 }],
        ruleSet: { type: 'ProgramAllowList', addresses: [address(system)] } }],
    })),
    createAsset: coreIx(core.createV1(umi, {
      ...metadata, asset: signer(assetKey), collection, authority: signer(admin), owner: address(alice),
    })),
    addAttributes: coreIx(core.addPlugin(umi, {
      asset, collection, authority: signer(admin), plugin: { type: 'Attributes', attributeList: [
        { key: 'Level', value: String(book.card(asset).level) }, { key: 'Model', value: attributes.model },
        { key: 'Backdrop', value: attributes.backdrop }, { key: 'Symbol', value: attributes.symbol },
      ] },
    })),
    transfer: coreIx(core.transferV1(umi, {
      asset, collection, payer: signer(alice), authority: signer(alice), newOwner: address(bob),
    })),
    mint: [
      SystemProgram.createAccount({ fromPubkey: admin, newAccountPubkey: mint,
        space: spl.MINT_SIZE, lamports: input.mintRent, programId: token }),
      spl.createInitializeMint2Instruction(mint, 9, admin, null),
      ...[admin, alice, bob].map(owner =>
        spl.createAssociatedTokenAccountIdempotentInstruction(admin, ata(owner), owner, mint)),
      spl.createMintToCheckedInstruction(mint, ata(admin), admin, a + b, 9),
      spl.createSetAuthorityInstruction(mint, admin, spl.AuthorityType.MintTokens, null),
    ].map(pack),
    badLeaf: one.payout(alice, tmp1, partial, partial, a + 1n),
    wrongSweep: one.payout(alice, tmp1, partial, partial + 1n),
    partialPayout: one.payout(alice, tmp1, partial),
    previousOwner: one.payout(alice, tmp2, a - partial),
    overClaim: one.payout(bob, tmp2, a - partial + 1n),
    secondPayout: two.payout(bob, tmp2, b),
    remainder: one.payout(bob, tmp3, a - partial),
    exhausted: one.payout(bob, tmp1, 1n),
  };
  process.stdout.write(JSON.stringify(build));
}
