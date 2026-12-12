import { Sale } from '../sale.mjs';
import { DAY, RESERVES, SOL } from '../economics.mjs';

export const close = 1_800_000_000;
export const launch = close + 3 * DAY + 17;
const opensAt = close - 2 * DAY;
export const saleId = 'vesting';

export function example(wallets, activate = true) {
  const sale = new Sale({ saleId, opensAt, observedAt: opensAt, usdMicrosPerSol: 100_000_000n });
  wallets.forEach((wallet, i) => sale.observe({
    saleId, kind: 'deposit', eventId: 'deposit' + i, at: opensAt, wallet,
    amount: i === 0 ? 2n * SOL : 975_000_000n,
  }, () => true));
  sale.observe({ saleId, kind: 'close', eventId: 'close', at: close }, () => true);
  if (activate) sale.observe({ saleId, kind: 'activate', eventId: 'activation', at: launch,
    lpQuote: sale.demand().accepted, lpTokens: RESERVES.liquidity, finalized: true,
    authoritiesRevoked: true, permanentlyLocked: true });
  return sale;
}
