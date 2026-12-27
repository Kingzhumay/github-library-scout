import { addDays } from "@/lib/admin-data";
import type { PaymentMode } from "@/lib/booking-helpers";
import type { ShiftRow } from "@/lib/seat-helpers";

/** Super Admin payment details shown when the plan is expiring or a feature is locked. */
export const ADMIN_UPI = { name: "Mohd Arsh Junaid Malik", upi: "arshjunaid@ptaxis" } as const;

export const EXPENSE_CATEGORIES = [
  "rent",
  "electricity",
  "internet",
  "cleaning",
  "water",
  "tea",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSES_PAGE_SIZE = 30;

export type ExpenseRow = {
  id: string;
  branch_id: string;
  category: string;
  amount: number;
  mode: PaymentMode;
  spent_on: string;
  note: string | null;
};

/** Unknown categories (e.g. typed in elsewhere) fall into "other". */
export function categoryKey(c: string): ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly string[]).includes(c) ? (c as ExpenseCategory) : "other";
}

/** Current IST time as HH:MM. */
export function nowISTTime(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(11, 16);
}

/** Bit of the shift running at `time` (HH:MM); handles shifts that cross midnight. */
export function currentShiftBit(
  shifts: Pick<ShiftRow, "bit" | "start_time" | "end_time">[],
  time: string,
): number | null {
  for (const s of shifts) {
    const a = s.start_time.slice(0, 5);
    const b = s.end_time.slice(0, 5);
    const inside = a <= b ? time >= a && time < b : time >= a || time < b;
    if (inside) return s.bit;
  }
  return null;
}

/** Distinct seats with a running booking in `bit` (any shift when bit is null). */
export function occupiedSeats(
  bookings: { seat_id: string | null; slot_mask: number }[],
  bit: number | null,
): number {
  const ids = new Set<string>();
  for (const b of bookings) {
    if (!b.seat_id) continue;
    if (bit !== null && (b.slot_mask & bit) === 0) continue;
    ids.add(b.seat_id);
  }
  return ids.size;
}

/** Whole-number percentage, 0 when there are no seats, capped at 100. */
export function occupancyRate(occupied: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((occupied / total) * 100));
}

export type PlanWarning = "expired" | "soon" | null;

/** Banner state: expired (or no expiry), within 7 days, or nothing. */
export function planWarning(expiry: string | null, today: string, days = 7): PlanWarning {
  if (!expiry || expiry < today) return "expired";
  return expiry <= addDays(today, days) ? "soon" : null;
}

export function sumAmounts(rows: { amount: number | string }[]): number {
  return rows.reduce((s, r) => s + Number(r.amount), 0);
}

/** Totals per category, biggest first; categories with nothing are left out. */
export function byCategory(
  rows: Pick<ExpenseRow, "category" | "amount">[],
): { category: ExpenseCategory; total: number }[] {
  const m = new Map<ExpenseCategory, number>();
  for (const r of rows) {
    const k = categoryKey(r.category);
    m.set(k, (m.get(k) ?? 0) + Number(r.amount));
  }
  return [...m.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);
}

/** Groups rows (already sorted latest first) by spent_on, keeping order. */
export function groupByDate<T extends { spent_on: string }>(
  rows: T[],
): { date: string; rows: T[] }[] {
  const out: { date: string; rows: T[] }[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last && last.date === r.spent_on) last.rows.push(r);
    else out.push({ date: r.spent_on, rows: [r] });
  }
  return out;
}

/**
 * 27 Dec: owner's morning list — fees due today or already overdue (a balance left, or
 * the plan ended today/earlier). Most overdue first. Pure; `useDues` already loads these.
 */
export function morningDue<
  T extends { days_left: number; balance_due: number; booking_id: string },
>(rows: T[]): T[] {
  return rows
    .filter((r) => r.days_left <= 0 || Number(r.balance_due) > 0)
    .sort((a, b) => a.days_left - b.days_left || Number(b.balance_due) - Number(a.balance_due));
}

/** Which reminders were already sent today on this phone (no server writes). */
export function sentKey(branchId: string, day: string): string {
  return `lp-sent-${branchId}-${day}`;
}
