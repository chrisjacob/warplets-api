import type { Settlement } from './earn.mjs';

export interface Award {
  id: string;
  settlement: string;
  week: number;
  creatorId: string;
  token: string;
  units: string;
  settledAt: number;
  originalDeadline: number;
  deadline: number;
  incidents: string[];
  status: 'unclaimed' | 'pending' | 'claimed' | 'expired';
  wallet: string | null;
  attempt: string | null;
  revision: number;
}
export interface Outage {
  id: string;
  from: number;
  to: number;
  token?: string | null;
  verified: true;
  platformWide: true;
}
export interface Batch {
  ids: string[];
  lines: Award[];
  totals: Record<string, string>;
  networkFee: string;
  accountFunding: string;
  newAccounts: string[];
}
export interface Pricing {
  maxLines: number;
  maxTokens: number;
  networkFee: string;
  accountFunding: string;
  existingAccounts: string[];
}
export interface Quote {
  network: 'simulation';
  creatorId: string;
  wallet: string;
  quotedAt: number;
  validUntil: number;
  pricing: Pricing;
  batches: Batch[];
  totals: Record<string, string>;
  networkFee: string;
  accountFunding: string;
}
export interface Attempt {
  id: string;
  creatorId: string;
  wallet: string;
  verifiedAt: number;
  recoveredAt: number | null;
  quotedAt: number;
  startedAt: number;
  status: 'pending' | 'confirmed' | 'failed';
  finishedAt?: number;
  pricing: Pricing;
  batch: Batch;
}
export interface Ledger {
  format: 'community.claims.1';
  network: 'simulation';
  settlements: Settlement[];
  awards: Award[];
  outages: Outage[];
  attempts: Attempt[];
  accounts: string[];
  treasury: {awardId: string; at: number; token: string; units: string}[];
  events: {kind: string; ref?: string; at?: number}[];
}

export function createLedger(): Ledger;
export function addSettlement(ledger: Ledger, receipt: Settlement): boolean;
export function reportOutage(ledger: Ledger, incident: Outage): boolean;
export function quoteClaims(ledger: Ledger, request: {
  creatorId: string; wallet: string; ids: string[]; now: number
} & Partial<Pricing>): Quote;
export function startBatch(ledger: Ledger, quote: Quote, index: number, approval: {
  creatorId: string; wallet: string; now: number; verifiedAt: number; approved: boolean; recoveredAt?: number | null
}): Attempt;
export function finishBatch(ledger: Ledger, id: string, outcome: 'confirmed' | 'failed', at: number): boolean;
export function expireAwards(ledger: Ledger, now: number): number;
export function claimNotices(ledger: Ledger, creatorId: string, now: number): {
  id: string; originalDeadline: number; deadline: number; incidents: string[]; expiringSoon: boolean
}[];
export function auditLedger(ledger: Ledger): {
  token: string; budget: string; burn: string; claimed: string; pending: string; unclaimed: string; treasury: string
}[];
