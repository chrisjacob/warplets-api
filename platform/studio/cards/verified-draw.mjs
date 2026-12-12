// Optional offline experiment. Install the existing platform/beacon lockfile.
// Publication, paid commitment and irreversible ordering must eventually be
// enforced outside this process. No trusted timestamps or fund custody here.
import { verifyPinnedBeacon } from '../../beacon/portable.mjs';
import { createNobleBeaconVerifier } from '../../beacon/noble-verifier.mjs';
import { canonicalJson, utf8 } from '../../security/canonical.mjs';
import { createNodeCrypto, sha256Sync } from '../../security/node-crypto.mjs';
import { CHAIN, futureRound, roundTime } from '../../randomness/request-plan.mjs';
import { uniformDraw } from '../../randomness/portable-draw.mjs';
import { traitFields, validateTraitChoices, pickTrait } from '../../randomness/draw-protocol.mjs';
import { SUPPLY, LEVEL_QUOTAS } from './cards.mjs';
import { checkId } from '../../domain/collections/policy.mjs';
import { requireTime } from '../economics.mjs';

const crypto = createNodeCrypto();
const hash = value => sha256Sync(utf8(canonicalJson(value)));

// Specify the admissible form explicitly. No ticket, recipient, proof, or
// trait result can be substituted by the caller at reveal time.
export function commitCardDraw(ledger, { kind, event, committedAt, traitChoices }) {
  if (!Number.isSafeInteger(committedAt) || !Number.isSafeInteger(committedAt * 1000)
    || !['mint', 'upgrade'].includes(kind) || 'draw' in event || 'at' in event) throw Error('Invalid request');
  const targetRound = futureRound(committedAt * 1000);
  const earliestReveal = requireTime(roundTime(targetRound) / 1000);
  const { eventId, owner, minter = owner, rerollArtwork = false } = event;
  const minting = kind === 'mint';
  checkId(eventId);
  const body = minting
    ? { id: event.id, assetId: event.assetId, minter, paidLamports: event.paidLamports }
    : { primary: event.primary, secondary: event.secondary, primaryVersion: event.primaryVersion,
      secondaryVersion: event.secondaryVersion, rerollArtwork, paidUsd: event.paidUsd };
  const operation = { eventId, owner, ...body };
  const amountKey = minting ? 'paidLamports' : 'paidUsd';
  const intent = { ...operation, at: committedAt };
  if (minting) ledger.checkMint(intent);
  const collectionId = minting ? body.id : ledger.checkUpgrade(intent)[0].collectionId;
  const collection = ledger.collection(collectionId);
  const traits = minting || body.rerollArtwork ? validateTraitChoices(traitChoices) : null;
  // The Card ledger checks each revealed attribute with checkId. Reject the
  // entire catalog before commitment if even one possible result would fail.
  if (traits) {
    for (const field of traitFields) for (const option of traits[field]) checkId(option.name);
  }
  const remaining = minting ? collection.remaining : LEVEL_QUOTAS;
  const requestDigest = hash([
    '10x.studio.draw.v1', CHAIN, targetRound, committedAt, collectionId, kind,
    { ...operation, [amountKey]: String(operation[amountKey]) }, traits, remaining,
  ]);
  let receipt;
  return Object.freeze({
    targetRound, requestDigest,
    async settle(proof, at) {
      if (requireTime(at) < earliestReveal) throw Error('Round unavailable');
      const randomness = await verifyPinnedBeacon(proof, targetRound, crypto, createNobleBeaconVerifier());
      const proofId = hash([requestDigest, randomness]);
      const size = minting ? SUPPLY - collection.minted : SUPPLY;
      const draw = { proofId, ticket: await uniformDraw(proofId, kind + '-level', size, crypto) };
      if (traits) {
        draw.attributes = {};
        for (const field of traitFields) {
          const choices = traits[field];
          const total = choices.reduce((sum, item) => sum + item.weight, 0);
          draw.attributes[field] = pickTrait(choices, await uniformDraw(proofId, field, total, crypto));
        }
      }
      if (receipt) return receipt;
      if (minting && ledger.collection(collectionId).minted !== collection.minted) throw Error('Inventory changed');
      const result = ledger[kind]({ ...operation, at, draw });
      receipt = Object.freeze({ proofId, result });
      return receipt;
    },
  });
}
