import { freeze } from '../../ai-review/review-core.mjs';
import { DAY, SUPPLY, compare, emissionEnd, requireAmount, requireTime } from '../economics.mjs';
import { digest, fields, id, integer, list, requireInput as check, walletKey } from '../access/validation.mjs';
import { capturePost, highestLevel, stakeEligible } from './eligibility.mjs';
import { calculateAwards, position, schedule, WEEK } from './awards.mjs';
import { evaluateCohort, prepareReview, weeklyReportRequest } from './review.mjs';

export { mondayUtc, schedule, WEEK } from './awards.mjs';
export { stakeEligible } from './eligibility.mjs';
const simulation = { simulation: true, executable: false };
const evaluationFields = ['at', 'start', 'round', 'operator', 'reason', 'signals'];
const evaluationOptions = ['model', 'promptVersion'];
// v2 commits the full admission evidence and exact tiebreaker to QA. Keep the
// format explicit so a v1 checkpoint never appears to authorize a v2 review.
const journalFormat = 'studio.earn.v2';

// Distinguish decimal strings and BigInts before canonical hashing.
export function encodePrivate(value) {
  return JSON.parse(JSON.stringify(value, (_, v) => {
    if (typeof v === 'bigint') return 'n:' + v;
    if (typeof v === 'string') return 's:' + v;
    if (typeof v === 'number') integer(v);
    check(v !== undefined, 'Undefined event field.');
    return v;
  }));
}

function fingerprint(value) {
  return digest([journalFormat, encodePrivate(value)]);
}

// Local synchronous simulation of trusted evidence. Never mount as a raw
// user command handler. Keep operator, wallet, evaluator and signer separate.
export class EarnLedger {
  #weeks = new Map();
  #memes = new Map();
  #days = new Set();
  #posts = new Set();
  #content = new Set();
  #sourcePrices = new Map();
  #stakeCut = { slot: 0 };
  #balances = new Map();
  #receipts = new Map();
  #journal = [];
  #first;
  #last = 0;

  #week(start) {
    const week = this.#weeks.get(requireTime(start));
    check(week, 'Unknown Earn week.');
    return week;
  }

  #at(at) {
    check(this.#first !== undefined && at >= this.#first, 'No open week.');
    return this.#week(this.#first + Math.floor((at - this.#first) / WEEK) * WEEK);
  }

  #record(action, command, key, apply) {
    const body = structuredClone(command);
    const hash = fingerprint([action, body]);
    const identity = action + '/' + key(body);
    const prior = this.#receipts.get(identity);
    if (prior) {
      check(prior.hash === hash, 'Conflicting event replay.');
      return prior.receipt;
    }
    check(requireTime(body.at) >= this.#last, 'Out-of-order Earn event.');
    const result = apply(body, hash);
    const receipt = freeze({ ...simulation, ...result });
    this.#receipts.set(identity, { hash, receipt });
    this.#journal.push({ action, body, digest: fingerprint([this.#journal.at(-1)?.digest ?? null, hash, receipt]) });
    this.#last = body.at;
    return receipt;
  }

  // Private recovery transcript. Contains identity and content evidence.
  journal() { return structuredClone(this.#journal); }

  checkpoint() {
    return Object.freeze({ format: journalFormat, count: this.#journal.length, head: this.#journal.at(-1)?.digest ?? null });
  }

  static replay(events, expected) {
    check(expected?.format === journalFormat, 'Unsupported Earn journal format. Regenerate the local fixture.');
    fields(expected, ['format', 'count', 'head']);
    check(Array.isArray(events) && events.length === expected.count, 'Incomplete Earn history.');
    const ledger = new EarnLedger();
    for (const event of events) {
      check(['open', 'activate', 'submit', 'review', 'reportIssue', 'resolveIssue', 'approve',
        'settle', 'claim'].includes(event.action), 'Unknown Earn action.');
      const length = ledger.#journal.length;
      ledger[event.action](event.body);
      check(ledger.#journal.length === length + 1 && ledger.#journal.at(-1).digest === event.digest,
        'Earn journal mismatch.');
    }
    check(ledger.checkpoint().head === expected.head, 'Untrusted Earn journal head.');
    return ledger;
  }

  open(command) {
    return this.#record('open', command, c => c.start, c => {
      fields(c, ['at', 'start'], ['memes', 'threshold', 'influenceBps', 'delays']);
      check(c.at <= c.start && (this.#first === undefined || c.start === this.#first + this.#weeks.size * WEEK),
        'Freeze consecutive weeks before competition.');
      const policy = freeze({ ...schedule(c.start, c.delays),
        threshold: integer(c.threshold ?? 20, 0, 100),
        influenceBps: integer(c.influenceBps ?? 10_000, 0, 10_000) });
      const initial = new Map();
      for (const meme of list(c.memes ?? [], 10_000, 0)) {
        fields(meme, ['id', 'launch']);
        check(this.#first === undefined && requireTime(meme.launch) <= c.at && !initial.has(id(meme.id)),
          'Use confirmed initial launches once, then activate new ones at launch.');
        initial.set(meme.id, meme.launch);
      }
      this.#first ??= c.start;
      for (const [name, launch] of initial) this.#memes.set(name, launch);
      this.#weeks.set(c.start, { policy, entries: new Map(), issues: new Map(), pending: 0,
        latestSubmissionSlot: 0, review: null, approval: null, settlement: null });
      return { policy };
    });
  }

  activate(command) {
    return this.#record('activate', command, c => id(c.id), c => {
      fields(c, ['at', 'id']);
      this.#at(c.at);
      check(!this.#memes.has(c.id), 'Duplicate meme launch.');
      this.#memes.set(c.id, c.at);
      return { meme: c.id, launch: c.at };
    });
  }

  // Called only after stakeEligible or calculateAwards validated every proof.
  // The latter also enforces one proof per position and one price per meme.
  // Stage all changes so a rejected proof cannot pin a new quote or use a slot.
  #recordStakeCut(proofs) {
    if (!proofs.length) return;
    const { at, slot } = proofs[0];
    const previous = this.#stakeCut;
    check(slot > previous.slot || (slot === previous.slot && at === previous.at),
      'Stale or inconsistent finalized stake slot.');
    const cut = slot === previous.slot ? previous :
      { at, slot, units: new Map(), totals: new Map(), prices: new Map() };
    const totals = new Map();
    const updates = [];
    for (const { wallet, meme, price, units } of proofs) {
      const source = [price.source, meme, price.blockId].join('/');
      const [whole, fraction = ''] = price.usd.split('.');
      const exact = BigInt(whole + fraction.padEnd(18, '0'));
      check(!this.#sourcePrices.has(source) || this.#sourcePrices.get(source) === exact,
        'Conflicting price for the same source block.');
      const priceHash = digest(price);
      check(!cut.prices.has(meme) || cut.prices.get(meme) === priceHash,
        'Conflicting price evidence at the same finalized slot.');
      const key = position(wallet, meme);
      check(!cut.units.has(key) || cut.units.get(key) === units, 'Conflicting stake at the same finalized slot.');
      const total = (totals.get(meme) ?? cut.totals.get(meme) ?? 0n) + (cut.units.has(key) ? 0n : units);
      check(total <= SUPPLY, 'Aggregate stake exceeds token supply.');
      totals.set(meme, total);
      updates.push({ source, exact, meme, priceHash, key, units });
    }
    for (const row of updates) {
      this.#sourcePrices.set(row.source, row.exact);
      cut.prices.set(row.meme, row.priceHash);
      cut.units.set(row.key, row.units);
      cut.totals.set(row.meme, totals.get(row.meme));
    }
    this.#stakeCut = cut;
  }

  submit(command) {
    return this.#record('submit', command, c => id(c.id), (c, admissionDigest) => {
      fields(c, ['id', 'wallet', 'meme', 'at', 'post', 'link', 'stake', 'cards']);
      const week = this.#at(c.at);
      const launch = this.#memes.get(id(c.meme));
      check(launch !== undefined && launch <= c.at && c.at < emissionEnd(launch),
        'The submitted meme must be emitting.');
      const day = walletKey(c.wallet) + '/' + Math.floor(c.at / DAY);
      check(!this.#days.has(day), 'One submission per wallet per UTC day across all memes.');
      const capture = capturePost(c.post, c.link, c.wallet, c.at);
      check(!capture.aliases.some(alias => this.#posts.has(alias)) && !this.#content.has(capture.fingerprint),
        'Duplicate post or normalized content.');
      check(stakeEligible(c.stake, c.wallet, c.meme, c.at), 'Submission stake below USD 10.');
      const level = highestLevel(c.cards, c.wallet, c.at, c.stake.slot);
      const { at, wallet, meme } = c;
      const tie = digest(capture.aliases[0]);
      this.#recordStakeCut([c.stake]);
      week.entries.set(c.id, { id: c.id, at, wallet, meme, level, capture, tie, admissionDigest });
      week.latestSubmissionSlot = Math.max(week.latestSubmissionSlot, c.stake.slot);
      this.#days.add(day);
      for (const alias of capture.aliases) this.#posts.add(alias);
      this.#content.add(capture.fingerprint);
      return { id: c.id, level, contentHash: capture.contentHash, observeAt: c.at + 2 * DAY };
    });
  }

  #plan(c) {
    const week = this.#week(c.start);
    check(!week.settlement && requireTime(c.at) >= week.policy.reviewAt && c.at >= this.#last,
      'Review unavailable or cohort not mature.');
    id(c.operator);
    id(c.reason);
    check(c.round === (week.review?.round ?? 0) + 1, 'Expected next full review round.');
    const entries = [...week.entries.values()];
    const plan = prepareReview(entries, c);
    const inputs = fingerprint([plan.policy, [...c.signals].sort((a, b) => compare(a.id, b.id))]);
    check(week.review?.inputs !== inputs, 'Rerun requires revised guidance, model or corrected evidence.');
    return { entries, week, plan, inputs };
  }

  jobs(command) {
    const c = structuredClone(command);
    fields(c, evaluationFields, evaluationOptions);
    return this.#plan(c).plan.jobs;
  }

  review(command) {
    return this.#record('review', command, c => c.start + '/' + c.round, (c, commandDigest) => {
      fields(c, [...evaluationFields, 'results'], [...evaluationOptions,'captureDigest']);
      if (Object.hasOwn(c,'captureDigest')) check(typeof c.captureDigest==='string' &&
        /^[0-9a-f]{64}$/.test(c.captureDigest),'Invalid capture digest.');
      const { entries, week, plan, inputs } = this.#plan(c);
      const parts = new Map();
      const scores = evaluateCohort(entries, plan, c.results, parts);
      const cut = entries.map(({ id, wallet, meme, level, tie, admissionDigest }) =>
        [id, wallet, meme, level, tie, admissionDigest]);
      const reviewDigest = fingerprint([week.policy, plan.policy, cut, commandDigest, scores]);
      week.review = { round: c.round, reviewDigest, scores, parts, inputs, policy: plan.policy };
      week.approval = null;
      return { round: c.round, reviewDigest, policy: plan.policy, scores };
    });
  }

  reportIssue(command) {
    return this.#record('reportIssue', command, c => id(c.id), c => {
      fields(c, ['start', 'at', 'id', 'submissionId', 'wallet', 'kind', 'evidence']);
      const week = this.#week(c.start);
      check(!week.settlement && week.review && ['factual', 'technical'].includes(c.kind) &&
        week.entries.get(id(c.submissionId))?.wallet === walletKey(c.wallet), 'Invalid issue or reporter.');
      id(c.evidence);
      week.issues.set(c.id, { round: week.review.round, resolved: false });
      week.pending++;
      week.approval = null;
      return { id: c.id, status: 'pending' };
    });
  }

  resolveIssue(command) {
    return this.#record('resolveIssue', command, c => id(c.id), c => {
      fields(c, ['start', 'at', 'id', 'operator', 'resolution', 'evidence']);
      id(c.operator);
      id(c.evidence);
      const week = this.#week(c.start);
      const issue = week.issues.get(c.id);
      check(!week.settlement && issue && !issue.resolved &&
        (c.resolution === 'dismissed' || (c.resolution === 'rerun' && week.review.round > issue.round)),
      'Resolve after documented dismissal or a whole-cohort rerun.');
      issue.resolved = true;
      week.pending--;
      return { id: c.id, status: c.resolution };
    });
  }

  approve(command) {
    return this.#record('approve', command, c => id(c.id), c => {
      fields(c, ['start', 'at', 'id', 'operator', 'reviewDigest']);
      id(c.operator);
      const week = this.#week(c.start);
      check(c.at >= week.policy.qaAt && !week.settlement && !week.pending && !week.approval &&
        week.review && week.review.reviewDigest === c.reviewDigest, 'QA requires the current complete review.');
      week.approval = c.reviewDigest;
      return { reviewDigest: c.reviewDigest };
    });
  }

  settle(command) {
    return this.#record('settle', command, c => c.start, (c, commandDigest) => {
      fields(c, ['start', 'at', 'reviewDigest', 'proofs']);
      const week = this.#week(c.start);
      check(!week.settlement && c.at >= week.policy.settleAt && week.approval &&
        week.approval === c.reviewDigest && !week.pending, 'Too early or QA incomplete.');
      const allocation = calculateAwards(week, this.#memes, c.proofs, c.at);
      const settlementDigest = fingerprint([week.policy, week.approval, commandDigest, allocation]);
      this.#recordStakeCut(c.proofs);
      for (const { meme, awards } of allocation.budgets) {
        for (const award of awards) {
          const key = position(award.wallet, meme);
          this.#balances.set(key, (this.#balances.get(key) ?? 0n) + award.units);
        }
      }
      const {parts}=week.review;
      week.review.parts=new Map(allocation.winners.map(({id})=>[id,parts.get(id)]));
      week.settlement = { at: c.at, settlementDigest, ...allocation };
      return week.settlement;
    });
  }

  balance(wallet, meme) {
    return this.#balances.get(position(walletKey(wallet), id(meme))) ?? 0n;
  }

  claim(command) {
    return this.#record('claim', command, c => id(c.id), c => {
      fields(c, ['id', 'at', 'wallet', 'meme', 'amount', 'sessionWallet']);
      const available = this.balance(c.wallet, c.meme);
      check(c.sessionWallet === c.wallet && requireAmount(c.amount, true) <= available,
        'Wrong claimant or insufficient balance.');
      this.#balances.set(position(c.wallet, c.meme), available - c.amount);
      return { id: c.id, wallet: c.wallet, meme: c.meme, at: c.at, amount: c.amount, remaining: available - c.amount };
    });
  }

  // Opt-in for synthetic examples only. Keep the aggregate report and the
  // journal hashes unchanged. No links, account IDs or evaluator prose.
  explainedReport(start) {
    const report=this.report(start);
    const {review,settlement}=this.#week(start);
    const breakdown=settlement.winners.map((row,index)=>{
      const {raw,level,points,rankScaled}=row;
      const {relevance,originality,community,impact}=review.parts.get(row.id);
      check(relevance+originality+community+impact===raw,'Unreconciled score.');
      const awards=settlement.budgets.map(({awards,accrued})=>{
        const award=awards[index];
        check(award.id===row.id && award.wallet===row.wallet &&
          accrued*BigInt(points)/settlement.denominator===award.units,'Unreconciled winner award.');
        return String(award.units);
      });
      return {raw,level,points,rankScaled,relevance,originality,community,impact,awards};
    });
    return freeze({...report,breakdown});
  }

  // Redacted data for a community report draft. No posts, wallets or private flags.
  draftRequest(start) { return weeklyReportRequest(this.report(start)); }

  report(start) {
    const week = this.#week(start);
    const settled = week.settlement;
    check(settled, 'No settled week.');
    return freeze({ ...simulation, ...week.policy, settledAt: settled.at, model: week.review.policy.model,
      promptVersion: week.review.policy.promptVersion, reviewDigest: week.review.reviewDigest,
      settlementDigest: settled.settlementDigest, submissions: week.entries.size, winners: settled.winners.length,
      points: settled.points, denominator: Number(settled.denominator),
      budgets: settled.budgets.map(({ meme, accrued, paid, toBurn }) =>
        ({ meme, accrued: String(accrued), paid: String(paid), toBurn: String(toBurn) })) });
  }
}
