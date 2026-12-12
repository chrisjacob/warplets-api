import { RewardBook } from '../rewards/book.mjs';
import { FundedCard } from './funded.mjs';

export const start = 1_800_000_000;
export const first = start + 60;
export const second = start + 120;

// One already revealed 1X Card earns the full Card pool over this short interval.
export function example({ assetId, mint, alice }) {
  const book = new RewardBook();
  const meme = 'fixture';
  const priceLamports = 10_000_000n;
  const attributes = { model: 'Test', backdrop: 'Night', symbol: 'Star' };
  const common = { at: start, order: 0, id: meme };
  book.apply({ ...common, slot: 1, eventId: 'open', kind: 'open', founding: true, opensAt: start, priceLamports });
  book.apply({ ...common, slot: 2, eventId: 'launch', kind: 'launch', successful: true });
  book.apply({ ...common, slot: 3, eventId: 'mint', kind: 'mint', assetId, owner: alice,
    paidLamports: priceLamports, draw: { proofId: '1'.repeat(64), ticket: 0, attributes } });
  const position = new FundedCard(book, { meme, assetId, mint });
  const balance = at => book.cardBalance(meme, assetId, at);
  const a = balance(first).earned;
  const b = balance(second).earned - a;
  const partial = a / 3n;
  return { book, meme, position, balance, a, b, partial, attributes };
}
