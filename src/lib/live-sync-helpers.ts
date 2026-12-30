import { VERSION_LISTS, type VersionList, type Versions } from "@/lib/version-cache";

/**
 * Step 6.4: pure rules for keeping screens fresh WITHOUT Supabase Realtime.
 * `src/lib/live-sync.ts` does the listening (screen open, app return).
 */

/** Coming back to the app after this long refreshes what is on screen. */
export const BACK_AFTER_MS = 2 * 60 * 1000;

/**
 * React Query key roots to refresh when a version list changed. Generous on purpose:
 * every list in these roots goes through `versioned()`, so a refresh whose own lists did not
 * change just reuses the shared version call (3 s) and the phone copy — no download.
 */
export const ROOTS_FOR_LIST: Record<VersionList, readonly string[]> = {
  students: ["students", "dues", "analytics", "bookings", "payments"],
  bookings: ["bookings", "seats", "dues", "analytics", "students", "payments"],
  payments: ["payments", "dues", "analytics", "students", "refunds"],
  seats: ["seats", "bookings", "dues"],
  shifts: ["shifts", "seats", "bookings", "dues"],
  fee_plans: ["fee-plans"],
  expenses: ["expenses", "analytics"],
  waitlist: ["waitlist"],
  announcements: ["library-announcements"],
};

/** Lists whose version moved. First check (no previous) or odd input → nothing. */
export function changedLists(prev: Versions | null, next: Versions | null): VersionList[] {
  if (!prev || !next) return [];
  return VERSION_LISTS.filter((l) => prev[l] !== next[l]);
}

/** Key roots (unique, stable order) to refresh for the changed lists. */
export function rootsFor(lists: readonly VersionList[]): string[] {
  const out: string[] = [];
  for (const l of lists) for (const r of ROOTS_FOR_LIST[l]) if (!out.includes(r)) out.push(r);
  return out;
}

/** Everything the library lock / subscription screens read (not in the version table). */
export const LOCK_KEYS: readonly (readonly string[])[] = [
  ["my-org"],
  ["subscription-org"],
  ["subscription-pay"],
  ["pay-dialog-org"],
  ["referral-available"],
];

/**
 * What to refresh when the app becomes visible again.
 * - away 2+ min → everything on screen (versioned lists cost 1 tiny call + download if changed)
 * - locked library → its lock rows at once on every return, so the lock opens as soon as the
 *   owner comes back after paying / after Super Admin verifies.
 */
export function onReturn(awayMs: number, locked: boolean): { all: boolean; lock: boolean } {
  const all = awayMs >= BACK_AFTER_MS;
  return { all, lock: locked && !all };
}

/** Library was locked and is now open (plan extended / verified) → "accepted" tone + toast. */
export function justUnlocked(prev: boolean | null, now: boolean | null): boolean {
  return prev === true && now === false;
}

/** Super Admin: pending payment count went up since we last looked → "payment" tone. */
export function countRose(prev: number | null | undefined, now: number | null | undefined) {
  return typeof prev === "number" && typeof now === "number" && now > prev;
}
