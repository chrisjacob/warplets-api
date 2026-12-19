// Synthetic operator only. No HTTP, on-chain authority or live signatures.
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { transaction } from '../../storage/database.mjs';
import { auditWhitelist } from '../access/audit.mjs';
import { digest, fields, id, integer, requireInput as check } from '../access/validation.mjs';
import { admissionState, applyWhitelist, initWhitelist } from '../access/whitelist.mjs';
import { DAY, requireTime } from '../economics.mjs';
import { Sale } from '../sale.mjs';
import { privateHistory } from './history.mjs';

const controls = new Set(['import','review','screen']);
const versioned = ['saleId', 'eventId', 'kind', 'at', 'expectedVersion'];

export class FoundingRehearsal {
  #sale;
  #db;
  #terms;
  #head;
  #at;
  #slot = 0;
  #slotAt;
  #closed = false;
  #notices = new Set();
  #seen = new Map();

  constructor({ saleId, opensAt, publishedAt, noticeAt, noticeEvidence,
    usdMicrosPerSol, observedAt, mantissa, exponent, rounded }) {
    // The target is the only manual close instant. No simulated notice confers
    // authority to publish or to close without the minimum viable funding.
    check(requireTime(publishedAt) <= requireTime(opensAt) && requireTime(noticeAt) >= opensAt+3*DAY,
      'Require prior notice and a future close window.');
    this.#sale = new Sale({ saleId: id(saleId), founding: true, opensAt, noticeAt,
      usdMicrosPerSol, observedAt, mantissa, exponent, rounded });
    const policy = { saleId, opensAt, deadline: this.#sale.terms.deadline,
      publishedAt, noticeAt, noticeEvidence: id(noticeEvidence) };
    this.#terms = Object.freeze({ ...this.#sale.terms, ...policy,
      noticeDigest: digest(['10x.founding.notice.v1', policy]) });
    this.#notices.add(noticeEvidence);
    this.#at = publishedAt;
    this.#db = new DatabaseSync(':memory:');
    initWhitelist(this.#db);
  }

  dispose() { if (this.#db.isOpen) this.#db.close(); }
  get terms() { return this.#terms; }
  get version() { return this.#head?.version ?? 0; }
  audit() { return auditWhitelist(this.#db, this.terms.saleId); }
  admission(wallet) { return admissionState(this.#db, this.terms.saleId, wallet); }
  balance(wallet, at) { this.#live(); return this.#sale.balance(wallet, at); }
  privateSettlement() { this.#live(); return this.#sale.privateSettlement(); }
  privateRefundCut() { this.#live(); return this.#sale.privateRefundCut(); }
  privateLaunchedCut() { this.#live(); return this.#sale.privateLaunchedCut(); }
  privateHistory() {
    this.#live();
    if (!this.#closed) throw Error('Require a closed sale.');
    return privateHistory(this.#seen);
  }

  #live() { check(this.#db.isOpen, 'Rehearsal closed.'); }

  demand() {
    this.#live();
    return { ...this.#sale.demand(wallet => this.admission(wallet).eligible), version: this.version, cardCut: null };
  }

  #write(event, action, data) {
    return applyWhitelist(this.#db, { launchId: event.saleId, kind: 'founding', operator: 'rehearsal',
      requestId: event.eventId, expectedVersion: event.expectedVersion, action, ...data });
  }

  #deposit(event) {
    const { wallet, slot } = event;
    const { eligible, funded } = this.admission(wallet);
    check(eligible === true, 'Require curated admission.');
    if (funded) return this.#sale.observe(event, () => eligible);
    // A rejected commitment must not leave a protected first-funding record.
    let head, sale;
    try {
      transaction(this.#db, () => {
        head = this.#write(event, 'fund', { wallet, slot, evidence: event.eventId });
        sale = this.#sale.observe(event, () => eligible);
      });
    } catch (error) {
      if (sale) this.dispose(); // Commit failed after Sale advanced. Discard this run.
      throw error;
    }
    this.#head = head;
    return sale;
  }

  observe(input) {
    this.#live();
    const event = structuredClone(input);
    const { saleId, eventId, kind, at, slot, expectedVersion } = event;
    check(saleId === this.terms.saleId, 'Wrong sale.');
    const prior = this.#seen.get(id(eventId));
    if (prior) {
      if(['close','activate','recover'].includes(kind)&&prior.event.kind===kind&&
          !isDeepStrictEqual(event,prior.event))this.#sale.observe(event);
      check(isDeepStrictEqual(event, prior.event), 'Conflicting replay.');
      return prior.receipt;
    }
    check(requireTime(at) >= this.#at, 'Out-of-order event.');
    if (controls.has(kind) || kind === 'deposit' || kind === 'close' || kind==='postpone') {
      check(!this.#closed, 'Admission window closed.');
      check(expectedVersion === this.version, 'Admission version changed.');
    }
    const positioned=kind==='deposit' || kind==='close' || (kind==='withdraw' && slot!==undefined);
    if (positioned) {
      integer(slot, Math.max(1, this.#slot));
      check(slot!==this.#slot || at===this.#slotAt, 'Inconsistent observation time.');
    }
    let sale;
    if(kind==='postpone') {
      fields(event,[...versioned,'noticeAt','noticeEvidence','priorDigest']);
      const {noticeAt,noticeEvidence,priorDigest}=event;
      check(at>=this.terms.opensAt&&at>this.terms.publishedAt&&priorDigest===this.terms.noticeDigest&&
        requireTime(noticeAt)>this.terms.noticeAt&&noticeAt>=at+DAY&&noticeAt<this.terms.deadline&&
        !this.#notices.has(id(noticeEvidence)),'Require fresh notice at least 24 hours before a later target.');
      const policy={saleId,opensAt:this.terms.opensAt,deadline:this.terms.deadline,
        publishedAt:at,noticeAt,noticeEvidence,priorDigest};
      this.#sale.postpone(at,noticeAt);
      this.#terms=Object.freeze({...this.#terms,...policy,
        noticeDigest:digest(['10x.founding.postpone.v1',policy])});
      this.#notices.add(noticeEvidence);
    }else if (controls.has(kind)) {
      check(at < this.terms.deadline, 'Admission window closed.');
      if (kind === 'import') {
        fields(event, [...versioned, 'entries']);
        this.#head = this.#write(event, kind, { entries: event.entries });
      } else if (kind === 'review') {
        fields(event, [...versioned, 'wallet', 'decision', 'evidence']);
        const { wallet, decision, evidence } = event;
        this.#head = this.#write(event, kind, { wallet, decision, evidence });
      } else {
        fields(event, [...versioned, 'wallets', 'flags', 'evidence'], ['hold']);
        const { wallets, flags, evidence } = event;
        this.#head = this.#write(event, kind, { wallets, flags, evidence,
          ...(Object.hasOwn(event, 'hold') ? { hold: event.hold } : {}) });
      }
    } else if (kind === 'deposit' || kind === 'close') {
      fields(event, [...versioned, 'slot', ...(kind === 'deposit' ? ['wallet', 'amount'] : [])]);
      if (kind === 'deposit') sale = this.#deposit(event);
      else {
        check(at===this.terms.noticeAt||at>=this.terms.deadline,'Outside published close policy');
        sale = this.#sale.observe(event, wallet => this.admission(wallet).eligible);
        this.#closed = true;
      }
    } else {
      // Sale enforces timing, recovery evidence, withdrawal and entitlement limits.
      if(kind==='activate'&&this.#closed)check(at<Math.min(this.#sale.demand().closedAt,this.terms.deadline)+3600,
        'Opening recovery window elapsed.');
      sale = this.#sale.observe(event);
    }
    if (positioned) {
      this.#slot = slot;
      this.#slotAt = at;
    }
    this.#at = at;
    const receipt = Object.freeze({ eventId, kind, at, version: this.version,
      accessDigest: this.#head?.digest ?? null, noticeDigest: this.terms.noticeDigest,
      sale: sale ?? null, executable: false });
    this.#seen.set(eventId, { event, receipt });
    return receipt;
  }
}
