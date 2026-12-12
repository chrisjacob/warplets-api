// Local one-Card, one-meme projection for the independent LiteSVM fixture.
// Inputs are trusted observations after signature, CPI, PDA and account checks.
// This cannot authenticate an RPC response or authorize money movement.
import { fields, id, integer, requireInput as check } from '../access/validation.mjs';
import { requireAmount, requireTime } from '../economics.mjs';

export class FundedCard {
  #book;
  #meme;
  #asset;
  #mint;
  #issued = 0n;
  #paid = 0n;
  #roots = new Map();
  #signatures = new Set();
  #at = 0;

  constructor(book, { meme, assetId, mint }) {
    this.#book = book;
    this.#asset = id(assetId);
    this.#meme = id(meme);
    this.#mint = id(mint);
  }

  #balance(at) {
    check(requireTime(at) >= this.#at, 'Out-of-order observation');
    const state = this.#book.cardBalance(this.#meme, this.#asset, at);
    check(state.paid === this.#paid && this.#issued <= state.earned, 'Reconcile Card history first');
    return state;
  }

  fund(cut) {
    fields(cut, ['distribution', 'assetId', 'mint', 'at', 'amount']);
    check(cut.assetId === this.#asset && cut.mint === this.#mint, 'Wrong Card or mint');
    check(!this.#roots.has(id(cut.distribution)), 'Duplicate distribution');
    const { earned } = this.#balance(cut.at);
    // Outstanding balances stay in the prior fixed root. Reissuing them under
    // another distribution would create a second, independent claim PDA.
    check(requireAmount(cut.amount, true) === earned - this.#issued, 'Wrong incremental funding');
    this.#roots.set(cut.distribution, { amount: cut.amount, paid: 0n });
    this.#issued = earned;
    this.#at = cut.at;
  }

  accept(receipt) {
    const r = structuredClone(receipt);
    fields(r, ['signature', 'slot', 'order', 'at', 'distribution', 'assetId', 'mint', 'owner', 'signer',
      'recipient', 'version', 'amount', 'before', 'after']);
    check(!this.#signatures.has(id(r.signature)), 'Duplicate signature');
    const root = this.#roots.get(id(r.distribution));
    check(root && r.mint === this.#mint && r.assetId === this.#asset, 'Unknown distribution, mint or Card');
    const { owner, version, claimable } = this.#balance(r.at);
    check(r.signer === owner && r.owner === owner && r.recipient === owner && r.version === version,
      'Signer, recipient and current Card owner/version must agree');
    const amount = requireAmount(r.amount, true);
    check(amount <= root.amount - root.paid && amount <= claimable, 'Overclaim');
    for (const snapshot of [r.before, r.after]) {
      fields(snapshot, ['claim', 'vault', 'wallet']);
      for (const n of Object.values(snapshot)) requireAmount(n);
    }
    check(r.before.claim === root.paid && r.after.claim === root.paid + amount
      && r.before.vault === root.amount - r.before.claim && r.after.vault === root.amount - r.after.claim
      && r.before.wallet === this.#book.stakeBalance(this.#meme, owner, r.at).liquid
      && r.after.wallet - r.before.wallet === amount, 'Inconsistent claim, vault or recipient amounts');
    // Apply only after validation. RewardBook also enforces ordered observations
    // and deduplication by event ID across all positions.
    const applied = this.#book.apply({
      kind: 'claimCard', eventId: r.signature, at: r.at, slot: integer(r.slot, 1), order: integer(r.order),
      assetId: this.#asset, meme: this.#meme, wallet: owner, version, amount,
    });
    root.paid += amount;
    this.#paid += amount;
    this.#signatures.add(r.signature);
    this.#at = r.at;
    return applied;
  }
}
