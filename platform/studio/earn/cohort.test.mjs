import assert from 'node:assert/strict';
import test from 'node:test';
import { DAY, RESERVES, SUPPLY, TOKEN, budget, emissionEnd, sum } from '../economics.mjs';
import { EarnLedger, mondayUtc, schedule, WEEK } from './cohort.mjs';
import { earnDemo } from './demo.mjs';
import { address, close, evaluation, fixtureWeek, qaAt, reviewPlan, settleAt, stake, start, submission } from './fixtures.mjs';

function ready(items = [], overrides = {}, beforeReview = () => {}) {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek(overrides));
  const receipts = items.map(item => ledger.submit(item.entry));
  beforeReview(ledger);
  const plan = reviewPlan(receipts);
  const jobs = ledger.jobs(plan);
  const results = jobs.map((job, i) => evaluation(job, items[i].raw));
  const { reviewDigest } = ledger.review({ ...plan, results });
  ledger.approve({ at: qaAt, start, id: 'approval', operator: 'qa', reviewDigest });
  const proofs = [...new Map(items.filter(item => item.raw >= (overrides.threshold ?? 20))
    .map(({ entry }) => [entry.wallet + '/' + entry.meme, stake(settleAt, entry.wallet, entry.meme)])).values()];
  return { ledger, args: { at: settleAt, start, proofs, reviewDigest } };
}

test('freeze contiguous UTC weeks with configurable QA, never overlap, backdate or alter thresholds', () => {
  const ledger = new EarnLedger();
  assert.equal(mondayUtc(close - 1), start);
  assert.equal(mondayUtc(close), close);
  assert.equal(schedule(start).settleAt, settleAt);
  assert.equal(schedule(start, { qa: 3 * DAY + 3600 }).qaAt, qaAt + 3600);
  assert.throws(() => schedule(start, { provisional: DAY }));
  assert.throws(() => schedule(start, { qa: 5 * DAY }));
  assert.throws(() => schedule(start + 1));
  for (const bad of [{ threshold: 101 }, { influenceBps: 10_001 }, { influenceBps: -1 }, { at: start + 1 }]) {
    assert.throws(() => ledger.open(fixtureWeek(bad)));
  }
  const config = fixtureWeek({ threshold: 24, influenceBps: 4_000 });
  const { policy } = ledger.open(config);
  config.influenceBps = 1;
  assert.equal(policy.influenceBps, 4_000);
  assert.throws(() => ledger.open(config), /replay/);
  assert.throws(() => ledger.open({ start: start + 2 * WEEK, at: close }), /consecutive/);
  assert.throws(() => ledger.submit(submission(3, { at: close })));
  ledger.open({ start: close, at: close });
  ledger.submit(submission(3, { at: close }));
});

test('threshold applies before Card boost, ranking uses basis points and payout always uses full Level', () => {
  const items = [
    { entry: submission(1, { level: 10 }), raw: 19 },
    { entry: submission(2, { level: 1 }), raw: 82 },
    { entry: submission(3, { level: 6 }), raw: 20 },
  ];
  for (const [influenceBps, winner] of [[0, 'post-2'], [5_000, 'post-2'], [10_000, 'post-3']]) {
    const { ledger, args } = ready(items, { influenceBps });
    const settled = ledger.settle(args);
    assert.equal(settled.winners.length, 2);
    assert.equal(settled.winners[0].id, winner);
    assert.equal(settled.denominator, 10_000n);
    assert.equal(settled.points, 202);
    const token = settled.budgets[0];
    assert.equal(ledger.balance(address(3), '10X'), token.accrued * 120n / 10_000n);
    assert.equal(token.paid + token.toBurn, token.accrued);
    assert.equal(ledger.balance(address(1), '10X'), 0n);
  }
});

test('global top 100 across memes, stable ties, replacement after stake loss and no stake-size bonus', () => {
  const items = Array.from({ length: 104 }, (_, i) => ({
    entry: submission(i, { level: 10, meme: i % 2 ? '10X' : 'Z' }), raw: i === 1 ? 100 : 97,
  }));
  const config = fixtureWeek({ memes: [{ id: '10X', launch: start }, { id: 'Z', launch: start }] });
  function simulate(rows) {
    const { ledger, args } = ready(rows, config);
    const index = args.proofs.findIndex(p => p.wallet === address(1));
    args.proofs[index].units -= 1n;
    args.proofs.find(p => p.wallet === address(2)).units = 100_000n * TOKEN;
    const settled = ledger.settle(args);
    assert.equal(settled.winners.length, 100);
    assert.equal(settled.denominator, 97_000n);
    assert.equal(settled.budgets.length, 2);
    assert.equal(ledger.balance(address(1), '10X'), 0n);
    for (const item of settled.budgets) {
      assert.equal(item.awards.length, 100);
      assert.equal(item.paid, sum(item.awards.map(a => a.units)));
      assert.equal(item.paid + item.toBurn, item.accrued);
      for (const award of item.awards) assert.equal(award.units, item.accrued / 100n);
    }
    return settled.winners.map(w => w.id);
  }
  assert.deepEqual(simulate(items), simulate([...items].reverse()));
});

test('first and final weeks pay only active emission seconds and preserve independent token units', () => {
  const previous = Date.parse('2026-02-11T15:00:00Z') / 1_000;
  const launch = start + 5 * DAY;
  const items = [{ entry: submission(1, { level: 10 }), raw: 100 }];
  const { ledger, args } = ready(items, { memes: [
    { id: '10X', launch: start }, { id: 'ending', launch: previous }, { id: 'historical', launch: 0 },
  ] }, book => book.activate({ id: 'new', at: launch }));
  const result = ledger.settle(args);
  assert.equal(result.budgets.length, 3);
  const get = name => result.budgets.find(token => token.meme === name);
  assert.equal(get('ending').accrued, budget('earn', previous, start, emissionEnd(previous)));
  assert.equal(get('new').accrued, budget('earn', launch, launch, close));
  assert.ok(get('new').accrued < get('10X').accrued);
  for (const token of result.budgets) {
    assert.equal(ledger.balance(address(1), token.meme), token.accrued / 10n);
    assert.equal(token.toBurn, token.accrued - token.paid);
  }
  const report = ledger.report(start);
  assert.doesNotMatch(JSON.stringify(report), /wallet|authorId|organicBps|evidence|post-1/);
  assert.equal(report.executable, false);
  const draft = ledger.draftRequest(start);
  assert.deepEqual(draft.tools, []);
  assert.deepEqual(JSON.parse(draft.input[0].content[0].text), { aggregates: report });
  assert.equal(earnDemo().budgets.length, 2);
});

test('overlapping operations across the full ten calendar months never allocate a token unit twice', () => {
  const ledger = new EarnLedger();
  const launch = start + 3 * DAY;
  ledger.open({ at: start, start });
  ledger.activate({ id: '10X', at: launch });
  let burned = 0n;
  for (let week = start; week < emissionEnd(launch) + WEEK; week += WEEK) {
    const times = schedule(week);
    ledger.open({ start: times.close, at: times.close });
    const { reviewDigest } = ledger.review({ ...reviewPlan([], { start: week, at: times.reviewAt }), results: [] });
    ledger.approve({ start: week, at: times.qaAt, id: 'qa-' + week, operator: 'qa', reviewDigest });
    const args = { start: week, at: times.settleAt, reviewDigest, proofs: [] };
    const payment = ledger.settle(args);
    assert.equal(ledger.settle(args), payment);
    burned += payment.budgets[0]?.toBurn ?? 0n;
  }
  assert.equal(burned, RESERVES.earn);
  const copy = EarnLedger.replay(ledger.journal(), ledger.checkpoint());
  assert.deepEqual(copy.checkpoint(), ledger.checkpoint());
});

test('review and settlement commitments change with the frozen policy and Card cut', () => {
  const settle = (level, threshold) => {
    const { ledger, args } = ready([{ entry: submission(1, { level }), raw: 80 }], { threshold });
    return [args.reviewDigest, ledger.settle(args).settlementDigest];
  };
  const baseline = settle(1, 20);
  for (const other of [settle(3, 20), settle(1, 24)]) {
    assert.notEqual(other[0], baseline[0]);
    assert.notEqual(other[1], baseline[1]);
  }
});

test('QA binds the canonical edit identity that breaks a tie at the 100th place and the admission proof', () => {
  const entries = [
    { entry: submission(1, { platform: 'x' }), raw: 80 },
    { entry: submission(2, { platform: 'x' }), raw: 80 },
    ...Array.from({ length: 99 }, (_, i) => ({ entry: submission(i + 10), raw: 90 })),
  ];
  const first = ready(entries);
  // The latest post remains 2. Its original identity changes from 2 to 1.
  entries[0].entry.post.editIds = ['1', '2'];
  const edited = ready(entries);
  assert.notEqual(first.args.reviewDigest, edited.args.reviewDigest);
  assert.throws(() => edited.ledger.settle({ ...edited.args, reviewDigest: first.args.reviewDigest }), /QA/);
  assert.equal(first.ledger.settle(first.args).winners.at(-1).id, 'post-1');
  assert.equal(edited.ledger.settle(edited.args).winners.at(-1).id, 'post-2');

  const one = entries.slice(0, 1);
  const previous = ready(one).args.reviewDigest;
  one[0].entry.stake.units += 1n;
  assert.notEqual(ready(one).args.reviewDigest, previous);
});

test('settlement requires a finalized slot after the latest submission, including nonwinners', () => {
  const { ledger, args } = ready([
    { entry: submission(1), raw: 80 },
    { entry: submission(2, { at: start + DAY }), raw: 19 },
  ]);
  for (const slot of [1, start + DAY - 1, start + DAY]) {
    const stale = structuredClone(args);
    stale.proofs[0].slot = slot;
    stale.proofs[0].price.blockId = slot;
    assert.throws(() => ledger.settle(stale), /Settlement slot/);
  }
  assert.equal(ledger.balance(address(1), '10X'), 0n);
  assert.equal(ledger.settle(args).winners.length, 1);
});

test('reject impossible aggregate stake per meme and count each wallet once across several winning posts', () => {
  const items = [
    { entry: submission(1), raw: 80 }, { entry: submission(2), raw: 80 },
    { entry: submission(3, { meme: 'Y' }), raw: 80 },
    { entry: submission(4, { wallet: address(1), at: start + DAY }), raw: 80 },
  ];
  const { ledger, args } = ready(items, { memes: [{ id: '10X', launch: start }, { id: 'Y', launch: start }] });
  assert.equal(args.proofs.length, 3);
  for (const proof of args.proofs) proof.units = SUPPLY / 2n;
  args.proofs[0].units += 1n;
  assert.throws(() => ledger.settle(args), /Aggregate stake/);
  args.proofs[0].units = SUPPLY;
  args.proofs[1].units = 1n;
  assert.throws(() => ledger.settle(args), /Aggregate stake/);
  assert.equal(ledger.balance(address(1), '10X'), 0n);
  args.proofs[0].units = args.proofs[1].units = SUPPLY / 2n;
  assert.equal(ledger.settle(args).winners.length, 4);
});

test('a failed cross-meme settlement cannot pin a quote or mutate another balance', () => {
  const { ledger, args } = ready([
    { entry: submission(1), raw: 80 }, { entry: submission(2, { meme: 'Y' }), raw: 70 },
  ], { memes: [{ id: '10X', launch: start }, { id: 'Y', launch: start }] });
  const before = ledger.checkpoint();
  const bad = structuredClone(args);
  bad.proofs[1].price.blockId = start;
  bad.proofs[1].price.usd = '0.12';
  assert.throws(() => ledger.settle(bad), /source block/);
  assert.deepEqual(ledger.checkpoint(), before);
  assert.equal(ledger.balance(address(1), '10X'), 0n);
  args.proofs[0].price.usd = '0.11';
  const receipt = ledger.settle(args);
  assert.equal(receipt.winners.length, 2);
  assert.equal(ledger.settle(args), receipt);
  assert.deepEqual(EarnLedger.replay(ledger.journal(), ledger.checkpoint()).report(start), ledger.report(start));
});

test('overlapping weeks share one finalized stake cut at the same slot without double counting', () => {
  const wallet = address(1);
  const { ledger, args } = ready([{ entry: submission(1), raw: 80 }], {},
    book => book.open({ start: close, at: close }));
  const current = submission(2, { at: settleAt, wallet });
  current.stake.units = SUPPLY;
  ledger.submit(current);
  assert.throws(() => ledger.settle(args), /Conflicting stake/);
  assert.equal(ledger.balance(wallet, '10X'), 0n);
  args.proofs[0].units = SUPPLY;
  assert.equal(ledger.settle(args).winners.length, 1);
  const extra = submission(3, { at: settleAt });
  assert.throws(() => ledger.submit(extra), /Aggregate stake/);
  assert.equal(ledger.balance(wallet, '10X') > 0n, true);
});

test('explicit v2 checkpoint rejects prior fixture histories before replay', () => {
  const { ledger } = ready();
  const checkpoint = ledger.checkpoint();
  assert.equal(checkpoint.format, 'studio.earn.v2');
  const { count, head } = checkpoint;
  for (const old of [{ count, head }, { count, head, format: 'studio.earn.v1' }]) {
    assert.throws(() => EarnLedger.replay(ledger.journal(), old), /Unsupported Earn journal format/);
  }
  assert.deepEqual(EarnLedger.replay(ledger.journal(), checkpoint).checkpoint(), checkpoint);
});

test('zero eligible entries burn entire allocations, unknown evidence defers without altering balances', () => {
  const empty = ready();
  const [token] = empty.ledger.settle(empty.args).budgets;
  assert.equal(token.toBurn, token.accrued);
  const items = [{ entry: submission(1), raw: 80 }, { entry: submission(2), raw: 90 }];
  const { ledger, args } = ready(items);
  assert.throws(() => ledger.settle({ ...args, at: settleAt - 1 }), /early/);
  assert.throws(() => ledger.settle({ ...args, proofs: [] }), /proofs/);
  assert.throws(() => ledger.settle({ ...args, proofs: [args.proofs[0], args.proofs[0]] }), /duplicate/);
  const proof = args.proofs[1];
  for (const p of [
    { ...proof, slot: proof.slot + 1 }, { ...proof, price: { ...proof.price, usd: '0.11' } },
    { ...proof, price: { ...proof.price, status: 'missing' } }, { ...proof, at: settleAt - 1 },
  ]) assert.throws(() => ledger.settle({ ...args, proofs: [args.proofs[0], p] }));
  assert.equal(ledger.balance(address(1), '10X'), 0n);
  for (const p of args.proofs) p.units = 0n;
  assert.equal(ledger.settle(args).budgets[0].toBurn, token.accrued);
});

test('multiple daily winners share one wallet stake proof and one cumulative balance with replay-safe claims', () => {
  const wallet = address(1);
  const { ledger, args } = ready([
    { entry: submission(1), raw: 80 },
    { entry: submission(2, { wallet, at: start + DAY }), raw: 80 },
  ]);
  assert.equal(args.proofs.length, 1);
  const result = ledger.settle(args);
  assert.equal(ledger.settle(args), result);
  assert.throws(() => ledger.settle({ ...args, at: settleAt + 1 }), /replay/);
  assert.throws(() => ledger.reportIssue({ at: settleAt, start, id: 'late', wallet, submissionId: 'post-1',
    kind: 'technical', evidence: 'late' }));
  const available = ledger.balance(wallet, '10X');
  assert.equal(available, result.budgets[0].paid);
  assert.equal(result.winners.length, 2);
  const claim = { at: settleAt, id: 'c1', amount: 1n, wallet, meme: '10X', sessionWallet: wallet };
  assert.throws(() => ledger.claim({ ...claim, sessionWallet: address(2) }), /claimant/);
  const paid = ledger.claim(claim);
  assert.equal(paid, ledger.claim(claim));
  assert.equal(paid.wallet, claim.wallet);
  assert.equal(paid.meme, claim.meme);
  assert.equal(paid.at, claim.at);
  assert.equal(paid.amount, claim.amount);
  assert.throws(() => ledger.claim({ ...claim, amount: 2n }), /replay/);
  assert.throws(() => ledger.claim({ ...claim, amount: available, id: 'c2' }), /insufficient/);
  ledger.claim({ ...claim, amount: available - 1n, id: 'c2' });
  const log = ledger.journal();
  const checkpoint = ledger.checkpoint();
  const recovered = EarnLedger.replay(log, checkpoint);
  assert.deepEqual(recovered.report(start), ledger.report(start));
  assert.equal(recovered.balance(wallet, '10X'), 0n);
  assert.throws(() => recovered.claim({ ...claim, id: 'c3' }), /insufficient/);
  assert.throws(() => EarnLedger.replay(log.slice(0, -1), checkpoint), /Incomplete/);
  assert.throws(() => EarnLedger.replay(log, { ...checkpoint, head: 'wrong' }), /head/);
  log[0].body.threshold = 80;
  assert.throws(() => EarnLedger.replay(log, checkpoint), /mismatch/);
});
