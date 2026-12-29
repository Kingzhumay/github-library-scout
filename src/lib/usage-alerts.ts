/**
 * Step 2.1: free-plan usage alerts for the Super Admin dashboard.
 * Pure helpers: they read meter data that is already loaded (Settings → Free plan usage)
 * and never fetch anything themselves.
 */
import { FREE_DB_BYTES, meterPercent, type MeterId, type UsageMeters } from "@/lib/usage-meters";

export const ALERT_AMBER_PCT = 70;
export const ALERT_RED_PCT = 90;

export type AlertLevel = "amber" | "red";
/** "db" = Supabase database size (from lp_platform_usage), the rest are live meters. */
export type AlertMeterId = MeterId | "db";

export interface UsageAlertItem {
  id: AlertMeterId;
  pct: number;
  level: AlertLevel;
}

export interface UsageAlert {
  level: AlertLevel;
  items: UsageAlertItem[];
}

export function alertLevel(pct: number): AlertLevel | null {
  if (!Number.isFinite(pct)) return null;
  if (pct >= ALERT_RED_PCT) return "red";
  if (pct >= ALERT_AMBER_PCT) return "amber";
  return null;
}

/**
 * Highest-level alert across all loaded meters, or null when nothing crossed 70%
 * (or nothing is loaded yet). Meters without a limit (e.g. CPU error count) are skipped.
 */
export function getUsageAlert(input: {
  dbBytes?: number | null | undefined;
  meters?: UsageMeters | null | undefined;
}): UsageAlert | null {
  const items: UsageAlertItem[] = [];
  const push = (id: AlertMeterId, used: number, limit: number) => {
    if (!(limit > 0)) return;
    const pct = meterPercent(used, limit);
    const level = alertLevel(pct);
    if (level) items.push({ id, pct, level });
  };
  if (input.dbBytes != null) push("db", Number(input.dbBytes), FREE_DB_BYTES);
  for (const source of [input.meters?.supabase, input.meters?.cloudflare]) {
    if (source?.status !== "ok") continue;
    for (const m of source.meters) push(m.id, m.used, m.limit);
  }
  if (items.length === 0) return null;
  items.sort((a, b) => b.pct - a.pct);
  return { level: items.some((i) => i.level === "red") ? "red" : "amber", items };
}
