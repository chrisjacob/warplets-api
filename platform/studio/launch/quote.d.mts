export type LaunchSchedule = 'target' | 'sdk' | 'nine-second' | 'exact-finish';
export const schedules: ReadonlyArray<LaunchSchedule>;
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
  nextStepSeconds: number | null;
  feeLamports: bigint;
  netLamports: bigint;
  expectedUnits: bigint;
  minimumUnits: bigint;
  marketFdvLamports: bigint;
  entryFdvLamports: bigint;
  impactPercent: number;
}>;
export function launchRate(second?:number,schedule?:LaunchSchedule):
  Pick<PreviewBuy,'feeNumerator'|'feeDenominator'|'feePercent'|'remainingSeconds'|'nextStepSeconds'>;
export function entryFdv(spendLamports:bigint,expectedUnits:bigint):bigint;
export function previewBuy(input: PreviewInput): PreviewBuy;
