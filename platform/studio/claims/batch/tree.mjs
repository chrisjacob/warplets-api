// Offline proof construction only. Uses the existing, locked probe dependencies.
import { createRequire } from 'node:module';
import { REWARDS_PROGRAM } from '../../../claims/recorded-codecs.mjs';
import { decode58 } from '../../../server/base58.mjs';
import { fields, id, list, requireInput as check } from '../../access/validation.mjs';
import { compare, requireAmount, RESERVES } from '../../economics.mjs';

const probe = createRequire(new URL('../../cards/probes/package.json', import.meta.url));
const { keccak_256 } = probe('@noble/hashes/sha3');
const { PublicKey } = probe('@solana/web3.js');
const core = new PublicKey('CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d');
const rewards = new PublicKey(REWARDS_PROGRAM);
const associated = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const token = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const bytes = address => decode58(id(address), 32);
const pda = (program, ...seeds) => PublicKey.findProgramAddressSync(seeds, program)[0].toBase58();
export const claimantFor = asset => pda(core, Buffer.from('mpl-core-execute'), bytes(asset));
export const claimFor = (distribution, claimant) =>
  pda(rewards, Buffer.from('merkle_claim'), bytes(distribution), bytes(claimant));
export function accountsFor(mint, authority, seed) {
  const distribution = pda(rewards, Buffer.from('merkle_distribution'), bytes(mint), bytes(authority), bytes(seed));
  const vault = pda(associated, bytes(distribution), bytes(token), bytes(mint));
  return { distribution, vault };
}

const hash = (...inputs) => Buffer.from(keccak_256(Buffer.concat(inputs)));
const pair = (left, right) => Buffer.compare(left, right) < 0 ? hash(left, right) : hash(right, left);
const zero = Buffer.of(0);
function leafHash(claimant, amount) {
  check(requireAmount(amount, true) <= RESERVES.cards, 'Invalid Card amount');
  const u64 = Buffer.alloc(8);
  u64.writeBigUInt64LE(amount);
  // Outer leaf prefix and inner immediate vesting tag are both one zero byte.
  return hash(zero, hash(bytes(claimant), u64, zero));
}

export function buildTree(rows) {
  const seen = new Set();
  let total = 0n;
  const leaves = list(rows, 1000).map(row => {
    fields(row, ['assetId', 'amount']);
    const { assetId, amount } = row;
    const claimant = claimantFor(assetId);
    check(!seen.has(claimant), 'Duplicate Card or claimant');
    seen.add(claimant);
    total += requireAmount(amount, true);
    return { assetId, claimant, amount, siblings: [] };
  }).sort((a, b) => compare(a.assetId, b.assetId));
  check(total <= RESERVES.cards, 'Card reserve exceeded');

  let layer = leaves.map(leaf => leafHash(leaf.claimant, leaf.amount));
  const padding = hash(Buffer.from('10x.claims.fixture.empty'));
  while (layer.length & (layer.length - 1)) layer.push(padding);
  for (let depth = 0; layer.length > 1; depth++) {
    for (const [i, leaf] of leaves.entries()) leaf.siblings.push(layer[(i >> depth) ^ 1].toString('hex'));
    const next = [];
    for (let i = 0; i < layer.length; i += 2) next.push(pair(layer[i], layer[i + 1]));
    layer = next;
  }
  return { root: layer[0].toString('hex'), total, leaves };
}

export function verifyProof(root, proof) {
  fields(proof, ['assetId', 'claimant', 'amount', 'siblings']);
  check(proof.claimant === claimantFor(proof.assetId), 'Card signer mismatch');
  let node = leafHash(proof.claimant, proof.amount);
  for (const s of list(proof.siblings, 10, 0)) {
    check(typeof s === 'string' && /^[0-9a-f]{64}$/.test(s), 'Invalid proof node');
    node = pair(node, Buffer.from(s, 'hex'));
  }
  check(node.toString('hex') === root, 'Invalid Merkle proof');
  return true;
}
