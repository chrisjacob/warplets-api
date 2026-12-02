// Shared by cron, direct refresh calls, and public request handlers. Disabling
// only the cron flag would still allow stale page requests to restart ingestion.
export function stonkletMarketRefreshPaused(env: { STONKLETS_MARKET_REFRESH_PAUSED?: string }): boolean {
  return /^(1|true|yes)$/i.test(env.STONKLETS_MARKET_REFRESH_PAUSED?.trim() ?? "");
}
