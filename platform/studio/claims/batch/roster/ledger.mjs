// A single token's in-memory reference replay. No discovery, keys or payment
// authority. Input starts before the first launch and includes every mint.
import { digest, fields, id, integer, list, requireInput as check } from '../../../access/validation.mjs';
import { compare, requireTime } from '../../../economics.mjs';
import { follows, RewardBook } from '../../../rewards/book.mjs';
import { FundingHistory } from '../ledger.mjs';
import { accountsFor, buildTree, claimantFor } from '../tree.mjs';

const scope = '10x.studio.card-roster.v1';
const portable = record => JSON.parse(JSON.stringify(record, (_, v) => typeof v === 'bigint' ? String(v) : v));

export class RosterLedger {
  #config;
  #book = new RewardBook();
  #history;
  #head;
  #events = [];
  #cursor = { at: 0, slot: 0, order: 0 };
  #roots = new Map();
  #pending = new Set();

  constructor(config) {
    fields(config, ['meme', 'mint', 'authority']);
    this.#config = structuredClone(config);
    this.#head = digest([scope, this.#config]);
    this.#history = new FundingHistory(this.#book, this.#config, r => {
      check(this.#pending.has(r.distribution), 'Distribution not reserved in this cut');
      const { account, leaves } = this.#roots.get(r.distribution);
      check(r.seed === account.seed, 'Wrong reserved seed');
      return { ...account, leaves: leaves.values() };
    });
  }

  // Only this private ordered book can admit members. Inactivity removes
  // weight, never identity. A final increment may appear after retirement.
  #groups(at) {
    check(requireTime(at) >= this.#cursor.at, 'Stale cut');
    check(this.#pending.size === 0, 'Complete prior funding cut first');
    const groups = new Map();
    for (const row of this.#history.increments(at)) {
      const { collectionId } = this.#book.card(row.assetId);
      if (!groups.has(collectionId)) groups.set(collectionId, []);
      groups.get(collectionId).push(row);
    }
    return groups;
  }

  preview(at) {
    const groups = this.#groups(at);
    return [...groups.keys()].sort(compare).map(collectionId => ({
      collectionId, count: groups.get(collectionId).length,
      total: groups.get(collectionId).reduce((sum, row) => sum + row.amount, 0n),
    }));
  }

  #prepare({ at, seeds }) {
    const groups = this.#groups(at);
    check(Array.isArray(seeds) && seeds.length === groups.size, 'Missing or extra collection');
    const { mint, authority } = this.#config;
    const selected = new Map();
    const roots = new Map();
    for (const binding of list(seeds, groups.size)) {
      fields(binding, ['collectionId', 'seed']);
      const { collectionId, seed } = binding;
      check(groups.has(id(collectionId)) && !selected.has(collectionId), 'Unexpected or repeated collection');
      selected.set(collectionId, id(seed));
    }
    for (const collectionId of [...groups.keys()].sort(compare)) {
      const seed = selected.get(collectionId);
      const { distribution, vault } = accountsFor(mint, authority, seed);
      check(!this.#roots.has(distribution) && !roots.has(distribution), 'Reused distribution');
      const { root, total, leaves } = buildTree(groups.get(collectionId));
      const account = { seed, mint, authority, distribution, vault, root, total };
      roots.set(distribution, { collectionId, cutAt: at, account,
        leaves: new Map(leaves.map(leaf => [leaf.assetId, leaf])) });
    }
    return roots;
  }

  // A cut freezes all trees together. Funding observations can land at later
  // positions with new mints and valid claims between them. No replacement
  // cut is allowed while any reserved distribution remains unobserved.
  append(input) {
    const record = structuredClone(input);
    const { kind, ...body } = record;
    const next = { at: requireTime(record.at), slot: integer(record.slot, 1), order: integer(record.order) };
    check(follows(next, this.#cursor), 'Stale or ambiguous observation');
    let prepared;
    if (kind === 'cut') {
      fields(body, ['at', 'slot', 'order', 'seeds']);
      prepared = this.#prepare(body);
    }
    const commitments = prepared ? [...prepared.values()].map(({ collectionId, account }) =>
      [collectionId, account]) : [];
    const head = digest([scope, this.#head, portable(record), portable(commitments)]);
    if (prepared) {
      for (const [distribution, tree] of prepared) {
        this.#roots.set(distribution, tree);
        this.#pending.add(distribution);
      }
    } else if (kind === 'fund') {
      this.#history.register(body);
      this.#pending.delete(body.distribution);
    } else if (kind === 'claim') {
      this.#history.accept(body);
    } else {
      check(kind !== 'claimCard' || record.meme !== this.#config.meme, 'Require a verified Card receipt');
      if (kind === 'mint') claimantFor(record.assetId);
      this.#book.apply(record);
      if (kind === 'mint') this.#history.include(record.assetId);
    }
    this.#cursor = next;
    this.#events.push(record);
    this.#head = head;
    return this.checkpoint();
  }

  pending() {
    return [...this.#pending].map(distribution => {
      const { collectionId, cutAt, account } = this.#roots.get(distribution);
      return { collectionId, cutAt, account: { ...account } };
    });
  }

  proof(distribution, assetId) {
    const proof = this.#roots.get(distribution)?.leaves.get(assetId);
    check(proof && !this.#pending.has(distribution), 'Unknown or unfunded allocation');
    return structuredClone(proof);
  }

  counters(...args) { return this.#history.counters(...args); }
  cardBalance(assetId, at) {
    check(requireTime(at) >= this.#cursor.at, 'Stale query');
    return this.#book.cardBalance(this.#config.meme, assetId, at);
  }
  liquid(wallet, at) {
    check(requireTime(at) >= this.#cursor.at, 'Stale query');
    return this.#book.stakeBalance(this.#config.meme, wallet, at).liquid;
  }

  audit(at) {
    check(requireTime(at) >= this.#cursor.at, 'Stale audit');
    const { cards } = this.#book.audit(this.#config.meme, at);
    let funded = 0n, reserved = 0n;
    for (const [distribution, { account }] of this.#roots) {
      if (this.#pending.has(distribution)) reserved += account.total;
      else funded += account.total;
    }
    const outstanding = funded - cards.paid;
    const unassigned = cards.earned - funded - reserved;
    const totals = this.#history.totals();
    check(totals.funded === funded && totals.paid === cards.paid &&
      outstanding >= 0n && unassigned >= 0n && cards.claimable === outstanding + reserved + unassigned,
      'Funding conservation failed');
    return { ...cards, funded, outstanding, reserved, unassigned };
  }

  checkpoint() { return { head: this.#head, count: this.#events.length }; }
  events() { return structuredClone(this.#events); }

  // Local transcript only. An independently retained head is necessary to
  // distinguish an interrupted or altered prefix from a complete history.
  static restore(config, events, expected) {
    fields(expected, ['head', 'count']);
    check(Array.isArray(events) && events.length === expected.count, 'Incomplete transcript');
    const restored = new RosterLedger(config);
    for (const event of events) restored.append(event);
    check(restored.#head === expected.head, 'Independent checkpoint mismatch');
    return restored;
  }
}
