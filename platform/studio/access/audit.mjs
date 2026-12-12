import { DatabaseSync } from 'node:sqlite';
import { canonicalJson } from '../../security/canonical.mjs';
import { applyWhitelist, initWhitelist } from './whitelist.mjs';
import { digest, id, requireInput } from './validation.mjs';

// Explicit private, local diagnosis only. Compare all derived state for one
// launch with a clean replay. A journal hash cannot authenticate its operator.
export function auditWhitelist(db, launchId) {
  id(launchId);
  requireInput(!db.isTransaction, 'Audit requires a fresh read transaction.');
  const replay = new DatabaseSync(':memory:');
  try {
    initWhitelist(replay);
    db.exec('BEGIN');
    let head;
    const journal = db.prepare(`SELECT * FROM studio_access_batches
      WHERE launch_id=? ORDER BY version`).iterate(launchId);
    for (const batch of journal) {
      const command = JSON.parse(batch.command);
      requireInput(command.launchId === launchId && command.requestId === batch.request_id &&
        command.expectedVersion === batch.version - 1 &&
        digest(['10x.studio.access.v1', command]) === batch.digest, 'Journal mismatch.');
      head = applyWhitelist(replay, command);
      requireInput(canonicalJson(head) === batch.receipt, 'Receipt mismatch.');
    }
    requireInput(head, 'No journal for this launch.');
    for (const [table, key] of [['wallets', 'wallet'], ['ranks', 'rank'], ['cards', 'asset']]) {
      const sql = `SELECT * FROM studio_access_${table} WHERE launch_id=? ORDER BY ${key}`;
      const expected = replay.prepare(sql).iterate(launchId);
      for (const row of db.prepare(sql).iterate(launchId)) {
        const next = expected.next();
        requireInput(!next.done && canonicalJson(row) === canonicalJson(next.value), 'Projection mismatch.');
      }
      requireInput(expected.next().done, 'Missing projection rows.');
    }
    return head;
  } finally {
    replay.close();
    if (db.isTransaction) db.exec('ROLLBACK');
  }
}
