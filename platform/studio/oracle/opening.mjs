// One deliberately narrow Pyth Pro v1 Solana spot profile, for local review only.
import {requireTime, SOL} from '../economics.mjs';
import {requireInput as check} from '../access/validation.mjs';
import {decodePythSolUsd} from '../earn/prices.mjs';
import {openingTerms} from '../presale.mjs';
import {pinRegistry} from './registry.mjs';

export const IDENTITY = Object.freeze({symbol:'Crypto.SOL/USD',feedId:6,exponent:-8});
export const LAB_POLICY = Object.freeze({channel:3,maxAgeSeconds:30,maxConfidenceBps:50,minPublishers:5});

function project(payload, opensAt) {
  check(payload.length === 60 && payload.readUInt32LE(0) === 2479346549, 'Invalid standard spot payload.');
  const sent = payload.readBigUInt64LE(4);
  check(payload[12] === LAB_POLICY.channel && sent === BigInt(opensAt)*1_000_000n,
    'Wrong channel or opening timestamp.');
  check(payload[13] === 1 && payload.readUInt32LE(14) === IDENTITY.feedId && payload[18] === 7,
    'Expected one pinned SOL/USD record.');
  let position = 19;
  function take(size) {
    const start = position;
    position += size;
    check(position <= payload.length, 'Truncated property.');
    return start;
  }
  const row = {priceFeedId:IDENTITY.feedId};
  const tags = new Set();
  for (let i=0;i<7;i++) {
    const tag = payload[take(1)];
    check(!tags.has(tag), 'Duplicate property.');
    tags.add(tag);
    switch (tag) {
      case 0: row.price = String(payload.readBigInt64LE(take(8))); break;
      case 3: row.publisherCount = payload.readUInt16LE(take(2)); break;
      case 4: row.exponent = payload.readInt16LE(take(2)); break;
      case 5: {
        const confidence = payload.readBigInt64LE(take(8));
        // The binary option_price representation uses zero to indicate None.
        check(confidence > 0n, 'Missing or negative confidence.');
        row.confidence = String(confidence);
        break;
      }
      case 9:
        check(payload.readInt16LE(take(2)) === 0, 'Current session is not regular.');
        row.marketSession = 'regular';
        break;
      case 12:
        check(payload[take(1)] === 1, 'Missing feed timestamp.');
        row.feedUpdateTimestamp = String(payload.readBigUInt64LE(take(8)));
        break;
      case 13:
        check(payload[take(1)] === 1 && payload.readInt16LE(take(2)) === 0,
          'Last update session is not regular.');
        row.updateMarketSession = 'regular';
        break;
      default: throw Error('Unknown property.');
    }
  }
  check(position === payload.length && row.exponent === IDENTITY.exponent, 'Wrong precision or trailing data.');
  // Reconstruct the decoder input exclusively from authenticated bytes.
  return {type:'streamUpdated',parsed:{timestampUs:String(sent),priceFeeds:[row]}};
}

// Measure the difference if someone were to settle at the rounded display
// rate. Executable terms would still require independently approved inputs.
function thresholdDrift(mantissa,terms) {
  const delta = (field,dollars,up) => {
    const raw = dollars*SOL*100_000_000n;
    const exact = (raw+(up ? mantissa-1n : 0n))/mantissa;
    return terms[field]-exact;
  };
  return Object.freeze({minCommit:delta('minCommit',10n,true),maxCommit:delta('maxCommit',10_000n,false),
    minRaise:delta('minRaise',4_000n,true),maxRaise:delta('maxRaise',40_000n,false)});
}

export function openingReviewer(registry, {registrySha256,opensAt,reviewAt}) {
  const authenticate = pinRegistry(registry, registrySha256, reviewAt);
  check(requireTime(opensAt) <= reviewAt && reviewAt-opensAt <= LAB_POLICY.maxAgeSeconds,
    'Invalid opening review time.');
  return async message => {
    const {payload,...evidence} = await authenticate(message);
    const {maxAgeSeconds,maxConfidenceBps,minPublishers} = LAB_POLICY;
    const decoded = decodePythSolUsd(project(payload,opensAt),{
      feedId:IDENTITY.feedId,at:reviewAt,maxAgeSeconds,maxConfidenceBps,minPublishers,
    });
    const terms = openingTerms(decoded.usdMicrosPerSol,decoded.observedAt,decoded);
    const display = openingTerms(decoded.usdMicrosPerSol,decoded.observedAt);
    return Object.freeze({...decoded,...evidence,opensAt,policy:LAB_POLICY,identity:IDENTITY,
      terms,thresholdDriftLamports:thresholdDrift(decoded.mantissa,display),source:'offline-pyth-pro-fixture'});
  };
}
