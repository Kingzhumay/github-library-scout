import type { BalanceRow, BookingStatus } from "@/lib/booking-helpers";

/**
 * Money a student paid on a booking they no longer use (left / ended early /
 * cancelled) can be carried to a new booking or refunded. Payments rows are
 * the single source of every "collected" total, so carrying money MOVES the
 * existing payment rows to the new booking instead of adding new ones — the
 * same rupee is never counted twice.
 */

export type CreditBooking = Pick<
  BalanceRow,
  | "booking_id"
  | "seat_id"
  | "slot_mask"
  | "start_date"
  | "end_date"
  | "status"
  | "total_due"
  | "paid"
>;

const DAY = 86400000;
const round = (n: number) => Math.round(n * 100) / 100;

/** Whole days from `a` to `b` (b − a). */
export function dayDiff(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / DAY) : 0;
}

/** Inclusive length of a booking in days (at least 1). */
export function bookingDays(b: Pick<CreditBooking, "start_date" | "end_date">): number {
  return Math.max(1, dayDiff(b.start_date, b.end_date) + 1);
}

/**
 * Days of the booking already used by `today`. Today itself is not counted, so a
 * booking made and left on the same day has used 0 days (full credit).
 */
export function usedDays(b: Pick<CreditBooking, "start_date" | "end_date">, today: string): number {
  return Math.min(bookingDays(b), Math.max(0, dayDiff(b.start_date, today)));
}

/** Value of the used days, pro-rata on the booking total. */
export function usedValue(
  b: Pick<CreditBooking, "start_date" | "end_date" | "total_due">,
  today: string,
): number {
  const total = Math.max(0, Number(b.total_due) || 0);
  return Math.round((total * usedDays(b, today)) / bookingDays(b));
}

/** Paid money the student has not used yet on this booking (never negative). */
export function unusedPaid(b: CreditBooking, today: string): number {
  return Math.max(0, round((Number(b.paid) || 0) - usedValue(b, today)));
}

const CLOSED: BookingStatus[] = ["left", "ended", "cancelled"];

/** Closed bookings of a student that still hold unused paid money, newest first. */
export function creditSources(rows: CreditBooking[], today: string, exceptId?: string) {
  return rows
    .filter((r) => r.booking_id !== exceptId && CLOSED.includes(r.status))
    .map((r) => ({ ...r, credit: unusedPaid(r, today) }))
    .filter((r) => r.credit > 0)
    .sort((a, b) => (a.start_date < b.start_date ? 1 : a.start_date > b.start_date ? -1 : 0));
}

export const totalCredit = (sources: { credit: number }[]) =>
  round(sources.reduce((s, r) => s + r.credit, 0));

/** Active bookings of the same student whose dates overlap [start, end]. */
export function overlappingActive<
  T extends Pick<CreditBooking, "booking_id" | "status" | "start_date" | "end_date">,
>(rows: T[], start: string, end: string): T[] {
  return rows.filter((r) => r.status === "active" && r.start_date <= end && r.end_date >= start);
}

export type PaymentPiece = { id: string; amount: number | string };

/** What to do with each payment row to take `amount` out of a booking. */
export type PaymentPlan = {
  /** Whole payment rows that move (or are removed for a refund). */
  whole: string[];
  /** One payment row that is cut: it keeps `keep`, `take` goes. */
  split: { id: string; keep: number; take: number } | null;
  /** Amount actually covered (≤ requested, ≤ paid). */
  covered: number;
};

/**
 * Takes `amount` from the payments of a booking, newest first. Whole rows are
 * moved when they fit; the last one is split. The sum is never changed.
 */
export function planPayments(payments: PaymentPiece[], amount: number): PaymentPlan {
  let left = round(Math.max(0, amount));
  const whole: string[] = [];
  let split: PaymentPlan["split"] = null;
  for (const p of payments) {
    if (left <= 0) break;
    const a = round(Number(p.amount) || 0);
    if (a <= 0) continue;
    if (a <= left) {
      whole.push(p.id);
      left = round(left - a);
    } else {
      split = { id: p.id, keep: round(a - left), take: left };
      left = 0;
    }
  }
  return { whole, split, covered: round(Math.max(0, amount) - left) };
}

/** Spreads `amount` over credit sources, newest first. */
export function spreadCredit<T extends { booking_id: string; credit: number }>(
  sources: T[],
  amount: number,
): { booking_id: string; take: number }[] {
  let left = round(Math.max(0, amount));
  const out: { booking_id: string; take: number }[] = [];
  for (const s of sources) {
    if (left <= 0) break;
    const take = round(Math.min(left, s.credit));
    if (take > 0) out.push({ booking_id: s.booking_id, take });
    left = round(left - take);
  }
  return out;
}
