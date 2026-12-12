// Local, forward-only replay of trusted events. No RPC, signing or claim authority.
import { LEVEL_QUOTAS, drawLevel, checkId, checkLevel } from '../../domain/collections/policy.mjs';
import { canonicalJson } from '../../security/canonical.mjs';

export { LEVEL_QUOTAS };
export const SUPPLY = LEVEL_QUOTAS.reduce((sum, n) => sum + n, 0);
export const MINT_LIMIT = 10;
export const DEFAULT_MINT_DELAY = 12 * 60 * 60;

function requireCard(condition, message) {
  if (!condition) throw new Error(message);
}

function natural(n) {
  requireCard(Number.isSafeInteger(n) && n >= 0, 'Expected a nonnegative safe integer');
  return n;
}

function ageAt(card, latestIndex, at) {
  const { mintedAt, launchIndex, launchedAt } = card;
  natural(latestIndex);
  natural(at);
  if (mintedAt === null || launchIndex === null) return null;
  requireCard(natural(launchIndex) > 0, 'Invalid launch index');
  if (natural(mintedAt) > at || (launchedAt !== undefined && natural(launchedAt) > at)
    || latestIndex < launchIndex) return null;
  return latestIndex - launchIndex;
}

// Use card, ownership and launch snapshots observed at the same cut.
export function cardWeight(card, latestIndex, at) {
  const age = ageAt(card, latestIndex, at);
  return age !== null && age < checkLevel(card.level) ? card.level : 0;
}

export function cardStatus(card, latestIndex, at) {
  if (card.mintedAt === null || natural(card.mintedAt) > natural(at)) return 'Unminted';
  if (ageAt(card, latestIndex, at) === null) return 'Awaiting launch';
  return cardWeight(card, latestIndex, at) ? 'Active' : 'Reward Period Complete';
}

export function upgradeFeeUsd(level, rerollArtwork = false) {
  requireCard(checkLevel(level) < 10 && typeof rerollArtwork === 'boolean', 'Invalid upgrade');
  return BigInt(level) * (rerollArtwork ? 2n : 1n);
}

function traits(value) {
  return Object.freeze({
    model: checkId(value?.model), backdrop: checkId(value?.backdrop), symbol: checkId(value?.symbol),
  });
}

/**
 * Synthetic ledger for testing the lifecycle against an ordered feed. A trusted
 * adapter must verify finalized ownership/payment, draw bindings and ordering.
 * Never mount these methods as user commands. Read the old weights before each
 * mutation, checkpoint at its timestamp and use the new weights prospectively.
 */
export class CardLedger {
  #collections = new Map();
  #cards = new Map();
  #owners = new Map();
  #events = new Map();
  #proofs = new Set();
  #latestIndex = 0;
  #at = 0;

  get latestIndex() { return this.#latestIndex; }

  #apply(kind, event, apply) {
    const { eventId, at } = event;
    checkId(eventId);
    // The two amount fields are the only non-JSON values on a valid event.
    const body = { ...event };
    for (const key of ['paidLamports', 'paidUsd']) {
      if (key in body) {
        requireCard(typeof body[key] === 'bigint', 'Expected a BigInt payment');
        body[key] = String(body[key]);
      }
    }
    const request = canonicalJson([kind, body]);
    const previous = this.#events.get(eventId);
    if (previous) {
      requireCard(previous.request === request, 'Conflicting replay');
      return previous.receipt;
    }
    requireCard(natural(at) >= this.#at, 'Out-of-order event');
    const receipt = Object.freeze(apply());
    this.#at = at;
    this.#events.set(eventId, { request, receipt });
    return receipt;
  }

  #find(id) {
    const data = this.#collections.get(checkId(id));
    requireCard(data, 'Unknown collection');
    return data;
  }

  collection(id) {
    const { counts, remaining, ...config } = this.#find(id);
    return Object.freeze({ ...config, remaining: Object.freeze([...remaining]) });
  }

  mintCount(id, minter) {
    return this.#find(id).counts.get(checkId(minter)) ?? 0;
  }

  getCard(assetId) {
    const card = this.#cards.get(checkId(assetId));
    requireCard(card, 'Unknown Card');
    const { launchIndex, launchedAt } = this.#find(card.collectionId);
    return Object.freeze({ ...card, launchIndex, launchedAt });
  }

  ownedCards(owner) {
    return Array.from(this.#owners.get(checkId(owner)) ?? [], key => this.getCard(key));
  }

  #assign(assetId, owner) {
    if (!this.#owners.has(owner)) this.#owners.set(owner, new Set());
    this.#owners.get(owner).add(assetId);
  }

  activeCards(at) {
    requireCard(natural(at) >= this.#at, 'Replay from the beginning for a historical snapshot');
    const cards = [];
    for (const id of this.#cards.keys()) {
      const card = this.getCard(id);
      if (cardWeight(card, this.#latestIndex, at)) cards.push(card);
    }
    return Object.freeze(cards);
  }

  // Configuration is frozen at registration. Only the founding mint may be scheduled before launch.
  open({ id, priceLamports, founding = false, opensAt = null, delaySeconds = DEFAULT_MINT_DELAY }) {
    checkId(id);
    requireCard(!this.#collections.has(id), 'Collection already registered');
    requireCard(typeof founding === 'boolean' && (!founding || !this.#collections.size), 'Invalid founding collection');
    requireCard(typeof priceLamports === 'bigint' && priceLamports > 0n && priceLamports < 2n ** 64n, 'Invalid mint price');
    requireCard(founding ? natural(opensAt) >= this.#at : opensAt === null, 'Invalid opening time');
    this.#collections.set(id, {
      id, founding, priceLamports, opensAt, delaySeconds: natural(delaySeconds),
      cancelled: false, launchIndex: null, launchedAt: null, minted: 0,
      counts: new Map(), remaining: [...LEVEL_QUOTAS],
    });
    return this.collection(id);
  }

  launch(event) {
    return this.#apply('launch', event, () => {
      const { id, at, successful } = event;
      const c = this.#find(id);
      requireCard(typeof successful === 'boolean' && !c.cancelled && c.launchIndex === null, 'Invalid launch result');
      if (!successful) {
        // A failed founding attempt leaves pre-minted Cards pending for a new independent sale.
        c.cancelled = !c.founding;
      } else {
        const first = this.#collections.values().next().value;
        requireCard(!first.founding || first.launchIndex !== null || c === first, 'Founding launch pending');
        if (!c.founding) c.opensAt = natural(at + c.delaySeconds);
        c.launchedAt = at;
        c.launchIndex = ++this.#latestIndex;
      }
      return this.collection(id);
    });
  }

  #draw(draw, inventory) {
    requireCard(typeof draw?.proofId === 'string' && /^[0-9a-f]{64}$/.test(draw.proofId), 'Missing draw digest');
    requireCard(!this.#proofs.has(draw.proofId), 'Reused draw');
    return drawLevel(inventory, draw.ticket);
  }

  checkMint({ eventId, id, assetId, owner, minter = owner, at, paidLamports }) {
    requireCard(!this.#events.has(eventId), 'Event already recorded');
    const c = this.#find(id);
    const count = this.mintCount(id, minter);
    checkId(owner);
    requireCard(natural(at) >= this.#at, 'Out-of-order mint');
    requireCard(!c.cancelled && c.opensAt !== null && at >= c.opensAt, 'Mint unavailable');
    requireCard(!this.#cards.has(checkId(assetId)) && c.minted < SUPPLY, 'Duplicate Card or sold out');
    requireCard(count < MINT_LIMIT, 'Primary mint limit reached');
    requireCard(c.priceLamports === paidLamports, 'Wrong mint price');
    return count;
  }

  mint(event) {
    return this.#apply('mint', event, () => {
      const { id, assetId, owner, minter = owner, at, draw } = event;
      const count = this.checkMint(event);
      const c = this.#find(id);
      const level = this.#draw(draw, c.remaining);
      const card = {
        collectionId: id, assetId, owner, minter, mintedAt: at,
        level, attributes: traits(draw.attributes), version: 1,
      };
      c.remaining[level - 1]--;
      c.minted++;
      c.counts.set(minter, count + 1);
      this.#proofs.add(draw.proofId);
      this.#cards.set(assetId, card);
      this.#assign(assetId, owner);
      return this.getCard(assetId);
    });
  }

  #owned(assetId, owner, version) {
    const card = this.getCard(assetId);
    requireCard(card.owner === owner && card.version === version, 'Owner or version mismatch');
    return card;
  }

  transfer(event) {
    return this.#apply('transfer', event, () => {
      const { assetId, from, to, version } = event;
      const card = this.#owned(assetId, from, version);
      requireCard(checkId(to) !== from, 'Same owner');
      this.#cards.set(assetId, { ...card, owner: to, version: natural(version + 1) });
      this.#owners.get(from).delete(assetId);
      if (!this.#owners.get(from).size) this.#owners.delete(from);
      this.#assign(assetId, to);
      return this.getCard(assetId);
    });
  }

  checkUpgrade({ eventId, primary, secondary, primaryVersion, secondaryVersion, owner, at,
    rerollArtwork = false, paidUsd }) {
    requireCard(!this.#events.has(eventId), 'Event already recorded');
    const a = this.#owned(primary, owner, primaryVersion);
    const b = this.#owned(secondary, owner, secondaryVersion);
    const age = ageAt(a, this.#latestIndex, at);
    requireCard(at >= this.#at, 'Out-of-order upgrade');
    requireCard(primary !== secondary && a.collectionId === b.collectionId && a.level === b.level, 'Invalid pair');
    requireCard(age !== null && age < 10, 'Collection outside upgrade window');
    requireCard(upgradeFeeUsd(a.level, rerollArtwork) === paidUsd, 'Wrong upgrade fee');
    return [a, b];
  }

  upgrade(event) {
    return this.#apply('upgrade', event, () => {
      const { primary, secondary, rerollArtwork = false, paidUsd, draw } = event;
      const [a, b] = this.checkUpgrade(event);
      const level = this.#draw(draw, LEVEL_QUOTAS);
      requireCard(rerollArtwork || !Object.hasOwn(draw, 'attributes'), 'Unexpected artwork');
      const attributes = rerollArtwork ? traits(draw.attributes) : b.attributes;
      const nextA = { ...a, version: natural(a.version + 1), level: a.level + 1 };
      const nextB = { ...b, version: natural(b.version + 1), level, attributes };

      // Both results were validated against the same snapshot before either mutation.
      this.#proofs.add(draw.proofId);
      this.#cards.set(primary, nextA);
      this.#cards.set(secondary, nextB);
      return { primary: this.getCard(primary), secondary: this.getCard(secondary), paidUsd };
    });
  }
}
