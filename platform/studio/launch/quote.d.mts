export type LaunchSchedule = 'target' | 'sdk';
export interface PreviewInput {
  spendLamports: bigint;
  quoteReserveLamports: bigint;
  tokenReserveUnits?: bigint;
  elapsedSeconds?: number;
  slippageBps?: number;
  schedule?: LaunchSchedule;
}
export type PreviewBuy = Readonly<Required<PreviewInput> & {
  executable: false;
  feePercent: number;
  effectiveFeePercent: number;
  feeNumerator: bigint;
  feeDenominator: bigint;
  remainingSeconds: number;
  feeLamports: bigint;
  netLamports: bigint;
  expectedUnits: bigint;
  minimumUnits: bigint;
  marketFdvLamports: bigint;
  entryFdvLamports: bigint;
  impactPercent: number;
}>;
export function previewBuy(input: PreviewInput): PreviewBuy;
