// Private offline recovery for one Card payout token. A trusted caller owns
// the SQLite handle and supplies the last independently retained checkpoint.
import { transaction } from '../../../../storage/database.mjs';
import { canonicalJson } from '../../../../security/canonical.mjs';
import { fields, integer, list, requireInput as check } from '../../../access/validation.mjs';
import { requireAmount } from '../../../economics.mjs';
import { encodeEvent, decodeEvent } from '../../../rewards/book.mjs';
import { RosterLedger } from './ledger.mjs';

function amounts(event, convert) {
  const row = structuredClone(event);
  const change = (record, names) => {
    for (const k of names) record[k] = convert(record[k]);
  };
  if (row.kind === 'fund') change(row, ['total', 'balance', 'claimed']);
  if (row.kind === 'claim') {
    change(row, ['amount']);
    change(row.proof, ['amount']);
    for (const state of [row.before, row.after]) change(state, ['claim', 'distributionPaid', 'vault', 'wallet']);
  }
  return row;
}

const funding = row => ['cut', 'fund', 'claim'].includes(row.kind);
function encode(row) {
  const encoded = funding(row) ? amounts(row, v => String(requireAmount(v))) : encodeEvent(row);
  const wire = canonicalJson(encoded);
  check(Buffer.byteLength(wire) <= 65536, 'Oversized roster entry');
  return wire;
}
function decode(wire) {
  check(Buffer.byteLength(wire) <= 65536, 'Oversized roster entry');
  const row = JSON.parse(wire);
  const event = funding(row) ? amounts(row, v => {
    check(typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/.test(v), 'Invalid roster amount');
    return BigInt(v);
  }) : decodeEvent(row);
  check(encode(event) === wire, 'Noncanonical roster entry');
  return event;
}

function prepare(events) {
  let bytes = 0;
  return list(events, 1000).map(row => {
    const wire = encode(row);
    bytes += Buffer.byteLength(wire);
    check(bytes <= 4_194_304, 'Oversized roster batch');
    return { wire, event: decode(wire) };
  });
}

// Recompute every commitment, including the original trees, on reopen.
// An empty check is the only default. Never derive the trust pin from the DB.
// If the last acknowledgement was lost, require the exact independently
// checked rows since the old pin. Reopening never adds observations.
export function openRoster(db, config, expected, confirmedSuffix = []) {
  check(!db.isTransaction, 'Cannot nest roster journal');
  const book = new RosterLedger(config);
  const initial = book.checkpoint();
  if (expected === undefined) expected = initial;
  fields(expected, ['count', 'head']);
  integer(expected.count);
  list(confirmedSuffix, 1000, 0);
  const suffix = confirmedSuffix.length ? prepare(confirmedSuffix) : [];
  transaction(db, () => {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all();
    check(tables.every(t => t.name === 'studio_roster'), 'Use an isolated roster journal');
    db.exec(`CREATE TABLE IF NOT EXISTS studio_roster (
      seq INTEGER PRIMARY KEY CHECK (seq>0), slot INTEGER NOT NULL, position INTEGER NOT NULL,
      request TEXT NOT NULL, head TEXT NOT NULL UNIQUE, UNIQUE(slot, position)
    ) STRICT`);
    let prefix = initial;
    for (const row of db.prepare('SELECT * FROM studio_roster ORDER BY seq').iterate()) {
      const event = decode(row.request);
      check(row.seq === book.checkpoint().count + 1 && row.slot === event.slot && row.position === event.order,
        'Roster sequence mismatch');
      const checkpoint = book.append(event);
      check(checkpoint.head === row.head, 'Roster entry mismatch');
      if (row.seq <= expected.count) prefix = checkpoint;
      else check(suffix[row.seq - expected.count - 1]?.wire === row.request, 'Unconfirmed rows after checkpoint');
    }
    check(prefix.count === expected.count && prefix.head === expected.head &&
      book.checkpoint().count === expected.count + suffix.length, 'Independent roster checkpoint mismatch');
  });

  const tip = db.prepare('SELECT seq,head FROM studio_roster ORDER BY seq DESC LIMIT 1');
  const previous = db.prepare('SELECT request FROM studio_roster WHERE slot=? AND position=?');
  const insert = db.prepare('INSERT INTO studio_roster VALUES(?,?,?,?,?)');
  let healthy = true;
  function current() {
    check(healthy, 'Reopen after an interrupted roster write');
    const row = tip.get(), checkpoint = book.checkpoint();
    check((row?.seq ?? 0) === checkpoint.count && (row?.head ?? initial.head) === checkpoint.head,
      'Stale roster projection');
    return checkpoint;
  }
  function append(...events) {
    check(!db.isTransaction, 'Cannot nest roster writes');
    const inputs = prepare(events);
    let dirty = false;
    try {
      return transaction(db, () => {
        current();
        for (const { wire, event } of inputs) {
          const prior = previous.get(event.slot, event.order);
          if (prior) {
            check(prior.request === wire, 'Conflicting roster observation');
            continue;
          }
          dirty = true;
          const { count, head } = book.append(event);
          insert.run(count, event.slot, event.order, wire, head);
        }
        return current();
      });
    } catch (error) {
      // An aborted SQL transaction cannot roll back the in-memory projection.
      if (dirty) healthy = false;
      throw error;
    }
  }
  const views = ['preview', 'pending', 'proof', 'counters', 'cardBalance', 'liquid', 'audit'];
  const reads = Object.fromEntries(views.map(name => [name, (...args) => {
    current();
    return book[name](...args);
  }]));
  return Object.freeze({ checkpoint: current, append, ...reads });
}
