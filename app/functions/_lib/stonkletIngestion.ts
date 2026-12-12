import {
  STONKLETS_CATALOG,
  emptyMarketMetrics,
  type FlapDemoLifecycle,
  type FlapDemoToken,
  type MarketDataStatus,
  type MarketMetrics,
  type StonkletDemoMarketState,
} from "../../shared/stonkletsCatalog.js";
import {
  normalizePriceSeries,
  loadStockMetricsBatch,
  periodChangeFromChart,
  type ChartPoint,
  type StonkletChartResult,
} from "./stonkletMarket.js";
import {
  DEFAULT_STONKLET_CHANGE_RANGE,
  stonkletRangeCacheSeconds,
  type StonkletChangeRange,
} from "../../shared/stonkletsTime.js";
import { ingestCmcMarketIfDue, loadCmcMarket, mergeCmcMetrics, type CmcIngestResult, type StonkletCmcEnv } from "./stonkletCmc.js";
import { loadLocalStonkletHistory, mergeStonkletHistoryPoints, persistStonkletHistory } from "./stonkletHistory.js";
import { claimStonkletWork, releaseStonkletWork } from "./stonkletWorkLease.js";
import { stonkletMarketRefreshPaused } from "./stonkletRefreshControl.js";

const FLAP_PORTAL = "0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0";
const GET_TOKEN_V8_SAFE_SELECTOR = "0x62fafcca";
const WBNB = "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c";
const DEFAULT_BNB_RPC_URLS = [
  "https://bsc-dataseed.bnbchain.org",
  "https://bsc-dataseed1.bnbchain.org",
] as const;
const DEXPAPRIKA_BASE = "https://api.dexpaprika.com/networks/bsc";
const GECKOTERMINAL_BASE = "https://api.geckoterminal.com/api/v2/networks/bsc";
const FRESH_MS = 5 * 60_000;
// Leave time for the minute-based cron tick and provider requests to complete.
const REFRESH_AHEAD_MS = 2 * 60_000;
const STALE_MS = 60 * 60_000;
const KV_KEY = "stonklets:demo-market:v2";
const PROVIDER_HEADERS = { accept: "application/json", "user-agent": "10X-Stonklets/1.0 (+https://stonklet.10x.meme)" };

export interface StonkletMarketIngestEnv extends StonkletCmcEnv {
  WARPLETS: D1Database;
  WARPLETS_KV?: KVNamespace;
  BNB_RPC_URL?: string;
  STONKLETS_MARKET_INGEST_ENABLED?: string;
  STONKLETS_MARKET_INGEST_INTERVAL_MINUTES?: string;
}

export interface FlapTokenState {
  status: number;
  reserve: bigint;
  circulatingSupply: bigint;
  price: bigint;
  quoteTokenAddress: string;
  poolAddress: string;
  progress: number;
}

export interface StonkletDemoSnapshot {
  pairId: string;
  contractAddress: string;
  metrics: MarketMetrics;
  state: StonkletDemoMarketState;
  chart: ChartPoint[];
}

interface SnapshotRow {
  pair_id: string;
  contract_address: string;
  metrics_json: string;
  state_json: string;
  chart_json: string;
  updated_at: string;
}

interface CachedSnapshots {
  storedAt: number;
  snapshots: StonkletDemoSnapshot[];
}

interface CachedRangeChart {
  storedAt: number;
  value: StonkletChartResult;
}

function matchesCatalog(pairId: string, address: string): boolean {
  return STONKLETS_CATALOG.find(entry => entry.id === pairId)?.demoToken?.contractAddress.toLowerCase() === address.toLowerCase();
}
function historyKey(pairId: string, address: string): string {
  return STONKLETS_CATALOG.find(entry => entry.id === pairId)?.stonklet.contractAddress ? `${pairId}:${address.toLowerCase()}` : pairId;
}

function finiteNumber(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function safeJson<T>(value: string): T | null {
  try { return JSON.parse(value) as T; } catch { return null; }
}

function addressWord(word: string): string {
  return `0x${word.slice(-40)}`.toLowerCase();
}

function uintWord(word: string): bigint {
  return BigInt(`0x${word}`);
}

export function decodeFlapTokenState(data: string): FlapTokenState | null {
  const hex = data.startsWith("0x") ? data.slice(2) : data;
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length < 18 * 64) return null;
  const words = Array.from({ length: 18 }, (_, index) => hex.slice(index * 64, (index + 1) * 64));
  try {
    return {
      status: Number(uintWord(words[0]!)),
      reserve: uintWord(words[1]!),
      circulatingSupply: uintWord(words[2]!),
      price: uintWord(words[3]!),
      quoteTokenAddress: addressWord(words[9]!),
      poolAddress: addressWord(words[14]!),
      progress: Math.max(0, Math.min(100, Number(uintWord(words[15]!)) / 1e16)),
    };
  } catch {
    return null;
  }
}

function encodeGetTokenCall(address: string): string {
  const normalized = address.toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{40}$/.test(normalized)) throw new Error("Invalid demo token address");
  return `${GET_TOKEN_V8_SAFE_SELECTOR}${normalized.padStart(64, "0")}`;
}

function lifecycleForStatus(status: number): FlapDemoLifecycle | null {
  if (status === 4) return "migrated";
  if (status === 1) return "bonding";
  return null;
}

async function fetchJson(url: string, init?: RequestInit, cacheTtl = 300): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { ...PROVIDER_HEADERS, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(8_000),
    cf: { cacheEverything: true, cacheTtl },
  } as RequestInit);
  if (!response.ok) throw new Error(`Upstream returned ${response.status}`);
  return response.json();
}

export async function fetchFlapStates(tokens: readonly FlapDemoToken[], env: StonkletMarketIngestEnv): Promise<Map<string, FlapTokenState>> {
  tokens = [...new Map(tokens.map((token) => [token.contractAddress.toLowerCase(), token])).values()];
  const configured = env.BNB_RPC_URL?.trim();
  const rpcUrls = [configured, ...DEFAULT_BNB_RPC_URLS].filter((value): value is string => Boolean(value && /^https:\/\//i.test(value)));
  const body = tokens.map((token, index) => ({
    jsonrpc: "2.0",
    id: index + 1,
    method: "eth_call",
    params: [{ to: FLAP_PORTAL, data: encodeGetTokenCall(token.contractAddress) }, "latest"],
  }));
  let lastError = "unreachable";
  for (const url of rpcUrls) {
    try {
      const payload = await fetchJson(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!Array.isArray(payload)) throw new Error("Malformed BNB RPC batch response");
      const byId = new Map(payload.flatMap((item) => item && typeof item === "object"
        ? [[Number((item as { id?: unknown }).id), item as { result?: unknown; error?: { message?: unknown } }] as const]
        : []));
      const states = new Map<string, FlapTokenState>();
      tokens.forEach((token, index) => {
        const result = byId.get(index + 1)?.result;
        const decoded = typeof result === "string" ? decodeFlapTokenState(result) : null;
        if (decoded) states.set(token.contractAddress.toLowerCase(), decoded);
      });
      if (states.size !== tokens.length) throw new Error("Incomplete BNB RPC batch response");
      return states;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`Flap state RPC ${lastError}`);
}

export function normalizeDexPaprikaToken(payload: unknown, updatedAt: string, status: "live" | "stale" = "live"): MarketMetrics {
  const root = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const summary = root.summary && typeof root.summary === "object" ? root.summary as Record<string, unknown> : {};
  const period = (key: string) => summary[key] && typeof summary[key] === "object" ? summary[key] as Record<string, unknown> : {};
  return {
    ...emptyMarketMetrics(),
    price: finiteNumber(summary.price_usd),
    marketCap: finiteNumber(summary.fdv),
    volume24h: finiteNumber(period("24h").volume_usd),
    liquidity: finiteNumber(summary.liquidity_usd),
    change5m: finiteNumber(period("5m").last_price_usd_change),
    change1h: finiteNumber(period("1h").last_price_usd_change),
    change24h: finiteNumber(period("24h").last_price_usd_change),
    updatedAt: typeof root.last_updated === "string" ? root.last_updated : updatedAt,
    status,
  };
}

export function normalizeGeckoTerminalChart(payload: unknown): ChartPoint[] {
  const list = payload && typeof payload === "object"
    ? (((payload as { data?: { attributes?: { ohlcv_list?: unknown } } }).data?.attributes?.ohlcv_list) ?? null)
    : null;
  if (!Array.isArray(list)) return [];
  const prices = list.flatMap((row) => {
    if (!Array.isArray(row)) return [];
    const time = finiteNumber(row[0]);
    const price = finiteNumber(row[4]);
    return time != null && price != null && price > 0 ? [{ time: Math.floor(time), price }] : [];
  }).sort((a, b) => a.time - b.time);
  const baseline = prices[0]?.price;
  if (!baseline || prices.length < 2) return [];
  return prices.map((point) => ({ ...point, value: ((point.price / baseline) - 1) * 100 }));
}

function changeFromChart(points: ChartPoint[], hours: number): number | null {
  if (points.length < 2) return null;
  const current = points.at(-1)!;
  const cutoff = current.time - hours * 3600;
  const baseline = points.find((point) => point.time >= cutoff) ?? points[0];
  return baseline?.price ? ((current.price / baseline.price) - 1) * 100 : null;
}

async function dexPaprikaToken(address: string): Promise<unknown> {
  return fetchJson(`${DEXPAPRIKA_BASE}/tokens/${encodeURIComponent(address.toLowerCase())}`);
}

// Some quote assets (including NUGGET's XAUT0) have no Binance/CMC quote.
// Keep an independent, contract-matched source for transient provider failures.
async function bondingQuote(address: string, now: string): Promise<MarketMetrics | null> {
  try {
    const payload = await fetchJson(`${DEXPAPRIKA_BASE}/tokens/${encodeURIComponent(address)}`, undefined, 60);
    const root = payload as { id?: string } | null;
    const quote = normalizeDexPaprikaToken(payload, now);
    const age = Date.parse(now) - Date.parse(quote.updatedAt ?? "");
    if (root?.id?.toLowerCase() === address && quote.price != null && quote.price > 0
      && age >= -60_000 && age < FRESH_MS) return quote;
    throw new Error("Invalid or expired quote");
  } catch (error) {
    console.warn("stonklets_bonding_quote_fallback", { address, message: error instanceof Error ? error.message : String(error) });
  }
  try {
    const payload = await fetchJson(`${GECKOTERMINAL_BASE}/tokens/${encodeURIComponent(address)}`, undefined, 60) as {
      data?: { attributes?: { address?: string; price_usd?: unknown } };
    };
    const attributes = payload?.data?.attributes;
    const price = finiteNumber(attributes?.price_usd);
    if (attributes?.address?.toLowerCase() !== address || price == null || price <= 0) throw new Error("Invalid quote");
    // This endpoint supplies a current quote without a trade timestamp.
    return { ...emptyMarketMetrics(), price, updatedAt: now, status: "live" };
  } catch (error) {
    console.warn("stonklets_bonding_quote_failed", { address, message: error instanceof Error ? error.message : String(error) });
    return null;
  }
}

export function geckoRangeConfig(range: StonkletChangeRange): { timeframe: "minute" | "hour" | "day"; aggregate: number; limit: number } {
  if (range === "1h") return { timeframe: "minute", aggregate: 1, limit: 61 };
  if (range === "24h") return { timeframe: "minute", aggregate: 5, limit: 289 };
  if (range === "7d") return { timeframe: "hour", aggregate: 1, limit: 169 };
  if (range === "30d") return { timeframe: "hour", aggregate: 4, limit: 181 };
  if (range === "60d") return { timeframe: "hour", aggregate: 4, limit: 361 };
  if (range === "90d") return { timeframe: "hour", aggregate: 12, limit: 181 };
  return { timeframe: "day", aggregate: 1, limit: 1000 };
}

async function geckoChart(token: FlapDemoToken, range: StonkletChangeRange = DEFAULT_STONKLET_CHANGE_RANGE): Promise<ChartPoint[]> {
  if (!token.poolAddress || !token.chartTokenSide) return [];
  const config = geckoRangeConfig(range);
  const payload = await fetchJson(
    `${GECKOTERMINAL_BASE}/pools/${encodeURIComponent(token.poolAddress.toLowerCase())}/ohlcv/${config.timeframe}?aggregate=${config.aggregate}&limit=${config.limit}&currency=usd&token=${token.chartTokenSide}`,
    { headers: { accept: "application/json;version=20230203" } },
    stonkletRangeCacheSeconds(range),
  );
  return normalizeGeckoTerminalChart(payload);
}

function staleSnapshots(snapshots: readonly StonkletDemoSnapshot[]): StonkletDemoSnapshot[] {
  return snapshots.map((snapshot) => ({
    ...snapshot,
    metrics: snapshot.metrics.status === "unavailable" ? snapshot.metrics : { ...snapshot.metrics, status: "stale" },
    state: snapshot.state.status === "unavailable" ? snapshot.state : { ...snapshot.state, status: "stale" },
  }));
}

function snapshotAge(snapshot: StonkletDemoSnapshot, now = Date.now()): number {
  const timestamp = Date.parse(snapshot.state.updatedAt ?? snapshot.metrics.updatedAt ?? "");
  return Number.isFinite(timestamp) ? now - timestamp : Number.POSITIVE_INFINITY;
}

function snapshotsDuringRefresh(snapshots: readonly StonkletDemoSnapshot[], now = Date.now()): StonkletDemoSnapshot[] {
  // A delayed token can trigger a batch refresh while other quotes are still
  // fresh. Contention or failure must not mark those healthy quotes as delayed.
  return snapshots.map(snapshot => snapshotAge(snapshot, now) < FRESH_MS
    ? snapshot
    : staleSnapshots([snapshot])[0]!);
}

function allFresh(snapshots: readonly StonkletDemoSnapshot[], now = Date.now(), freshMs = FRESH_MS): boolean {
  const expected = STONKLETS_CATALOG.filter((entry) => entry.demoToken);
  return snapshots.length === expected.length
    && expected.every((entry) => snapshots.some((snapshot) => snapshot.pairId === entry.id && snapshot.contractAddress.toLowerCase() === entry.demoToken!.contractAddress.toLowerCase()))
    && snapshots.every((snapshot) => snapshot.metrics.status !== "stale" && snapshotAge(snapshot, now) < freshMs);
}

async function persistSnapshots(env: StonkletMarketIngestEnv, snapshots: readonly StonkletDemoSnapshot[]): Promise<void> {
  const storedAt = Date.now();
  await env.WARPLETS_KV?.put(KV_KEY, JSON.stringify({ storedAt, snapshots: [...snapshots] } satisfies CachedSnapshots), { expirationTtl: Math.ceil(STALE_MS / 1000) }).catch(() => undefined);
  await Promise.all(snapshots.map((snapshot) => env.WARPLETS.prepare(
    `INSERT INTO stonklet_market_snapshots
      (pair_id, contract_address, metrics_json, state_json, chart_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(pair_id) DO UPDATE SET
       contract_address = excluded.contract_address,
       metrics_json = excluded.metrics_json,
       state_json = excluded.state_json,
       chart_json = excluded.chart_json,
       updated_at = excluded.updated_at`,
  ).bind(
    snapshot.pairId,
    snapshot.contractAddress,
    JSON.stringify(snapshot.metrics),
    JSON.stringify(snapshot.state),
    JSON.stringify(snapshot.chart),
    snapshot.state.updatedAt ?? new Date(storedAt).toISOString(),
  ).run())).catch((error) => {
    console.warn("stonklets_snapshot_d1_write_error", { message: error instanceof Error ? error.message : String(error) });
  });
  await persistStonkletHistory(env.WARPLETS, snapshots.map((snapshot) => ({
    pairId: historyKey(snapshot.pairId, snapshot.contractAddress),
    price: snapshot.metrics.price,
    marketCap: snapshot.metrics.marketCap,
    updatedAt: snapshot.metrics.updatedAt ?? snapshot.state.updatedAt,
  }))).catch((error) => {
    console.warn(JSON.stringify({ message: "stonklets_history_d1_write_error", error: error instanceof Error ? error.message : String(error) }));
  });
}

export async function readStonkletDemoSnapshots(db: D1Database): Promise<StonkletDemoSnapshot[]> {
  const result = await db.prepare(
    "SELECT pair_id, contract_address, metrics_json, state_json, chart_json, updated_at FROM stonklet_market_snapshots ORDER BY pair_id",
  ).all<SnapshotRow>().catch(() => ({ results: [] }));
  return (result.results ?? []).flatMap((row) => {
    const metrics = safeJson<MarketMetrics>(row.metrics_json);
    const state = safeJson<StonkletDemoMarketState>(row.state_json);
    const chart = safeJson<ChartPoint[]>(row.chart_json);
    return metrics && state && Array.isArray(chart) && matchesCatalog(row.pair_id, row.contract_address) ? [{
      pairId: row.pair_id,
      contractAddress: row.contract_address,
      metrics,
      state: { ...state, updatedAt: state.updatedAt ?? row.updated_at },
      chart,
    }] : [];
  });
}

async function readCachedSnapshots(env: StonkletMarketIngestEnv): Promise<StonkletDemoSnapshot[]> {
  const cached = await env.WARPLETS_KV?.get<CachedSnapshots>(KV_KEY, "json").catch(() => null) ?? null;
  const snapshots = cached && Array.isArray(cached.snapshots)
    ? cached.snapshots.filter(snapshot => matchesCatalog(snapshot.pairId, snapshot.contractAddress)) : [];
  if (cached && Date.now() - cached.storedAt < FRESH_MS && allFresh(snapshots)) return snapshots;
  // KV can lag behind the cron's database write. Check the authoritative rows
  // before reporting expired cached quotes as delayed or starting another refresh.
  const current = new Map(snapshots.map(snapshot => [snapshot.pairId, snapshot]));
  for (const snapshot of await readStonkletDemoSnapshots(env.WARPLETS)) {
    const prior = current.get(snapshot.pairId);
    if (!prior || snapshotAge(snapshot) <= snapshotAge(prior)) current.set(snapshot.pairId, snapshot);
  }
  return [...current.values()];
}

export async function refreshStonkletDemoMarket(env: StonkletMarketIngestEnv, prior: readonly StonkletDemoSnapshot[] = [], suppliedStockMetrics?: Map<string, MarketMetrics>): Promise<StonkletDemoSnapshot[]> {
  if (stonkletMarketRefreshPaused(env)) return staleSnapshots(prior.length ? prior : await readCachedSnapshots(env));
  const mapped = STONKLETS_CATALOG.flatMap((entry) => entry.demoToken ? [{ pairId: entry.id, token: entry.demoToken }] : []);
  const states = await fetchFlapStates(mapped.map(({ token }) => token), env);
  const now = new Date().toISOString();
  const migrated = mapped.filter(({ token }) => lifecycleForStatus(states.get(token.contractAddress.toLowerCase())!.status) === "migrated");
  const quoteAddresses = new Set(mapped.flatMap(({ token }) => {
    const state = states.get(token.contractAddress.toLowerCase())!;
    if (lifecycleForStatus(state.status) !== "bonding") return [];
    return [state.quoteTokenAddress === "0x0000000000000000000000000000000000000000" ? WBNB.toLowerCase() : state.quoteTokenAddress];
  }));
  // Stock quote prices already come from one batched provider request. Match by
  // verified contract, since the on-chain quote token may differ from the label.
  const stockMetrics = suppliedStockMetrics ?? (quoteAddresses.size ? await loadStockMetricsBatch(STONKLETS_CATALOG, env.WARPLETS_KV) : new Map<string, MarketMetrics>());
  const cmc = quoteAddresses.size ? await loadCmcMarket(env) : new Map();
  const stockQuotes = new Map(STONKLETS_CATALOG.flatMap(entry => {
    const metric = mergeCmcMetrics(stockMetrics.get(entry.id) ?? emptyMarketMetrics(), cmc.get(`${entry.id}:stock`));
    return entry.stock.contractAddress && metric?.price != null && metric.price > 0
      ? [[entry.stock.contractAddress.toLowerCase(), metric] as const] : [];
  }));
  const safeToken = async (address: string) => {
    try { return await dexPaprikaToken(address); }
    catch (error) {
      console.warn("stonklets_token_quote_failed", { address, message: error instanceof Error ? error.message : String(error) });
      return null;
    }
  };
  const [tokenPayloads, quotePayloads, chartPayloads] = await Promise.all([
    Promise.all(migrated.map(async ({ token }) => [token.contractAddress.toLowerCase(), await safeToken(token.contractAddress)] as const)),
    Promise.all([...quoteAddresses].filter(address => stockQuotes.get(address)?.status !== "live").map(async (address) => [address, await bondingQuote(address, now)] as const)),
    Promise.all(migrated.map(async ({ token }) => [token.contractAddress.toLowerCase(), await geckoChart(token).catch(() => [])] as const)),
  ]);
  const tokenData = new Map(tokenPayloads);
  const quoteData = new Map(quotePayloads);
  const charts = new Map(chartPayloads);

  const snapshots = mapped.map(({ pairId, token }): StonkletDemoSnapshot => {
    const flap = states.get(token.contractAddress.toLowerCase())!;
    const lifecycle = lifecycleForStatus(flap.status) ?? token.expectedLifecycle;
    const chart = charts.get(token.contractAddress.toLowerCase()) ?? [];
    let metrics: MarketMetrics;
    let provider: StonkletDemoMarketState["provider"];
    if (lifecycle === "migrated") {
      metrics = normalizeDexPaprikaToken(tokenData.get(token.contractAddress.toLowerCase()), now);
      if (metrics.price == null) metrics = emptyMarketMetrics();
      metrics.change4h = changeFromChart(chart, 4);
      provider = "flap+dexpaprika";
    } else {
      const quoteAddress = flap.quoteTokenAddress === "0x0000000000000000000000000000000000000000" ? WBNB.toLowerCase() : flap.quoteTokenAddress;
      const quoteMetrics = quoteData.get(quoteAddress) ?? stockQuotes.get(quoteAddress) ?? emptyMarketMetrics();
      const quoteUsd = quoteMetrics.price;
      const priceInQuote = Number(flap.price) / 1e18;
      const reserveInQuote = Number(flap.reserve) / 1e18;
      const priceUsd = quoteUsd != null ? priceInQuote * quoteUsd : null;
      metrics = {
        ...emptyMarketMetrics(),
        price: priceUsd,
        marketCap: priceUsd == null ? null : priceUsd * 1_000_000_000,
        liquidity: quoteUsd == null ? null : reserveInQuote * quoteUsd,
        updatedAt: quoteMetrics.status === "stale" ? quoteMetrics.updatedAt : now,
        status: priceUsd == null ? "unavailable" : quoteMetrics.status,
      };
      provider = "flap-onchain";
    }
    if (metrics.price == null) {
      const previous = prior.find(snapshot => snapshot.pairId === pairId && snapshot.contractAddress === token.contractAddress.toLowerCase());
      if (previous) return staleSnapshots([previous])[0]!;
    }
    return {
      pairId,
      contractAddress: token.contractAddress.toLowerCase(),
      metrics,
      chart,
      state: {
        lifecycle,
        progress: flap.progress,
        poolAddress: flap.poolAddress === "0x0000000000000000000000000000000000000000" ? null : flap.poolAddress,
        quoteTokenAddress: flap.quoteTokenAddress,
        provider,
        updatedAt: now,
        status: metrics.status,
      },
    };
  });
  await persistSnapshots(env, snapshots);
  return snapshots;
}

export async function loadStonkletDemoMarket(env: StonkletMarketIngestEnv, suppliedStockMetrics?: Map<string, MarketMetrics>): Promise<StonkletDemoSnapshot[]> {
  const prior = await readCachedSnapshots(env);
  if (stonkletMarketRefreshPaused(env)) return staleSnapshots(prior);
  if (allFresh(prior)) return prior;
  const lease = await claimStonkletWork(env.WARPLETS, KV_KEY, 60);
  if (!lease) return snapshotsDuringRefresh(prior);
  try {
    return await refreshStonkletDemoMarket(env, prior, suppliedStockMetrics);
  } catch (error) {
    console.warn("stonklets_demo_market_upstream_error", { message: error instanceof Error ? error.message : String(error) });
    return snapshotsDuringRefresh(prior);
  } finally {
    await releaseStonkletWork(env.WARPLETS, KV_KEY, lease);
  }
}

function unavailableRangeChart(range: StonkletChangeRange): StonkletChartResult {
  return { range, basis: "price", provider: null, points: [], periodChange: null, coverageStart: null, coverageEnd: null, status: "unavailable", updatedAt: null };
}

export async function loadStonkletRangeChart(
  env: StonkletMarketIngestEnv,
  pairId: string,
  range: StonkletChangeRange = DEFAULT_STONKLET_CHANGE_RANGE,
  suppliedSnapshots?: readonly StonkletDemoSnapshot[],
): Promise<StonkletChartResult> {
  const entry = STONKLETS_CATALOG.find((candidate) => candidate.id === pairId);
  if (!entry?.demoToken) return unavailableRangeChart(range);
  const cacheSeconds = stonkletRangeCacheSeconds(range);
  const staleSeconds = Math.max(60 * 60, cacheSeconds * 4);
  const cacheKey = `stonklets:range-chart:v2:${pairId}:${entry.demoToken.contractAddress.toLowerCase()}:${range}`;
  const prior = await env.WARPLETS_KV?.get<CachedRangeChart>(cacheKey, "json").catch(() => null) ?? null;
  const paused = stonkletMarketRefreshPaused(env);
  if (paused && prior) return { ...prior.value, status: prior.value.status === "unavailable" ? "unavailable" : "stale" };
  if (prior && Date.now() - prior.storedAt < cacheSeconds * 1000) return prior.value;
  try {
    const snapshots = marketSnapshotsByPair(suppliedSnapshots ?? await loadStonkletDemoMarket(env));
    const candidate = snapshots.get(pairId);
    const snapshot = candidate && matchesCatalog(pairId, candidate.contractAddress) ? candidate : undefined;
    const local = await loadLocalStonkletHistory(env.WARPLETS, historyKey(pairId, entry.demoToken.contractAddress), range);
    let provider: ChartPoint[] = [];
    let providerFailed = false;
    if (!paused && snapshot?.state.lifecycle === "migrated") {
      try {
        provider = await geckoChart(entry.demoToken, range);
        if (provider.length < 2) providerFailed = true;
      } catch (error) {
        providerFailed = true;
        console.warn(JSON.stringify({ message: "stonklets_gecko_chart_error", pair: pairId, range, error: error instanceof Error ? error.message : String(error) }));
      }
    }
    const current = snapshot?.metrics.price && snapshot.metrics.updatedAt ? [{ time: Math.floor(Date.parse(snapshot.metrics.updatedAt) / 1000), price: snapshot.metrics.price }] : [];
    const merged = mergeStonkletHistoryPoints(provider.map((point) => ({ time: point.time, price: point.price })), local, current);
    const points = normalizePriceSeries(merged);
    if (points.length < 2 && providerFailed && prior && Date.now() - prior.storedAt <= staleSeconds * 1000) {
      return { ...prior.value, status: prior.value.status === "unavailable" ? "unavailable" : "stale" };
    }
    const value: StonkletChartResult = points.length < 2 ? unavailableRangeChart(range) : {
      range,
      basis: "price",
      provider: snapshot?.state.lifecycle === "migrated" ? "geckoterminal+local" : "flap-local",
      points,
      periodChange: periodChangeFromChart(points),
      coverageStart: new Date(points[0]!.time * 1000).toISOString(),
      coverageEnd: new Date(points.at(-1)!.time * 1000).toISOString(),
      status: paused || providerFailed || snapshot?.metrics.status === "stale" ? "stale" : "live",
      updatedAt: snapshot?.metrics.updatedAt ?? new Date().toISOString(),
    };
    if (!paused) await env.WARPLETS_KV?.put(cacheKey, JSON.stringify({ storedAt: Date.now(), value } satisfies CachedRangeChart), { expirationTtl: staleSeconds }).catch(() => undefined);
    return value;
  } catch (error) {
    console.warn(JSON.stringify({ message: "stonklets_range_chart_error", pair: pairId, range, error: error instanceof Error ? error.message : String(error) }));
    if (prior && Date.now() - prior.storedAt <= staleSeconds * 1000) return { ...prior.value, status: prior.value.status === "unavailable" ? "unavailable" : "stale" };
    return unavailableRangeChart(range);
  }
}

export async function loadStonkletPeriodChanges(
  env: StonkletMarketIngestEnv,
  range: StonkletChangeRange,
  suppliedSnapshots?: readonly StonkletDemoSnapshot[],
  pairIds?: readonly string[],
): Promise<Map<string, number | null>> {
  const snapshots = suppliedSnapshots ?? await loadStonkletDemoMarket(env);
  const rows = await Promise.all(STONKLETS_CATALOG.filter((entry) => !pairIds || pairIds.includes(entry.id)).map(async (entry) => [entry.id, entry.demoToken ? (await loadStonkletRangeChart(env, entry.id, range, snapshots)).periodChange : null] as const));
  return new Map(rows);
}

export async function ingestStonkletMarketIfDue(env: StonkletMarketIngestEnv): Promise<{ status: "disabled" | "fresh" | "ingested"; snapshots?: number; cmc: CmcIngestResult }> {
  if (stonkletMarketRefreshPaused(env)) return { status: "disabled", cmc: { status: "disabled" } };
  const cmc = await ingestCmcMarketIfDue(env);
  if (!/^(1|true|yes)$/i.test(env.STONKLETS_MARKET_INGEST_ENABLED?.trim() ?? "")) return { status: "disabled", cmc };
  const interval = Math.max(1, Math.min(60, Number(env.STONKLETS_MARKET_INGEST_INTERVAL_MINUTES) || 5));
  const prior = await readCachedSnapshots(env);
  const refreshAfter = Math.max(60_000, Math.min(FRESH_MS, interval * 60_000) - REFRESH_AHEAD_MS);
  if (allFresh(prior, Date.now(), refreshAfter)) return { status: "fresh", cmc };
  const lease = await claimStonkletWork(env.WARPLETS, KV_KEY, 60);
  if (!lease) return { status: "fresh", cmc };
  try {
    const snapshots = await refreshStonkletDemoMarket(env, prior);
    return { status: "ingested", snapshots: snapshots.length, cmc };
  } finally {
    await releaseStonkletWork(env.WARPLETS, KV_KEY, lease);
  }
}

export function marketSnapshotsByPair(snapshots: readonly StonkletDemoSnapshot[]): Map<string, StonkletDemoSnapshot> {
  return new Map(snapshots.map((snapshot) => [snapshot.pairId, snapshot]));
}

export function marketStatusForSnapshots(snapshots: readonly StonkletDemoSnapshot[]): MarketDataStatus {
  if (snapshots.some((snapshot) => snapshot.state.status === "stale")) return "stale";
  if (snapshots.some((snapshot) => snapshot.state.status === "live")) return "live";
  return "unavailable";
}
