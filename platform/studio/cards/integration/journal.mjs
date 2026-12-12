// Offline adapter over the existing trusted-observation journal. A private
// Card projection supplies preflight reads. Only the journal posts rewards.
import { fields, id, integer, list, requireInput as check } from '../../access/validation.mjs';
import { requireTime } from '../../economics.mjs';
import { decodeEvent } from '../../rewards/book.mjs';
import { openCombinedJournal } from '../../rewards/journal.mjs';
import { CardLedger } from '../cards.mjs';
import { commitCardDraw } from '../verified-draw.mjs';

function validate({ kind, event, committedAt }) {
  requireTime(committedAt);
  check(kind === 'mint' || kind === 'upgrade', 'Expected a mint or paired upgrade');
  if (kind === 'mint') {
    fields(event, ['eventId', 'id', 'assetId', 'owner', 'paidLamports'], ['minter']);
  } else {
    fields(event, ['eventId', 'owner', 'primary', 'secondary', 'primaryVersion',
      'secondaryVersion', 'paidUsd'], ['rerollArtwork']);
    if (Object.hasOwn(event, 'rerollArtwork'))
      check(typeof event.rerollArtwork === 'boolean', 'Invalid artwork option');
  }
  for (const key of ['eventId', 'id', 'assetId', 'minter', 'owner', 'primary', 'secondary'])
    if (Object.hasOwn(event, key)) id(event[key]);
}

export function openDrawJournal(db, options) {
  const journal = openCombinedJournal(db, options);
  const cards = new CardLedger();
  const tail = db.prepare('SELECT seq,request FROM studio_rewards WHERE seq>? ORDER BY seq');
  const seen = db.prepare('SELECT 1 FROM studio_rewards WHERE event_id=?');
  const pending = new Map();
  let through = 0, lastAt = 0, lastSlot = 0, lastOrder = 0;

  // Read only rows accepted by the journal, including its verified recovery
  // prefix. No speculative writes or second database for Card state.
  function refresh() {
    const { count } = journal.checkpoint();
    if (through === count) return;
    for (const row of tail.iterate(through)) {
      const event = JSON.parse(row.request);
      if (['open', 'launch', 'mint', 'upgrade', 'transfer'].includes(event.kind))
        cards[event.kind](decodeEvent(event));
      lastAt = event.kind === 'earn' ? event.body.at : event.at;
      lastSlot = event.slot;
      lastOrder = event.order;
      through = row.seq;
    }
    check(through === count, 'Card projection incomplete');
  }

  function append(events) {
    const batch = structuredClone(list(events, 1000));
    for (const e of batch) {
      check(e.kind !== 'mint' && e.kind !== 'upgrade', 'A verified Card draw is required');
      check(!pending.has(e.eventId), 'Conflicting pending draw');
    }
    return journal.append(batch);
  }

  function commit(input) {
    const request = structuredClone(input);
    fields(request, ['kind', 'event', 'committedAt'], ['traitChoices']);
    validate(request);
    const { kind, event, committedAt } = request;
    refresh();
    check(committedAt >= lastAt, 'Backdated commitment');
    check(!seen.get(event.eventId), 'Event already recorded');

    // Capture the proof-bound event privately. The original CardLedger
    // validators run again at reveal, after the asynchronous BLS check.
    const inventory = kind === 'mint' ? cards.collection(event.id).minted : null;
    const draw = commitCardDraw({
      checkMint: e => cards.checkMint(e),
      checkUpgrade: e => cards.checkUpgrade(e),
      collection: key => cards.collection(key),
      mint: e => e, upgrade: e => e,
    }, request);
    const { requestDigest, targetRound } = draw;
    const prior = pending.get(event.eventId);
    if (prior) {
      check(prior.requestDigest === requestDigest, 'Conflicting pending draw');
      return prior;
    }

    let accepted;
    const handle = Object.freeze({
      requestDigest, targetRound,
      async settle(proof, observation) {
        const cut = structuredClone(observation);
        fields(cut, ['at', 'slot', 'order']);
        const { at, slot, order } = cut;
        requireTime(at);
        integer(slot, 1);
        integer(order);
        function checkCut() {
          refresh();
          if (accepted) {
            check(at === accepted.at && slot === accepted.slot && order === accepted.order,
              'Conflicting reveal order or time');
          } else {
            check(at >= lastAt && (slot > lastSlot || (slot === lastSlot && order > lastOrder)),
              'Stale reveal');
          }
        }
        checkCut();
        const { proofId, result } = await draw.settle(structuredClone(proof), at);
        check(result.at === at, 'Conflicting reveal time');
        checkCut();
        if (accepted) return accepted;
        if (kind === 'mint') {
          check(cards.collection(event.id).minted === inventory, 'Inventory changed');
          cards.checkMint(result);
        } else cards.checkUpgrade(result);
        const { receipts, head } = journal.append([{ ...result, kind, slot, order }]);
        pending.delete(event.eventId);
        accepted = Object.freeze({ requestDigest, targetRound, proofId, at, slot, order,
          receipt: receipts[0], head, executable: false });
        return accepted;
      },
    });
    pending.set(event.eventId, handle);
    return handle;
  }

  return Object.freeze({
    append, commit, checkpoint: journal.checkpoint,
    get latestIndex() { return journal.latestIndex; },
    collection(key) { refresh(); return cards.collection(key); },
    mintCount(key, minter) { refresh(); return cards.mintCount(key, minter); },
    card: journal.card, ownedCards: journal.ownedCards, cardBalance: journal.cardBalance,
    audit: journal.audit, stakeBalance: journal.stakeBalance, earnBalance: journal.earnBalance,
    report: journal.report, jobs: journal.jobs, rewardVault: journal.rewardVault,
  });
}
