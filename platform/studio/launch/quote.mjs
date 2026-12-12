// Browser-safe illustration. This module does not authorize or prepare trades.
import {RESERVES, SUPPLY} from '../economics.mjs';

const U64 = (1n << 64n) - 1n;
const ceil = (n,d) => (n + d - 1n) / d;

function positive(value) {
  return typeof value === 'bigint' && value > 0n && value <= U64;
}

export function previewBuy({
  spendLamports, quoteReserveLamports, tokenReserveUnits = RESERVES.liquidity,
  elapsedSeconds = 90, slippageBps = 100, schedule = 'target',
}) {
  if (!positive(spendLamports) || !positive(quoteReserveLamports) ||
      spendLamports + quoteReserveLamports > U64 ||
      !positive(tokenReserveUnits) || tokenReserveUnits > SUPPLY) {
    throw RangeError('Invalid spend or reserves');
  }
  if (!Number.isSafeInteger(elapsedSeconds) || elapsedSeconds < 0 ||
      !Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps >= 10_000 ||
      !['target', 'sdk'].includes(schedule)) {
    throw RangeError('Invalid launch time, slippage or schedule');
  }
  const second = BigInt(Math.min(elapsedSeconds, 90));
  // Exact target rate (8100 - 89t) / 9000. The SDK truncates the reduction
  // factor first, leaving 1.000008% after 90 steps. Never compare rounded UI rates.
  const feeNumerator = schedule === 'target' ? 8100n - 89n * second : 900_000_000n - 9_888_888n * second;
  const feeDenominator = schedule === 'target' ? 9000n : 1_000_000_000n;
  const feeLamports = ceil(spendLamports * feeNumerator, feeDenominator);
  const netLamports = spendLamports - feeLamports;
  const idealNumerator = tokenReserveUnits * netLamports;
  const expectedUnits = idealNumerator / (quoteReserveLamports + netLamports);
  if (expectedUnits === 0n) throw RangeError('Spend too small for a positive output');
  const minimumUnits = ceil(expectedUnits * BigInt(10_000 - slippageBps), 10_000n);
  // Output shortfall relative to the pre-trade spot quote on the net amount.
  // Only presentation fields are converted to Number. The two FDVs are in lamports.
  const shortfall = idealNumerator - expectedUnits * quoteReserveLamports;
  return Object.freeze({
    executable:false, schedule, spendLamports, quoteReserveLamports, tokenReserveUnits,
    elapsedSeconds, remainingSeconds:Math.max(0, 90 - elapsedSeconds), slippageBps,
    feeNumerator, feeDenominator, feePercent:Number(feeNumerator * 100n) / Number(feeDenominator),
    // Round display upwards. The ceiling check uses the exact lamport ratio.
    effectiveFeePercent:Number(ceil(feeLamports * 100_000_000n,spendLamports)) / 1_000_000,
    feeLamports, netLamports, expectedUnits, minimumUnits,
    marketFdvLamports:ceil(SUPPLY * quoteReserveLamports, tokenReserveUnits),
    entryFdvLamports:ceil(SUPPLY * spendLamports, expectedUnits),
    impactPercent:Number(ceil(shortfall * 100_000_000n, idealNumerator)) / 1_000_000,
  });
}
