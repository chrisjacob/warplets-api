// Synthetic claim rehearsal only. No account discovery, real signatures, wallet
// instructions, RPC or payment authority. Persist the JSON ledger as one unit.
import { DAY, verifySettlement } from './earn.mjs';

const network = 'simulation';
const quotes = new WeakSet();
const copy = value => JSON.parse(JSON.stringify(value));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (ok, message) => { if (!ok) throw new Error(message); };
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const time = at => Number.isSafeInteger(at) && at >= 0 && at <= 253402300799999;
const key = id => typeof id === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(id);
const amount = value => typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value);
const account = (wallet, token) => wallet + '/' + token;
const byId = (rows, id) => rows.find(row => row.id === id);
const present = (rows, id) => {
  const row = byId(rows, id);
  check(row, 'Unknown record');
  return row;
};

export function createLedger() {
  return {
    format: 'community.claims.1', network,
    settlements: [], awards: [], outages: [], attempts: [], accounts: [], treasury: [], events: []
  };
}

function local(ledger) {
  check(ledger?.format === 'community.claims.1' && ledger.network === network,
    'Only a local simulation ledger is supported');
}

// Process intervals in start order so a sufficiently long incident can
// extend the window into another incident, without counting an overlap twice.
function adjustment(award, outages) {
  let deadline = award.originalDeadline;
  let coveredTo = award.settledAt;
  const incidents = [];
  for (const event of outages) {
    if (event.from >= deadline) break;
    if (event.token && event.token !== award.token) continue;
    const start = Math.max(coveredTo, event.from);
    if (event.to <= start) continue;
    deadline += event.to - start;
    check(time(deadline), 'Invalid adjusted deadline');
    incidents.push(event.id);
    coveredTo = event.to;
  }
  return { deadline, incidents };
}

export function addSettlement(ledger, receipt) {
  local(ledger);
  verifySettlement(receipt);
  const existing = ledger.settlements.find(row => row.week === receipt.week);
  if (existing) {
    check(equal(existing, receipt), 'Week already settled under different evidence');
    return false;
  }
  const awards = receipt.awards.map(({ creatorId, token, units }) => {
    const line = {
      id: [receipt.id, token, creatorId].join('/'), settlement: receipt.id,
      week: receipt.week, creatorId, token, units, settledAt: receipt.settledAt,
      originalDeadline: receipt.deadline, status: 'unclaimed', wallet: null, attempt: null, revision: 0
    };
    return { ...line, ...adjustment(line, ledger.outages) };
  });
  ledger.settlements.push(copy(receipt));
  ledger.awards.push(...awards);
  ledger.events.push({ kind: 'settled', ref: receipt.id });
  return true;
}

// Only the trusted local incident fixture may attest platform-wide downtime.
// An outage discovered after Treasury transfer needs a separate dispute review.
export function reportOutage(ledger, { id, from, to, token, verified, platformWide }) {
  local(ledger);
  check(verified === true && platformWide === true, 'Verified platform-wide evidence required');
  check(key(id) && (token == null || key(token)) && time(from) && time(to) && to > from,
    'Invalid outage');
  const incident = { id, from, to, token: token ?? null, verified, platformWide };
  const existing = byId(ledger.outages, id);
  if (existing) {
    check(equal(existing, incident), 'Outage evidence already recorded');
    return false;
  }
  const all = [...ledger.outages, incident].sort((a, b) => a.from - b.from || order(a.id, b.id));
  const changes = [];
  for (const line of ledger.awards) {
    if (line.status === 'claimed' || (token && line.token !== token)) continue;
    const update = adjustment(line, all);
    if (line.deadline === update.deadline && equal(line.incidents, update.incidents)) continue;
    check(line.status !== 'expired', 'Refer disputed expiry for review');
    changes.push([line, update]);
  }
  ledger.outages = all;
  for (const [line, update] of changes) Object.assign(line, update);
  ledger.events.push({ kind: 'outage', ref: id });
  return true;
}

function totals(rows) {
  const value = new Map();
  for (const { token, units } of rows) value.set(token, (value.get(token) ?? 0n) + BigInt(units));
  return Object.fromEntries([...value].map(([token, units]) => [token, units.toString()]));
}

function feeSum(rows, field) {
  return rows.reduce((sum, row) => sum + BigInt(row[field]), 0n).toString();
}

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function claimable(line, creatorId, wallet, now, ledger) {
  check(line.creatorId === creatorId && (!line.wallet || line.wallet === wallet),
    'Award owner or bound destination differs');
  check(line.status === 'unclaimed' && line.settledAt <= now && now < line.deadline,
    'Award is unavailable or expired');
  if (line.attempt) {
    const previous = present(ledger.attempts, line.attempt);
    check(previous.status === 'failed' && previous.finishedAt <= now, 'Reconcile before retry');
  }
  check(!ledger.outages.some(o => (!o.token || o.token === line.token) && o.from <= now && now < o.to),
    'Claims temporarily unavailable');
}

const expiryOrder = (a, b) => a.deadline - b.deadline || order(a.token, b.token) || order(a.id, b.id);

// Preserve strict deadline priority. At an equal deadline, first reuse mints
// from the open batch and leave overlaps with the next group towards the end.
// Compare against the original sorted prefixes and only change a split if it
// reduces the number of approvals. The quote still uses canonical order within
// each batch, so individual batches and historical approvals replay in isolation.
function pack(rows, maxLines, maxTokens, groupMints) {
  const groups = [];
  for (const line of rows) {
    if (!groups.length || groups.at(-1)[0].deadline !== line.deadline) groups.push([]);
    groups.at(-1).push(line);
  }
  const parts = [];
  let lines = [];
  let tokens = new Set();
  function complete() {
    parts.push(lines);
    lines = [];
    tokens = new Set();
  }
  for (const [i, group] of groups.entries()) {
    if (groupMints) {
      const next = new Set(groups[i + 1]?.map(line => line.token));
      const priority = line => tokens.has(line.token) ? 0 : next.has(line.token) ? 2 : 1;
      group.sort((a, b) => priority(a) - priority(b));
    }
    for (const line of group) {
      if (tokens.size === maxTokens && !tokens.has(line.token)) complete();
      lines.push(line);
      tokens.add(line.token);
      if (lines.length === maxLines) complete();
    }
  }
  if (lines.length) parts.push(lines);
  return parts;
}

// Trial cost and fit inputs, not chain measurements.
export function quoteClaims(ledger, {
  creatorId, wallet, ids, now, maxLines = 12, maxTokens = 6,
  networkFee = '5000', accountFunding = '2000000', existingAccounts = []
}) {
  local(ledger);
  check(key(creatorId) && key(wallet) && time(now), 'Choose the profile and a simulated wallet');
  check(Array.isArray(ids) && ids.length && ids.length <= 1000 && new Set(ids).size === ids.length,
    'Choose unique awards');
  check([maxLines, maxTokens].every(n => Number.isInteger(n) && n >= 1 && n <= 1000),
    'Invalid simulated transaction limits');
  check(amount(networkFee) && amount(accountFunding) && Array.isArray(existingAccounts)
    && existingAccounts.every(key), 'Invalid cost evidence');
  const index = new Map(ledger.awards.map(a => [a.id, a]));
  const selected = ids.map(id => {
    const line = index.get(id);
    check(line, 'Unknown award');
    claimable(line, creatorId, wallet, now, ledger);
    return copy(line);
  }).sort(expiryOrder);

  const available = new Set([...ledger.accounts, ...existingAccounts.map(t => account(wallet, t))]);
  const batches = [];
  const sorted = pack(selected, maxLines, maxTokens, false);
  const grouped = sorted.length > 2 ? pack(selected, maxLines, maxTokens, true) : sorted;
  const parts = grouped.length < sorted.length ? grouped : sorted;
  for (const lines of parts) {
    lines.sort(expiryOrder);
    const tokens = new Set(lines.map(line => line.token));
    const newAccounts = [...tokens].filter(token => !available.has(account(wallet, token)));
    for (const token of newAccounts) available.add(account(wallet, token));
    batches.push({
      ids: lines.map(a => a.id), lines, totals: totals(lines), networkFee, newAccounts,
      accountFunding: (BigInt(accountFunding) * BigInt(newAccounts.length)).toString()
    });
  }
  const quote = freeze({
    network, creatorId, wallet, quotedAt: now, validUntil: Math.min(now + 60000, selected[0].deadline),
    pricing: { networkFee, accountFunding, existingAccounts: [...existingAccounts], maxLines, maxTokens },
    batches, totals: totals(selected), networkFee: feeSum(batches, 'networkFee'),
    accountFunding: feeSum(batches, 'accountFunding')
  });
  // A stale, reloaded or caller-constructed quote cannot stand in for review.
  quotes.add(quote);
  return quote;
}

// Trust comes only from the mock profile adapter. All authorization checks run
// again for each chosen batch. Pending attempts block another send on recovery.
export function startBatch(ledger, quote, index, {
  creatorId, wallet, now, verifiedAt, approved, recoveredAt = null
}) {
  local(ledger);
  check(quotes.has(quote) && Number.isInteger(index) && quote.batches[index], 'Review a fresh quote');
  check(approved === true && creatorId === quote.creatorId && wallet === quote.wallet,
    'Approve this batch for the displayed profile and wallet');
  check(time(now) && quote.quotedAt <= now && now < quote.validUntil, 'Quote expired');
  check(time(verifiedAt) && verifiedAt <= now && now - verifiedAt < 300000
    && (recoveredAt == null || (time(recoveredAt) && verifiedAt > recoveredAt && quote.quotedAt >= recoveredAt)),
    'Verify fresh payout authority after recovery');
  check(!ledger.attempts.some(a => (a.creatorId === creatorId || a.wallet === wallet) && a.status === 'pending'),
    'Reconcile the pending batch first');
  // Equally priced, disjoint mints could otherwise bypass the order shown
  // during review. A different subset needs its own quote and approval.
  if (index > 0) {
    const confirmed = new Map(ledger.attempts.filter(a =>
      a.creatorId === creatorId && a.wallet === wallet && a.quotedAt === quote.quotedAt &&
      a.status === 'confirmed' && a.finishedAt <= now).map(a => [a.batch.ids[0], a.batch]));
    for (let i = 0; i < index; i++) {
      const earlier = quote.batches[i];
      check(equal(confirmed.get(earlier.ids[0]), earlier), 'Batch order changed, review again');
    }
  }
  const batch = quote.batches[index];
  const current = quoteClaims(ledger, { creatorId, wallet, now, ids: batch.ids, ...quote.pricing });
  check(current.batches.length === 1 && equal(current.batches[0], batch), 'Batch changed, review again');
  const records = batch.ids.map(id => present(ledger.awards, id));
  const attempt = {
    id: 'simulation-' + (ledger.attempts.length + 1), creatorId, wallet, verifiedAt, recoveredAt,
    quotedAt: quote.quotedAt, startedAt: now, status: 'pending',
    pricing: copy(quote.pricing), batch: copy(batch)
  };
  // Bind the first explicitly approved destination, even on later failure.
  // Switching destinations requires separate recovery rules before funding.
  for (const line of records) {
    line.status = 'pending';
    line.attempt = attempt.id;
    line.wallet = wallet;
    line.revision++;
  }
  ledger.attempts.push(attempt);
  ledger.events.push({ kind: 'pending', ref: attempt.id });
  return copy(attempt);
}

export function finishBatch(ledger, id, outcome, now) {
  local(ledger);
  const attempt = present(ledger.attempts, id);
  check(outcome === 'confirmed' || outcome === 'failed', 'Await a definitive result');
  check(time(now) && now >= attempt.startedAt, 'Invalid observation time');
  if (attempt.status !== 'pending') {
    check(attempt.status === outcome, 'Conflicting reconciliation');
    return false;
  }
  const records = attempt.batch.ids.map(key => present(ledger.awards, key));
  check(records.length > 0 && records.length === attempt.batch.lines.length
    && new Set(attempt.batch.ids).size === records.length
    && ledger.awards.filter(line => line.attempt === id).length === records.length,
    'Reconcile every pending award together');
  check(records.every((line, i) => {
    const approved = attempt.batch.lines[i];
    // A verified outage may have arrived after the approval. Recompute
    // those fields only, keeping the entire original award identity fixed.
    return approved && approved.creatorId === attempt.creatorId && equal(line, {
      ...approved, ...adjustment(approved, ledger.outages), status: 'pending',
      wallet: attempt.wallet, attempt: id, revision: approved.revision + 1
    });
  }), 'Reconcile every pending award together');
  const success = outcome === 'confirmed';
  for (const line of records) line.status = success ? 'claimed' : 'unclaimed';
  if (success) {
    for (const token of attempt.batch.newAccounts) ledger.accounts.push(account(attempt.wallet, token));
  }
  attempt.status = outcome;
  attempt.finishedAt = now;
  ledger.events.push({ kind: outcome, ref: id, at: now });
  return true;
}

// Explicit offline checkpoint only. An uncertain claim never goes to Treasury.
export function expireAwards(ledger, now) {
  local(ledger);
  check(time(now), 'Invalid expiry time');
  const failures = new Map(ledger.attempts.filter(a => a.status === 'failed').map(a => [a.id, a.finishedAt]));
  const expired = ledger.awards.filter(a => a.status === 'unclaimed' && a.deadline <= now
    && (!a.attempt || failures.get(a.attempt) <= now));
  for (const line of expired) {
    line.status = 'expired';
    ledger.treasury.push({ awardId: line.id, at: now, token: line.token, units: line.units });
  }
  if (expired.length) ledger.events.push({ kind: 'expiry', at: now });
  return expired.length;
}

export function claimNotices(ledger, creatorId, now) {
  local(ledger);
  check(key(creatorId) && time(now), 'Invalid notice scope');
  return ledger.awards.filter(a => a.creatorId === creatorId && a.status === 'unclaimed'
    && a.settledAt <= now && a.deadline > now && (a.incidents.length || a.deadline - now <= 7 * DAY))
    .map(a => ({
      id: a.id + '/' + a.deadline, originalDeadline: a.originalDeadline,
      deadline: a.deadline, incidents: [...a.incidents], expiringSoon: a.deadline - now <= 7 * DAY
    }));
}

function replay(ledger) {
  const restored = createLedger();
  for (const { kind, ref, at } of ledger.events) {
    if (kind === 'settled') addSettlement(restored, present(ledger.settlements, ref));
    else if (kind === 'outage') reportOutage(restored, present(ledger.outages, ref));
    else if (kind === 'expiry') expireAwards(restored, at);
    else if (kind === 'pending') {
      const { creatorId, wallet, quotedAt, pricing, batch, verifiedAt, startedAt, recoveredAt }
        = present(ledger.attempts, ref);
      const quote = quoteClaims(restored, { creatorId, wallet, ids: batch.ids, now: quotedAt, ...pricing });
      startBatch(restored, quote, 0, { creatorId, wallet, verifiedAt, recoveredAt, now: startedAt, approved: true });
    } else finishBatch(restored, ref, kind, at);
  }
  check(equal(ledger, restored), 'Stored claim evidence does not replay');
  return restored;
}

// Rebuild from synthetic observations before relying on a restored ledger.
// A replay checks internal consistency, never authenticity or actual payment.
export function auditLedger(ledger) {
  local(ledger);
  const restored = replay(ledger);
  const tokens = new Map();
  for (const receipt of restored.settlements) {
    for (const entry of receipt.tokens) {
      const values = tokens.get(entry.token) ?? {
        budget: 0n, burn: 0n, claimed: 0n, pending: 0n, unclaimed: 0n, treasury: 0n
      };
      values.budget += BigInt(entry.budget);
      values.burn += BigInt(entry.burn);
      tokens.set(entry.token, values);
    }
  }
  for (const line of restored.awards) {
    const field = line.status === 'expired' ? 'treasury' : line.status;
    tokens.get(line.token)[field] += BigInt(line.units);
  }
  return [...tokens].map(([token, values]) => {
    const { budget, burn, claimed, pending, unclaimed, treasury } = values;
    check(budget === burn + claimed + pending + unclaimed + treasury, 'Unbalanced award ledger');
    return { token, ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.toString()])) };
  });
}
