export type MarketStatus = 'fresh' | 'stale' | 'unavailable';
export type MarketDisplay = {
  status: MarketStatus;
  observedAt: number | null;
  minted: number | null;
  listed: number | null;
  floorSol: string | null;
  links: { label: string; href: string }[];
  asset: { level: number; ownerLabel: string; askSol: string | null } | null;
  executable: false;
};
export function marketExample(status: MarketStatus): MarketDisplay;
