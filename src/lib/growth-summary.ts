import { todayIST } from "@/lib/admin-data";
import { isRevenue, monthIST, type RevenueRow } from "@/lib/income-helpers";

/**
 * Step 5.1: saved monthly growth summary for Super Admin → Income.
 *
 * Built once and kept in `platform_settings` (key `growth_summary`, Super Admin only,
 * so no migration). Past months are frozen: once a month has ended and been built
 * one last time it is never recalculated. Only the month the summary was last built
 * in (and anything after it) is rebuilt, at most once per IST day unless forced
 * (Refresh). Pure functions here; Supabase reads/writes live in growth-summary-queries.ts.
 */

export const GROWTH_SUMMARY_KEY = "growth_summary";
export const GROWTH_SUMMARY_VERSION = 1;
/** Safety cap so bad dates can never make a huge month list. 10 years. */
export const GROWTH_MAX_MONTHS = 120;

export type GrowthMonth = {
  /** "YYYY-MM" in India time. */
  month: string;
  /** Libraries created in this month (recycle bin ones too: they were new then). */
  newLibraries: number;
  /** Libraries moved to the recycle bin this month, or whose plan ended this month and is still not renewed. */
  left: number;
  /** Real money (UPI + cash) recorded this month, same rule as the Income cards. */
  earnings: number;
};

export type GrowthSummary = {
  v: typeof GROWTH_SUMMARY_VERSION;
  /** IST date of the last build ("YYYY-MM-DD"). Months before this date's month are final. */
  builtOn: string;
  /** ISO time of the last build, for "Last updated" labels. */
  builtAt: string;
  /** Oldest month first, no gaps. */
  months: GrowthMonth[];
};

export type GrowthOrg = {
  id: string;
  created_at: string | null;
  plan_expiry: string | null;
  deleted_at?: string | null;
};

export type GrowthHistoryRow = Pick<RevenueRow, "mode" | "amount" | "created_at">;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function isCount(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

/** Saved text → summary. Anything missing, old or odd → null, which means "build everything again". */
export function parseGrowthSummary(raw: string | null | undefined): GrowthSummary | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const s = data as Partial<GrowthSummary>;
  if (s.v !== GROWTH_SUMMARY_VERSION) return null;
  if (typeof s.builtOn !== "string" || !DATE_RE.test(s.builtOn)) return null;
  if (typeof s.builtAt !== "string" || Number.isNaN(Date.parse(s.builtAt))) return null;
  if (!Array.isArray(s.months) || s.months.length > GROWTH_MAX_MONTHS) return null;
  let prev: string | null = null;
  for (const m of s.months as unknown[]) {
    if (!m || typeof m !== "object") return null;
    const r = m as Partial<GrowthMonth>;
    if (typeof r.month !== "string" || !MONTH_RE.test(r.month)) return null;
    if (!isCount(r.newLibraries) || !isCount(r.left) || !isCount(r.earnings)) return null;
    if (prev && nextMonth(prev) !== r.month) return null; // sorted, no gaps
    prev = r.month;
  }
  if (prev && prev > s.builtOn.slice(0, 7)) return null; // a month after the build date
  return s as GrowthSummary;
}

export function serializeGrowthSummary(s: GrowthSummary): string {
  return JSON.stringify(s);
}

export function nextMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** Every month from `from` to `to`, both included. Empty when from > to. Capped at GROWTH_MAX_MONTHS (newest kept). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to; m = nextMonth(m)) out.push(m);
  return out.slice(-GROWTH_MAX_MONTHS);
}

/** First moment of an IST month as an ISO timestamp, for `created_at >= ...` reads. */
export function monthStartIso(month: string): string {
  return new Date(`${month}-01T00:00:00+05:30`).toISOString();
}

/**
 * What to rebuild. null = use the saved summary as it is (built today already).
 * `from: null` = no usable saved summary, build from the first month with data.
 * Otherwise rebuild from the month of the last build (it may have been unfinished then).
 */
export function growthRebuildPlan(
  saved: GrowthSummary | null,
  today: string = todayIST(),
  force = false,
): { from: string | null } | null {
  if (!saved) return { from: null };
  if (saved.builtOn > today) return { from: null }; // clock went back: trust nothing
  if (saved.builtOn === today && !force) return null;
  return { from: saved.builtOn.slice(0, 7) };
}

/** Earliest month that has a library or a money entry; the current month when there is nothing. */
export function firstDataMonth(
  orgs: GrowthOrg[],
  history: GrowthHistoryRow[],
  today: string = todayIST(),
): string {
  const current = today.slice(0, 7);
  let first = current;
  for (const o of orgs) {
    if (o.created_at) {
      const m = monthIST(o.created_at);
      if (m < first) first = m;
    }
  }
  for (const h of history) {
    if (isRevenue(h)) {
      const m = monthIST(h.created_at);
      if (m < first) first = m;
    }
  }
  return first;
}

/**
 * The month a library left, or null if it has not left: the month its plan ended
 * (still not renewed today) or the month it went to the recycle bin, whichever is
 * earlier, so one library is counted once.
 */
export function leftMonth(org: GrowthOrg, today: string = todayIST()): string | null {
  const ended = org.plan_expiry && org.plan_expiry < today ? org.plan_expiry.slice(0, 7) : null;
  const binned = org.deleted_at ? monthIST(org.deleted_at) : null;
  if (ended && binned) return ended < binned ? ended : binned;
  return ended ?? binned;
}

/** Summary rows for every month from `from` to the current IST month. */
export function buildGrowthMonths(
  orgs: GrowthOrg[],
  history: GrowthHistoryRow[],
  from: string,
  today: string = todayIST(),
): GrowthMonth[] {
  const months = monthsBetween(from, today.slice(0, 7));
  const rows = new Map<string, GrowthMonth>(
    months.map((month) => [month, { month, newLibraries: 0, left: 0, earnings: 0 }]),
  );
  for (const o of orgs) {
    if (o.created_at) {
      const r = rows.get(monthIST(o.created_at));
      if (r) r.newLibraries += 1;
    }
    const lm = leftMonth(o, today);
    const r = lm ? rows.get(lm) : undefined;
    if (r) r.left += 1;
  }
  for (const h of history) {
    if (!isRevenue(h)) continue;
    const r = rows.get(monthIST(h.created_at));
    if (r) r.earnings += Number(h.amount) || 0;
  }
  return months.map((m) => rows.get(m)!);
}

/** Frozen saved months before `from` + freshly built months from `from` on. */
export function mergeGrowthSummary(
  saved: GrowthSummary | null,
  rebuilt: GrowthMonth[],
  from: string,
  now: Date = new Date(),
): GrowthSummary {
  const kept = (saved?.months ?? []).filter((m) => m.month < from);
  // Fill a gap between the saved months and the rebuilt ones with zero months (never happens
  // when `from` comes from growthRebuildPlan, but keeps "no gaps" true for any caller).
  const gap: GrowthMonth[] = [];
  const last = kept.at(-1)?.month;
  const firstNew = rebuilt[0]?.month;
  if (last && firstNew)
    for (let m = nextMonth(last); m < firstNew; m = nextMonth(m))
      gap.push({ month: m, newLibraries: 0, left: 0, earnings: 0 });
  return {
    v: GROWTH_SUMMARY_VERSION,
    builtOn: todayIST(now),
    builtAt: now.toISOString(),
    months: [...kept, ...gap, ...rebuilt].slice(-GROWTH_MAX_MONTHS),
  };
}

/* ---------- Step 5.2: what the graph on Super Admin → Income shows ---------- */

/** How many months the graph shows at once. "all" = every saved month (max 120). */
export type GrowthRange = 6 | 12 | "all";

/** Last `range` months of the saved summary (oldest first). Never more than what is saved. */
export function growthWindow(months: GrowthMonth[], range: GrowthRange): GrowthMonth[] {
  if (range === "all") return months.slice(-GROWTH_MAX_MONTHS);
  return months.slice(-range);
}

/** Totals for the months on screen. net = new − left (can be negative). */
export function growthTotals(months: GrowthMonth[]) {
  const t = { newLibraries: 0, left: 0, net: 0, earnings: 0 };
  for (const m of months) {
    t.newLibraries += m.newLibraries;
    t.left += m.left;
    t.earnings += m.earnings;
  }
  t.net = t.newLibraries - t.left;
  return t;
}

/** "Last updated" text in India time, e.g. "29 Dec 2026, 10:52 pm". Bad / missing → null. */
export function formatBuiltAt(iso: string | null | undefined, lang = "en"): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
