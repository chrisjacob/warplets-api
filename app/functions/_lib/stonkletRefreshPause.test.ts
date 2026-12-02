import { afterEach, describe, expect, it, vi } from "vitest";
import { STONKLETS_CATALOG, emptyMarketMetrics } from "../../shared/stonkletsCatalog";
import { ingestCmcMarketIfDue } from "./stonkletCmc";
import { ingestStonkletMarketIfDue, loadStonkletDemoMarket, loadStonkletRangeChart, refreshStonkletDemoMarket, type StonkletDemoSnapshot, type StonkletMarketIngestEnv } from "./stonkletIngestion";
import { advanceNetwork, advanceNetworkWallets } from "./network/ingest";
import { importNetworkActivity } from "./network/activity";

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const entry = STONKLETS_CATALOG.find(item => item.demoToken)!;
  const updatedAt = "2026-01-01T00:00:00.000Z";
  const snapshot: StonkletDemoSnapshot = {
    pairId: entry.id, contractAddress: entry.demoToken!.contractAddress.toLowerCase(), chart: [],
    metrics: { ...emptyMarketMetrics(), price: 1, status: "live", updatedAt },
    state: { lifecycle: "migrated", progress: 100, poolAddress: null, quoteTokenAddress: null,
      provider: "flap+dexpaprika", status: "live", updatedAt },
  };
  const write = vi.fn(() => { throw Error("Paused refresh attempted a write"); });
  const fetcher = vi.fn(() => { throw Error("Paused refresh contacted a provider"); });
  vi.stubGlobal("fetch", fetcher);
  const prepare = vi.fn((sql: string) => {
    if (!sql.startsWith("SELECT ")) throw Error(`Paused refresh attempted SQL: ${sql}`);
    return { bind: vi.fn().mockReturnThis(), all: async () => ({ results: [] }) };
  });
  const get = vi.fn(async (key: string) => key === "stonklets:demo-market:v2" ? { storedAt: 0, snapshots: [snapshot] } : null);
  const env = {
    STONKLETS_MARKET_REFRESH_PAUSED: "true", STONKLETS_MARKET_INGEST_ENABLED: "true", STONKLETS_CMC_ENABLED: "true",
    COINMARKETCAP_API_KEY: "test", WARPLETS: { prepare, batch: write }, WARPLETS_KV: { get, put: write },
  } as unknown as StonkletMarketIngestEnv;
  return { env, snapshot, prepare, write, fetcher, get };
}

describe("production billing pause", () => {
  it("stops both scheduled market jobs before any database or provider access", async () => {
    const { env, prepare, get, write, fetcher } = fixture();
    expect(await ingestStonkletMarketIfDue(env)).toEqual({ status: "disabled", cmc: { status: "disabled" } });
    expect(await ingestCmcMarketIfDue(env)).toEqual({ status: "disabled" });
    for (const call of [prepare, get, write, fetcher]) expect(call).not.toHaveBeenCalled();
  });

  it("serves expired saved quotes as stale without leases, history writes, or provider requests", async () => {
    const { env, snapshot, write, fetcher } = fixture();
    for (const result of [await loadStonkletDemoMarket(env), await refreshStonkletDemoMarket(env), await refreshStonkletDemoMarket(env, [snapshot])]) {
      expect(result[0]?.metrics).toEqual({ ...snapshot.metrics, status: "stale" });
      expect(result[0]?.state.status).toBe("stale");
    }
    expect(write).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("returns an empty market when no saved data exists without trying to populate it", async () => {
    const { env, get, write, fetcher } = fixture();
    get.mockResolvedValue(null);
    expect(await loadStonkletDemoMarket(env)).toEqual([]);
    expect(write).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("does not refresh migrated-token charts or write chart caches while paused", async () => {
    const { env, snapshot, write, fetcher } = fixture();
    const chart = await loadStonkletRangeChart(env, snapshot.pairId, "24h", [snapshot]);
    expect(chart.status).toBe("unavailable");
    expect(write).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("stops all three Network jobs before database access", async () => {
    const { env, prepare, write, fetcher } = fixture();
    const networkEnv = { WARPLETS: env.WARPLETS, NETWORK_INGEST_ENABLED: "false", NETWORK_WALLETS_ENABLED: "false" };
    for (const run of [advanceNetwork, advanceNetworkWallets, importNetworkActivity]) {
      expect(await run(networkEnv)).toEqual({ status: "disabled" });
    }
    for (const call of [prepare, write, fetcher]) expect(call).not.toHaveBeenCalled();
  });
});
