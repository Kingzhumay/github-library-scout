import { addDays } from "@/lib/admin-data";
import type { PaymentMode } from "@/lib/booking-helpers";
import type { ShiftRow } from "@/lib/seat-helpers";

export const ANALYTICS_RANGES = ["this", "last", "3m", "6m"] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

/** Months shown in the collection trend. */
export const TREND_MONTHS = 6;

export type AnalyticsPayment = { amount: number | string; mode: PaymentMode; paid_on: string };
export type AnalyticsExpense = { amount: number | string; spent_on: string; category?: string };
export type AnalyticsStudent = {
  joined_on: string;
  status: "active" | "left";
  target_exam: string | null;
};
export type LeftBooking = { student_id: string; start_date: string; end_date: string };

/** "2026-12" shifted by `delta` months. */
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

/** Last day (YYYY-MM-DD) of a YYYY-MM month. */
export function monthEnd(ym: string): string {
  return addDays(`${shiftMonth(ym, 1)}-01`, -1);
}

/** Inclusive IST date bounds for a range; `today` is YYYY-MM-DD in IST. */
export function rangeBounds(range: AnalyticsRange, today: string): { from: string; to: string } {
  const ym = today.slice(0, 7);
  switch (range) {
    case "last": {
      const prev = shiftMonth(ym, -1);
      return { from: `${prev}-01`, to: monthEnd(prev) };
    }
    case "3m":
      return { from: `${shiftMonth(ym, -2)}-01`, to: today };
    case "6m":
      return { from: `${shiftMonth(ym, -5)}-01`, to: today };
    default:
      return { from: `${ym}-01`, to: today };
  }
}

/** Oldest month first, ending with the current month. */
export function lastMonths(today: string, n = TREND_MONTHS): string[] {
  const ym = today.slice(0, 7);
  return Array.from({ length: n }, (_, i) => shiftMonth(ym, i - (n - 1)));
}

const inRange = (d: string, from: string, to: string) => d >= from && d <= to;
const money = (v: number | string) => Number(v) || 0;
const round2 = (v: number) => Math.round(v * 100) / 100;

export function filterPayments(rows: AnalyticsPayment[], from: string, to: string) {
  return rows.filter((r) => inRange(r.paid_on, from, to));
}

export function filterExpenses(rows: AnalyticsExpense[], from: string, to: string) {
  return rows.filter((r) => inRange(r.spent_on, from, to));
}

export function total(rows: { amount: number | string }[]): number {
  return round2(rows.reduce((s, r) => s + money(r.amount), 0));
}

export function netProfit(collected: number, spent: number) {
  const net = round2(collected - spent);
  return { net, positive: net >= 0 };
}

/** Cash vs UPI with whole-number percentages that add up to 100 (0/0 when nothing). */
export function modeSplit(rows: Pick<AnalyticsPayment, "amount" | "mode">[]) {
  let cash = 0;
  let upi = 0;
  for (const r of rows) {
    if (r.mode === "cash") cash += money(r.amount);
    else upi += money(r.amount);
  }
  const sum = cash + upi;
  const cashPct = sum > 0 ? Math.round((cash / sum) * 100) : 0;
  return {
    cash: round2(cash),
    upi: round2(upi),
    cashPct,
    upiPct: sum > 0 ? 100 - cashPct : 0,
  };
}

/** Collection ÷ booked seats, rounded to the rupee; 0 when no seats are booked. */
export function avgSeatRevenue(collected: number, bookedSeats: number): number {
  if (bookedSeats <= 0) return 0;
  return Math.round(collected / bookedSeats);
}

/** Distinct seats with an active booking (general bookings have no seat). */
export function bookedSeatCount(bookings: { seat_id: string | null }[]): number {
  return new Set(bookings.map((b) => b.seat_id).filter(Boolean)).size;
}

export function newAdmissions(students: AnalyticsStudent[], from: string, to: string): number {
  return students.filter((s) => inRange(s.joined_on, from, to)).length;
}

/**
 * Students who left in the range. The schema has no "left on" date, so this
 * counts distinct students with a booking marked "left" that overlaps the range.
 */
export function leftInRange(
  rows: LeftBooking[],
  from: string,
  to: string,
  stillHere: Iterable<string> = [],
): number {
  // A student who left and was booked again (or re-added for testing) has not left.
  const back = new Set(stillHere);
  return new Set(
    rows
      .filter((r) => r.start_date <= to && r.end_date >= from && !back.has(r.student_id))
      .map((r) => r.student_id),
  ).size;
}

export type TrendPoint = { month: string; collected: number; spent: number };

export function monthlyTrend(
  payments: Pick<AnalyticsPayment, "amount" | "paid_on">[],
  expenses: AnalyticsExpense[],
  months: string[],
): TrendPoint[] {
  const map = new Map<string, TrendPoint>(
    months.map((m) => [m, { month: m, collected: 0, spent: 0 }]),
  );
  for (const p of payments) {
    const pt = map.get(p.paid_on.slice(0, 7));
    if (pt) pt.collected += money(p.amount);
  }
  for (const e of expenses) {
    const pt = map.get(e.spent_on.slice(0, 7));
    if (pt) pt.spent += money(e.amount);
  }
  return months.map((m) => {
    const pt = map.get(m)!;
    return { month: m, collected: round2(pt.collected), spent: round2(pt.spent) };
  });
}

/** Largest value in the trend (at least 1) so bars can be scaled. */
export function trendMax(points: TrendPoint[]): number {
  return Math.max(1, ...points.flatMap((p) => [p.collected, p.spent]));
}

export type ShiftOccupancy = { bit: number; name: string; occupied: number; pct: number };

/** Seats taken per shift today; a booking counts in every shift its slot_mask covers. */
export function shiftOccupancy(
  shifts: Pick<ShiftRow, "bit" | "name">[],
  bookings: { seat_id: string | null; slot_mask: number }[],
  totalSeats: number,
): ShiftOccupancy[] {
  return [...shifts]
    .sort((a, b) => a.bit - b.bit)
    .map((s) => {
      const ids = new Set<string>();
      for (const b of bookings) if (b.seat_id && (b.slot_mask & s.bit) !== 0) ids.add(b.seat_id);
      const occupied = ids.size;
      const pct = totalSeats > 0 ? Math.min(100, Math.round((occupied / totalSeats) * 100)) : 0;
      return { bit: s.bit, name: s.name, occupied, pct };
    });
}

export type ExamSlice = { exam: string | null; count: number; pct: number };

/** Active students by target exam (case-insensitive), biggest first; blank → null. */
export function examBreakdown(students: AnalyticsStudent[]): ExamSlice[] {
  const active = students.filter((s) => s.status === "active");
  const map = new Map<string, { label: string | null; count: number }>();
  for (const s of active) {
    const raw = s.target_exam?.trim() ?? "";
    const key = raw ? raw.toUpperCase() : "";
    const cur = map.get(key) ?? { label: raw ? raw.toUpperCase() : null, count: 0 };
    cur.count += 1;
    map.set(key, cur);
  }
  const n = active.length;
  return [...map.values()]
    .map((v) => ({ exam: v.label, count: v.count, pct: n ? Math.round((v.count / n) * 100) : 0 }))
    .sort((a, b) => b.count - a.count || (a.exam === null ? 1 : b.exam === null ? -1 : 0));
}

/** Plan gate: plans without an "analytics" key keep standard access. */
export function planAllowsAnalytics(features: Record<string, unknown> | null | undefined): boolean {
  return features?.["analytics"] !== false;
}
