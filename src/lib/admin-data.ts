import { z } from "zod";

export const LIBRARIES_PAGE_SIZE = 30;

/** "new" = never had a plan yet (e.g. referral self sign-up waiting for its first payment). */
export type LibraryStatus = "active" | "new" | "expired" | "suspended";

export type LibraryRow = {
  id: string;
  name: string;
  owner_name: string;
  phone: string;
  city: string | null;
  plan_id: string | null;
  plan_expiry: string | null;
  suspended: boolean;
  created_at: string;
  plan: { name: string; price: number } | null;
  /** Set when the library is in the recycle bin (Step 13C-3 migration). */
  deleted_at?: string | null;
};

export type PlanRow = {
  id: string;
  name: string;
  price: number;
  max_seats: number;
  max_branches: number;
  max_shifts: number;
  active: boolean;
  features?: Record<string, unknown> | null;
};

/** Today's date (YYYY-MM-DD) in India time, matching public.lp_today() in the database. */
export function todayIST(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/** Same rule as public.org_writable(): suspended wins, then a missing or past expiry is expired. */
export function libraryStatus(
  org: Pick<LibraryRow, "suspended" | "plan_expiry">,
  today: string = todayIST(),
): LibraryStatus {
  if (org.suspended) return "suspended";
  if (!org.plan_expiry) return "new";
  if (org.plan_expiry < today) return "expired";
  return "active";
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Extension starts from the current expiry, or from today when the plan already ended. */
export function extendFrom(
  expiry: string | null,
  days: number,
  today: string = todayIST(),
): string {
  const base = expiry && expiry >= today ? expiry : today;
  return addDays(base, days);
}

/** Shortening moves the current expiry back by `days`. Null when there is no expiry. */
export function reduceFrom(expiry: string | null, days: number): string | null {
  if (!expiry || days < 1) return null;
  return addDays(expiry, -days);
}

/** A shortened expiry must be earlier than the current one. */
export function isValidReduce(expiry: string | null, next: string): boolean {
  return !!expiry && /^\d{4}-\d{2}-\d{2}$/.test(next) && next < expiry;
}

const count = z.coerce.number().int().min(0).max(100000);
export const planInput = z.object({
  name: z.string().trim().min(2).max(60),
  price: z.coerce.number().min(0).max(1000000),
  max_seats: count,
  max_branches: count,
  max_shifts: z.coerce.number().int().min(0).max(4),
});
export type PlanInput = z.infer<typeof planInput>;

const locales: Record<string, string> = { en: "en-IN", hi: "hi-IN", hinglish: "en-IN" };

/** Formats a YYYY-MM-DD date for display; "—" when missing. */
export function formatDate(date: string | null, lang: string): string {
  if (!date) return "—";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locales[lang] ?? "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
