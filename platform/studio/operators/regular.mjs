// Private, in-memory operator rehearsal. Never accept public observations here.
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { transaction } from '../../storage/database.mjs';
import { auditWhitelist } from '../access/audit.mjs';
import { fields, id, integer, requireInput } from '../access/validation.mjs';
import { applyWhitelist, initWhitelist, admissionState, ownHolderRank } from '../access/whitelist.mjs';
import { requireTime } from '../economics.mjs';
import { Sale } from '../sale.mjs';
import { privateHistory } from './history.mjs';

const base = ['saleId', 'eventId', 'kind', 'at'];
const versioned = [...base, 'expectedVersion'];
const controls = new Set(['observe', 'snapshot', 'import', 'review']);

export class RegularRehearsal {
  #sale;
  #latestIndex;
  #db;
  #head;
  #cut;
  #position;
  #at;
  #closed = false;
  #seen = new Map();

  constructor({ saleId, opensAt, usdMicrosPerSol, observedAt, latestIndex, mantissa, exponent, rounded }) {
    this.#sale = new Sale({ saleId: id(saleId), opensAt, usdMicrosPerSol, observedAt, mantissa, exponent, rounded });
    this.#latestIndex = integer(latestIndex, 1);
    this.#at = opensAt;
    this.#db = new DatabaseSync(':memory:');
    initWhitelist(this.#db);
  }

  dispose() { if (this.#db.isOpen) this.#db.close(); }
  #live() { requireInput(this.#db.isOpen, 'Rehearsal closed.'); }
  get terms() { return this.#sale.terms; }
  get version() { return this.#head?.version ?? 0; }
  audit() { return auditWhitelist(this.#db, this.terms.saleId); }
  rank(wallet) { return ownHolderRank(this.#db, this.terms.saleId, wallet); }
  balance(wallet, at) { return this.#sale.balance(wallet, at); }
  privateSettlement() { this.#live(); return this.#sale.privateSettlement(); }
  privateRefundCut() { this.#live(); return this.#sale.privateRefundCut(); }
  privateLaunchedCut() { this.#live(); return this.#sale.privateLaunchedCut(); }
  privateHistory() {
    this.#live();
    if (!this.#closed) throw Error('Require a closed sale.');
    return privateHistory(this.#seen);
  }

  admission(wallet) {
    return admissionState(this.#db, this.terms.saleId, wallet);
  }

  demand() {
    this.#live();
    return { ...this.#sale.demand(wallet => this.admission(wallet).eligible),
      version: this.version, cardCut: this.#cut ?? null };
  }

  #requireCut(slot, at) {
    requireInput(this.#cut && this.#cut.slot === slot && this.#cut.at === at,
      'Require a complete Card observation at this slot and time.');
  }

  #write(event, action, data) {
    return applyWhitelist(this.#db, { launchId: event.saleId, kind: 'regular', operator: 'rehearsal',
      requestId: event.eventId, expectedVersion: event.expectedVersion, action, ...data });
  }

  #access(event) {
    const { at, kind, slot, evidence, cards, histories } = event;
    const { opensAt, deadline } = this.terms;
    requireInput(at < deadline || (kind === 'observe' && at === deadline), 'Admission window closed.');
    const overflow = Object.hasOwn(event, 'overflowEvidence') ? { overflowEvidence: event.overflowEvidence } : {};
    const empty = Object.hasOwn(event, 'emptyAttested')
      ? { emptyAttested: event.emptyAttested, complete: event.complete === true } : {};
    if (kind === 'observe') {
      fields(event, [...versioned, 'slot', 'cards', 'complete', 'evidence'], ['overflowEvidence', 'emptyAttested']);
      requireInput(event.complete === true && slot > (this.#cut?.slot ?? 0), 'Incomplete or stale Card cut.');
      // A trusted full fixture must account for every previously observed NFT.
      // Omission is unknown, never implicit transfer, expiry or abandonment.
      if (!this.#head?.snapshotMs) requireInput(at === opensAt, 'Freeze the opening snapshot first.');
      const assets = new Set(cards.map(card => card.asset));
      for (const row of this.#db.prepare('SELECT asset FROM studio_access_cards WHERE launch_id=?')
        .iterate(event.saleId)) requireInput(assets.delete(row.asset), 'Missing Card evidence.');
      if (this.#cut) {
        for (const item of cards) {
          requireInput(!assets.has(item.asset) || item.mintedAt >= this.#cut.at, 'Unreported historical Card.');
        }
      }
      const receipt = this.#write(event, kind, { slot, cards, at, evidence, latestIndex: this.#latestIndex,
        ...overflow, ...empty });
      this.#cut = Object.freeze({ slot, at });
      return receipt;
    }
    if (kind === 'snapshot') {
      fields(event, [...versioned, 'slot', 'histories', 'evidence'], ['complete', 'emptyAttested']);
      requireInput(!Object.hasOwn(event, 'complete') || event.complete === true, 'Incomplete holder registry.');
      this.#requireCut(slot, opensAt);
      requireInput(at === opensAt, 'Take the static holder snapshot at opening.');
      return this.#write(event, kind, { snapshotMs: at * 1000, histories, evidence, ...empty });
    }
    requireInput(this.#head?.snapshotMs, 'First freeze the regular holder snapshot.');
    if (kind === 'import') {
      fields(event, [...versioned, 'entries'], ['overflowEvidence']);
      return this.#write(event, kind, { entries: event.entries, ...overflow });
    }
    fields(event, [...versioned, 'wallet', 'decision', 'evidence'], ['overflowEvidence']);
    return this.#write(event, kind, { wallet: event.wallet, decision: event.decision, evidence, ...overflow });
  }

  #deposit(event) {
    fields(event, [...versioned, 'slot', 'wallet', 'amount'], ['asset']);
    const { wallet, slot, at } = event;
    requireInput(this.#head?.snapshotMs, 'First freeze the regular holder snapshot.');
    this.#requireCut(slot, at);
    const { eligible, funded } = this.admission(wallet);
    requireInput(eligible === true, 'No continuing eligibility.');
    const selection = Object.hasOwn(event, 'asset') ? { asset: event.asset } : {};
    requireInput(!funded || !Object.hasOwn(event, 'asset'), 'First funding already bound.');
    let head, sale;
    try {
      // applyWhitelist uses a nested SQLite savepoint. A rejected Sale amount
      // rolls back the first-funding receipt, including the Card spend.
      transaction(this.#db, () => {
        if (!funded) head = this.#write(event, 'fund', { slot, wallet, evidence: event.eventId, ...selection });
        sale = this.#sale.observe(event, () => eligible);
      });
    } catch (error) {
      // If SQLite itself fails to commit after Sale advanced, discard the run.
      if (sale) this.dispose();
      throw error;
    }
    if (head) this.#head = head;
    return sale;
  }

  observe(input) {
    this.#live();
    const event = structuredClone(input);
    const { saleId, eventId, kind, at, expectedVersion, slot } = event;
    requireInput(saleId === this.terms.saleId, 'Wrong sale.');
    const prior = this.#seen.get(id(eventId));
    if (prior) {
      requireInput(isDeepStrictEqual(prior.event, event), 'Conflicting replay.');
      return prior.receipt;
    }
    requireInput(requireTime(at) >= this.#at, 'Out-of-order event.');
    const control = controls.has(kind);
    if (control || kind === 'deposit' || kind === 'close') {
      requireInput(!this.#closed, 'Admission window closed.');
      requireInput(expectedVersion === this.version, 'Admission version changed.');
    }
    // A withdrawal needs no fresh Card cut, but an observed slot must still
    // follow the last cut or transfer. The close slot refers to the deadline
    // cut even when final processing happens later.
    const positioned=slot!==undefined && kind!=='close';
    if (positioned && this.#position) {
      requireInput(slot>this.#position.slot || (slot===this.#position.slot && at===this.#position.at),
        'Stale slot or inconsistent observation time.');
    }
    let sale;
    if (control) {
      this.#head = this.#access(event);
    } else if (kind === 'deposit') {
      sale = this.#deposit(event);
    } else if (kind === 'close') {
      fields(event, [...versioned, 'slot']);
      this.#requireCut(slot, this.terms.deadline);
      requireInput(this.#head?.snapshotMs, 'Missing holder snapshot.');
      sale = this.#sale.observe(event, wallet => this.admission(wallet).eligible);
      this.#closed = true;
    } else {
      // Withdrawals and settled claims need no present whitelist authorization.
      sale = this.#sale.observe(event);
    }
    if (positioned) this.#position={slot,at};
    this.#at = at;
    const receipt = Object.freeze({ eventId, kind, at, version: this.version,
      accessDigest: this.#head?.digest ?? null, sale: sale ?? null, executable: false });
    this.#seen.set(eventId, { event, receipt });
    return receipt;
  }
}
