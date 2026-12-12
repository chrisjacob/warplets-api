// Fixed-roster fixture only. Replacing it after a mint discards prior funding.
// Use roster/ for changing membership or multiple distributions in a cut.
import { fields, id, integer, list, requireInput as check } from '../../access/validation.mjs';
import { requireAmount, requireTime } from '../../economics.mjs';
import { follows } from '../../rewards/book.mjs';
import { accountsFor, buildTree, claimFor, verifyProof } from './tree.mjs';

export class BatchLedger {
  #history;
  constructor(book, config) {
    this.#history = new FundingHistory(book, config, ({ at }) => this.preview(at));
    for (const asset of list(config.assets, 1000)) this.#history.include(asset);
  }
  preview(at) { return buildTree(this.#history.increments(at)); }
  register(r) { return this.#history.register(r); }
  counters(...args) { return this.#history.counters(...args); }
  accept(r) { return this.#history.accept(r); }
}

// Shared internal accounting. The enclosing projection selects a trusted
// local tree. Observers supply evidence only. Neither path signs or sends.
export class FundingHistory {
  #select;
  #book;
  #meme;
  #mint;
  #authority;
  #cards = new Map();
  #distributions = new Map();
  #seen = new Set();
  #cursor = { at: 0, slot: 0, order: 0 };

  constructor(book, { meme, mint, authority }, select) {
    this.#book = book;
    this.#select = select;
    this.#meme = id(meme);
    this.#mint = id(mint);
    this.#authority = id(authority);
  }

  include(asset) {
    check(!this.#cards.has(id(asset)), 'Duplicate Card');
    this.#cards.set(asset, { funded: 0n, paid: 0n });
  }

  #sequence({ at, slot, order }) {
    const next = { at: requireTime(at), slot: integer(slot, 1), order: integer(order) };
    check(follows(next, this.#cursor) && follows(next, this.#book.cursor), 'Stale observation');
    return next;
  }

  // Rebuild only during explicit local registration or inspection. Outstanding
  // balances stay with their original distribution, including after transfer.
  increments(at) {
    check(requireTime(at) >= this.#cursor.at, 'Stale cut');
    const increments = [];
    let earned = 0n;
    for (const [assetId, card] of this.#cards) {
      const state = this.#book.cardBalance(this.#meme, assetId, at);
      check(state.paid === card.paid && state.earned >= card.funded, 'Reconcile Card history');
      earned += state.earned;
      const amount = state.earned - card.funded;
      if (amount) increments.push({ assetId, amount });
    }
    check(earned === this.#book.audit(this.#meme, at).cards.earned, 'Incomplete funded roster');
    check(increments.length > 0, 'No new allocation');
    return increments;
  }

  register(observation) {
    const r = structuredClone(observation);
    fields(r, ['at', 'slot', 'order', 'seed', 'mint', 'authority', 'distribution', 'vault', 'root', 'total', 'balance', 'claimed']);
    check(!this.#distributions.has(id(r.distribution)), 'Duplicate distribution');
    const next = this.#sequence(r);
    const { distribution, vault } = accountsFor(this.#mint, this.#authority, r.seed);
    check(r.mint === this.#mint && r.authority === this.#authority && r.distribution === distribution &&
      r.vault === vault, 'Unexpected funding accounts');
    const { root, total, leaves } = this.#select(r);
    check(r.root === root && r.total === total && r.balance === total && r.claimed === 0n,
      'Wrong root or incremental funding');
    const allocations = new Map();
    let allocated = 0n;
    for (const { assetId, amount } of leaves) {
      const card = this.#cards.get(assetId);
      const state = this.#book.cardBalance(this.#meme, assetId, r.at);
      check(card && !allocations.has(assetId) && state.paid === card.paid && state.earned >= card.funded + amount,
        'Reconcile Card history');
      allocations.set(assetId, { amount, paid: 0n });
      allocated += requireAmount(amount, true);
    }
    check(allocated === requireAmount(total, true), 'Invalid distribution total');
    for (const [assetId, { amount }] of allocations) this.#cards.get(assetId).funded += amount;
    this.#distributions.set(distribution, { root, vault, total, paid: 0n, allocations });
    this.#cursor = next;
  }

  totals() {
    let funded = 0n, paid = 0n;
    for (const dist of this.#distributions.values()) {
      funded += dist.total;
      paid += dist.paid;
    }
    return { funded, paid };
  }

  counters(distribution, assetId) {
    const dist = this.#distributions.get(distribution);
    const allocation = dist?.allocations.get(assetId);
    check(allocation, 'Unknown allocation');
    return { total: dist.total, distributionPaid: dist.paid, allocated: allocation.amount, claim: allocation.paid };
  }

  accept(receipt) {
    const r = structuredClone(receipt);
    fields(r, ['at', 'slot', 'order', 'signature', 'mint', 'distribution', 'vault', 'claimAccount', 'proof',
      'owner', 'version', 'signer', 'recipient', 'amount', 'before', 'after']);
    check(!this.#seen.has(id(r.signature)), 'Duplicate claim signature');
    const next = this.#sequence(r);
    const dist = this.#distributions.get(r.distribution);
    check(dist && r.mint === this.#mint && r.vault === dist.vault, 'Unexpected distribution or vault');
    verifyProof(dist.root, r.proof);
    const { assetId, claimant } = r.proof;
    const allocation = dist.allocations.get(assetId);
    check(allocation?.amount === r.proof.amount && r.claimAccount === claimFor(r.distribution, claimant),
      'Unexpected claim account or allocation');

    const { owner, version, paid, claimable } = this.#book.cardBalance(this.#meme, assetId, r.at);
    const card = this.#cards.get(assetId);
    check(owner === r.owner && owner === r.signer && owner === r.recipient && version === r.version,
      'Current owner or version mismatch');
    const amount = requireAmount(r.amount, true);
    check(paid === card.paid && amount <= claimable && amount <= allocation.amount - allocation.paid,
      'Overclaim or missing payment history');
    const { liquid } = this.#book.stakeBalance(this.#meme, owner, r.at);
    for (const [snapshot, delta] of [[r.before, 0n], [r.after, amount]]) {
      fields(snapshot, ['claim', 'distributionPaid', 'vault', 'wallet']);
      check(snapshot.claim === allocation.paid + delta && snapshot.distributionPaid === dist.paid + delta &&
        snapshot.vault === dist.total - dist.paid - delta && snapshot.wallet === liquid + delta,
      'Inconsistent claim, distribution, vault or wallet observation');
    }

    // No local counter moves if the common book rejects the ordered observation.
    const applied = this.#book.apply({ kind: 'claimCard', eventId: r.signature, slot: r.slot, order: r.order,
      at: r.at, meme: this.#meme, wallet: owner, assetId, version, amount });
    dist.paid += amount;
    allocation.paid += amount;
    card.paid += amount;
    this.#seen.add(r.signature);
    this.#cursor = next;
    return applied;
  }
}
