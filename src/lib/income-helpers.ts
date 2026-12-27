import { addDays, todayIST } from "@/lib/admin-data";

export const INCOME_PAGE_SIZE = 30;

export type PlanHistoryType = "free_trial" | "paid_trial" | "paid";
export type PlanHistoryMode = "upi" | "cash" | "free";
export const PLAN_HISTORY_TYPES: PlanHistoryType[] = ["paid", "paid_trial", "free_trial"];
export const PLAN_HISTORY_MODES: PlanHistoryMode[] = ["upi", "cash", "free"];
export const DURATION_PRESETS = [30, 90, 180, 365] as const;

export type RevenueRow = {
  org_id: string;
  type: PlanHistoryType;
  mode: PlanHistoryMode;
  amount: number | string;
  start_date: string;
  created_at: string;
};

export type OrgExpiry = { id: string; plan_expiry: string | null; created_at?: string | null };

/** Only real money counts: UPI and cash rows. Free extensions are ignored. */
export function isRevenue(row: Pick<RevenueRow, "mode">): boolean {
  return row.mode === "upi" || row.mode === "cash";
}

export function revenueTotal(rows: Pick<RevenueRow, "mode" | "amount">[]): number {
  return rows.reduce((sum, r) => (isRevenue(r) ? sum + (Number(r.amount) || 0) : sum), 0);
}

/** "YYYY-MM" of a timestamp in India time. */
export function monthIST(timestamp: string): string {
  return todayIST(new Date(timestamp)).slice(0, 7);
}

/** Revenue recorded in the given IST calendar month ("YYYY-MM"). */
export function monthRevenue(
  rows: Pick<RevenueRow, "mode" | "amount" | "created_at">[],
  month: string = todayIST().slice(0, 7),
): number {
  return revenueTotal(rows.filter((r) => monthIST(r.created_at) === month));
}

export function activeSubscriptions(orgs: OrgExpiry[], today: string = todayIST()): number {
  return orgs.filter((o) => !!o.plan_expiry && o.plan_expiry >= today).length;
}

/** Latest plan_history type per org, matching the announcement RLS rule (start_date, then created_at). */
export function latestTypeByOrg(
  rows: Pick<RevenueRow, "org_id" | "type" | "start_date" | "created_at">[],
): Map<string, PlanHistoryType> {
  const best = new Map<string, Pick<RevenueRow, "type" | "start_date" | "created_at">>();
  for (const r of rows) {
    const cur = best.get(r.org_id);
    if (
      !cur ||
      r.start_date > cur.start_date ||
      (r.start_date === cur.start_date && r.created_at > cur.created_at)
    )
      best.set(r.org_id, r);
  }
  return new Map([...best].map(([id, r]) => [id, r.type]));
}

/** Orgs with a running plan whose latest entry is a free or paid trial. */
export function trialCount(
  orgs: OrgExpiry[],
  rows: Pick<RevenueRow, "org_id" | "type" | "start_date" | "created_at">[],
  today: string = todayIST(),
): number {
  const latest = latestTypeByOrg(rows);
  return orgs.filter((o) => {
    const type = latest.get(o.id);
    return (
      !!o.plan_expiry && o.plan_expiry >= today && (type === "free_trial" || type === "paid_trial")
    );
  }).length;
}

/** New period starts the day after a running plan, or today when it has ended. */
export function subscriptionStart(expiry: string | null, today: string = todayIST()): string {
  return expiry && expiry >= today ? addDays(expiry, 1) : today;
}

/** Inclusive end date: 30 days from 1 Jan ends on 30 Jan. */
export function subscriptionEnd(start: string, days: number): string {
  return addDays(start, Math.max(1, days) - 1);
}

export type AnnouncementTarget = "all" | "trial" | "expired";
export const ANNOUNCEMENT_TARGETS: AnnouncementTarget[] = ["all", "trial", "expired"];

/** Expiry date picked in the form → end of that day in India time. */
export function expiryEndOfDayIST(date: string): string | null {
  return date ? `${date}T23:59:59+05:30` : null;
}

export type AnnouncementLite = { id: string; pinned: boolean; created_at: string };

/** Pinned first, then newest first. */
export function sortAnnouncements<T extends AnnouncementLite>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at),
  );
}

export function unreadCount(rows: { id: string }[], readIds: Set<string>): number {
  return rows.filter((r) => !readIds.has(r.id)).length;
}

/** Date + time in IST for "sent" labels. */
export function formatDateTimeIST(timestamp: string, lang: string): string {
  return new Date(timestamp).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

/**
 * After deleting a subscription entry, the library's expiry goes back only
 * when that entry is what set it (expiry equals its end date). Then it becomes
 * the latest end date of the remaining entries, or the day before the deleted
 * entry started when none are left. Returns null when nothing should change.
 */
export function rollbackExpiry(
  current: string | null,
  deleted: { start_date: string; end_date: string },
  remainingEndDates: string[],
): string | null {
  if (!current || current !== deleted.end_date) return null;
  const latest = remainingEndDates
    .filter((d) => d !== "")
    .sort()
    .at(-1);
  if (latest) return latest === current ? null : latest;
  const d = new Date(`${deleted.start_date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export type PaymentDraft = { type: PlanHistoryType; mode: PlanHistoryMode; amount: string };
export const DEFAULT_PAYMENT: PaymentDraft = { type: "paid", mode: "upi", amount: "" };

/** Free trial always saves as mode "free" with ₹0. Returns null when the amount is invalid. */
export function normalizePayment(
  p: PaymentDraft,
): { type: PlanHistoryType; mode: PlanHistoryMode; amount: number } | null {
  if (p.type === "free_trial") return { type: p.type, mode: "free", amount: 0 };
  const amount = Number(p.amount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return { type: p.type, mode: p.mode === "free" ? "upi" : p.mode, amount };
}

/**
 * Subscription history row for moving a library's expiry from prevExpiry to newExpiry.
 * The period starts the day after a still-running expiry, else today. Null when the
 * new date doesn't add any days (e.g. the expiry was shortened).
 */
export function historyPeriod(
  prevExpiry: string | null,
  newExpiry: string,
  today: string = todayIST(),
): { start: string; end: string; days: number } | null {
  const start = prevExpiry && prevExpiry >= today ? addDays(prevExpiry, 1) : today;
  if (newExpiry < start) return null;
  const days =
    Math.round(
      (Date.parse(`${newExpiry}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000,
    ) + 1;
  return { start, end: newExpiry, days };
}

export type ActiveLibraryIncome = {
  id: string;
  name: string;
  owner_name: string;
  plan_name: string | null;
  plan_price: number | null;
  plan_expiry: string;
  paid: number;
  lastPaidAt: string | null;
};

/**
 * Every library with a running plan and the real money (UPI + cash) recorded for it.
 * Libraries with no money recorded come first, so the Super Admin can fill them in.
 */
export function activeLibraryIncome(
  orgs: {
    id: string;
    name: string;
    owner_name: string;
    plan_id: string | null;
    plan_expiry: string | null;
  }[],
  rows: Pick<RevenueRow, "org_id" | "mode" | "amount" | "created_at">[],
  plans: { id: string; name: string; price: number | string }[],
  today: string = todayIST(),
): ActiveLibraryIncome[] {
  const paid = new Map<string, { sum: number; last: string | null }>();
  for (const r of rows) {
    if (!isRevenue(r)) continue;
    const cur = paid.get(r.org_id) ?? { sum: 0, last: null };
    cur.sum += Number(r.amount) || 0;
    if (!cur.last || r.created_at > cur.last) cur.last = r.created_at;
    paid.set(r.org_id, cur);
  }
  return orgs
    .filter(
      (o): o is typeof o & { plan_expiry: string } => !!o.plan_expiry && o.plan_expiry >= today,
    )
    .map((o) => {
      const plan = plans.find((p) => p.id === o.plan_id);
      const p = paid.get(o.id);
      return {
        id: o.id,
        name: o.name,
        owner_name: o.owner_name,
        plan_name: plan?.name ?? null,
        plan_price: plan ? Number(plan.price) : null,
        plan_expiry: o.plan_expiry,
        paid: p?.sum ?? 0,
        lastPaidAt: p?.last ?? null,
      };
    })
    .sort((a, b) => Number(a.paid > 0) - Number(b.paid > 0) || a.name.localeCompare(b.name));
}

/** Backfill for a plan that is already running: the period that ends on its current expiry. */
export function backfillStart(expiry: string, days: number): string {
  return addDays(expiry, -(Math.max(1, days) - 1));
}

/**
 * Super admin → Edit entry preview. Same rule as lp_edit_subscription_entry:
 * new end = start + days − 1; `shift` = how many days the library's expiry
 * (and later entries) move. Returns null when days/start are invalid.
 */
export function editEntryPreview(
  oldEnd: string,
  start: string,
  days: number,
): { end: string; shift: number } | null {
  if (!start || !Number.isInteger(days) || days < 1 || days > 1100) return null;
  const end = subscriptionEnd(start, days);
  const ms = Date.parse(`${end}T00:00:00Z`) - Date.parse(`${oldEnd}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return { end, shift: Math.round(ms / 86_400_000) };
}

/** plan_history note written by lp_verify_payment_request starts with "UTR <12 digits>". */
export function utrFromNote(note: string | null | undefined): string | null {
  const m = /^UTR (\d{12})/.exec(note ?? "");
  return m ? m[1]! : null;
}
