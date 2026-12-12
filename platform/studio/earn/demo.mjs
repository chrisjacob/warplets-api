import { pathToFileURL } from 'node:url';
import { DAY } from '../economics.mjs';
import { EarnLedger } from './cohort.mjs';
import { start, qaAt, settleAt, fixtureWeek, submission, stake, reviewPlan, evaluation } from './fixtures.mjs';

export function earnDemo() {
  const ledger = new EarnLedger();
  ledger.open(fixtureWeek());
  const entries = [submission(1), submission(2, { level: 5 })];
  const receipts = entries.map(entry => ledger.submit(entry));
  ledger.activate({ id: 'EXAMPLE', at: start + 5 * DAY });
  const plan = reviewPlan(receipts);
  const results = ledger.jobs(plan).map(job => evaluation(job));
  const { reviewDigest } = ledger.review({ ...plan, results });
  ledger.approve({ id: 'qa-1', at: qaAt, operator: 'qa', start, reviewDigest });
  ledger.settle({ start, at: settleAt, reviewDigest,
    proofs: entries.map(entry => stake(settleAt, entry.wallet)) });
  return ledger.explainedReport(start);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(earnDemo(), null, 2));
}
