/**
 * Step 6.7 — reports are built once a day, not on every open (plan/SPEC-v5.md → Step 6).
 *
 * How a report reaches the screen:
 * 1. Phone copy for today (IST) → shown, no call at all.
 * 2. Else the Worker (`getDailyReport`, `reports.functions.ts`) → Cloudflare cache for this
 *    branch + today + kind of login. First open of the day builds it from Supabase, every
 *    later open that day (any phone of that library) gets the cached one.
 * 3. Worker not reachable / not set up → the old direct read (version check), so the screen
 *    never breaks.
 * Refresh (header / pull-down / Analytics button) = build again now, for everybody.
 * Copies live under the same `lp.vc1:` prefix, so logout clears them with the other copies.
 */
import { readCopy, VC_PREFIX, writeCopy } from "@/lib/version-cache";

export const DAILY_REPORT_KINDS = ["analytics", "month"] as const;
export type DailyReportKind = (typeof DAILY_REPORT_KINDS)[number];
/** Bump when the report shape changes: old cached reports are then never used. */
export const DAILY_REPORT_VERSION = 1;

const IST_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function istDay(now: number): string {
  return new Date(now + IST_MS).toISOString().slice(0, 10);
}

/** Seconds left until the next IST midnight (min 60), = how long a report stays cached. */
export function secondsUntilIstMidnight(now: number): number {
  const sinceMidnight = (((now + IST_MS) % DAY_MS) + DAY_MS) % DAY_MS;
  return Math.max(60, Math.ceil((DAY_MS - sinceMidnight) / 1000));
}

type Perms = Partial<Record<string, boolean | null | undefined>>;

/**
 * Which "view" of the data a login gets (RLS hides fees / expenses from some staff), so one
 * cached report is shared only by logins that would read exactly the same rows.
 * null = this login may not see reports.
 */
export function reportViewKey(
  role: string | null | undefined,
  staff: Perms | null | undefined,
): string | null {
  if (role === "super_admin") return "super";
  if (role === "owner") return "owner";
  if (role === "staff" && staff?.["can_view_analytics"] === true) {
    const bits = ["can_view_seats", "can_add_students", "can_collect_fees", "can_view_expenses"]
      .map((k) => (staff[k] === true ? "1" : "0"))
      .join("");
    return `staff-${bits}`;
  }
  return null;
}

export function edgeCacheUrl(opts: {
  kind: DailyReportKind;
  branchId: string;
  day: string;
  view: string;
  part?: string;
}): string {
  const part = opts.part ? `/${encodeURIComponent(opts.part)}` : "";
  return (
    `https://lp-reports.cache/v${DAILY_REPORT_VERSION}/${opts.kind}/` +
    `${encodeURIComponent(opts.branchId)}/${opts.day}/${encodeURIComponent(opts.view)}${part}`
  );
}

/** `sub` claim of a Supabase access token (NOT a check: the reads after it check the token). */
export function tokenUserId(token: string): string | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))) as {
      sub?: unknown;
    };
    return typeof json.sub === "string" && json.sub ? json.sub : null;
  } catch {
    return null;
  }
}

export function dailyCopyKey(
  userId: string,
  kind: DailyReportKind,
  branchId: string,
  day: string,
): string {
  return `${VC_PREFIX}${userId}:daily:${kind}:${branchId}:${day}`;
}

export type DailyRemote = { data: unknown; builtAt: number; cached: boolean };
export type DailySource = "phone" | "edge" | "built" | "direct";
export type Daily<T> = { data: T; builtAt: number; source: DailySource };

type KV = Parameters<typeof readCopy>[2];

/** Phone copy → Worker (daily, Cloudflare cache) → old direct read. */
export async function loadDailyReport<T>(opts: {
  userId: string | null;
  kind: DailyReportKind;
  branchId: string;
  now?: number;
  /** Refresh: skip the phone copy and ask the Worker to build again. */
  force?: boolean;
  isData: (d: unknown) => d is T;
  remote: ((fresh: boolean) => Promise<DailyRemote>) | null;
  direct: () => Promise<T>;
  kv?: KV;
}): Promise<Daily<T>> {
  const now = opts.now ?? Date.now();
  const day = istDay(now);
  const key = opts.userId ? dailyCopyKey(opts.userId, opts.kind, opts.branchId, day) : null;
  const isStamped = (d: unknown): d is { builtAt: number; report: T } => {
    const s = d as { builtAt?: unknown; report?: unknown } | null;
    return (
      !!s && typeof s.builtAt === "number" && Number.isFinite(s.builtAt) && opts.isData(s.report)
    );
  };
  if (key && !opts.force) {
    const copy = readCopy(key, isStamped, opts.kv);
    if (copy) return { data: copy.data.report, builtAt: copy.data.builtAt, source: "phone" };
  }
  if (opts.remote && opts.userId) {
    try {
      const r = await opts.remote(opts.force === true);
      // A report built on another day (clock edge) or with an odd shape is not used.
      if (opts.isData(r.data) && Number.isFinite(r.builtAt) && istDay(r.builtAt) === day) {
        if (key) writeCopy(key, 0, { builtAt: r.builtAt, report: r.data }, now, opts.kv);
        return { data: r.data, builtAt: r.builtAt, source: r.cached ? "edge" : "built" };
      }
    } catch (e) {
      console.warn("daily report: Worker not reachable, reading directly", e);
    }
  }
  const data = await opts.direct();
  return { data, builtAt: now, source: "direct" };
}
