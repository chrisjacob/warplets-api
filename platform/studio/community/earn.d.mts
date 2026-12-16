export const DAY: number;
export const WEEK: number;
export function dayStart(at: number): number;
export function weekStart(at: number): number;
export function releaseBudget(week: number, interval: {reserve: string; from: number; to: number}): string;

export interface Rules {
  quality: number;
  rankingInfluence: number;
  winners: number;
  pointsFloor: number;
  weights: readonly number[];
  viewers: number;
  hours: number;
  expiryDays: number;
  version: string;
  model: string;
  likesCurve: string;
  rateSampleFloor: number;
  tie: string;
  rounding: string;
}
export type Cohort = Readonly<{week: number; frozenAt: number; rules: Readonly<Rules>}>;
export function freezeCohort(week: number, rules?: Partial<Rules>, frozenAt?: number): Cohort;

export type Observation = string | {
  creatorId: string;
  at: number;
  revision?: number;
  eligible?: boolean;
  signedIn?: boolean;
  manipulated?: boolean;
  meaningful?: boolean;
  removedAt?: number;
};
export interface Quality {relevance: number; originality: number; value: number}
export interface Candidate {
  id: string;
  creatorId: string;
  submittedAt: number;
  revision?: number;
  model?: string;
  level?: number;
  ai?: Quality | null;
  views?: readonly Observation[];
  likes?: readonly Observation[];
  responses?: readonly Observation[];
  excluded?: readonly string[];
  invalid?: boolean;
  deleted?: boolean;
}
export interface Score extends Quality {
  ai: number;
  viewers: number;
  sampleLikes: number;
  eligibleLikes: number;
  likes: number;
  rate: number;
  responses: number;
  raw: number;
  level: number;
  rankScore: number;
  points: number;
  eligible: boolean;
  reason: string;
  mature: boolean;
  provisional: boolean;
  closesAt: number;
}
export interface Placing {
  creatorId: string;
  rank: number;
  rankScore: number;
  raw: number;
  rankPostId: string;
  pointsPostId: string;
  points: number;
  pointsRaw: number;
  level: number;
  provisional: boolean;
  inTop: boolean;
}
export function scorePost(post: Candidate, now: number, rules?: Partial<Rules>): Score;
export function leaderboard(posts: readonly Candidate[], now: number,
  options?: {week?: number; day?: number; rules?: Partial<Rules>}): Placing[];

export interface Settlement {
  id: string;
  week: number;
  cohort: Cohort;
  settledAt: number;
  deadline: number;
  integrityChecked: true;
  audit: readonly (Score & {id: string; creatorId: string; revision: number; submittedAt: number})[];
  points: number;
  denominator: number;
  winners: readonly Placing[];
  tokens: readonly {token: string; budget: string; awarded: string; burn: string}[];
  awards: readonly {creatorId: string; token: string; units: string}[];
}
export function settle(posts: readonly Candidate[], week: number, budgets: Record<string, string>,
  now: number, options: {integrityChecked: true; cohort?: Cohort; rules?: Partial<Rules>}): Settlement;
export function verifySettlement(receipt: Settlement): true;
