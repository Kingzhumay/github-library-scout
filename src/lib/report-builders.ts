/**
 * Step 6.7 — the reads behind the owner / staff reports, shared by the browser (fallback)
 * and the Worker (daily report, `reports.functions.ts`). Plain Supabase reads only, no React:
 * the caller's client decides what RLS lets them see.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  TREND_MONTHS,
  lastMonths,
  type AnalyticsExpense,
  type AnalyticsPayment,
  type AnalyticsStudent,
  type LeftBooking,
} from "@/lib/analytics-helpers";
import { buildMonthReport, type MonthReport } from "@/lib/library-insights";

const MAX_ROWS = 10000;

/** First day of the oldest trend month; one fetch covers every range and the trend. */
export const windowStart = (today: string) => `${lastMonths(today, TREND_MONTHS)[0]}-01`;

export type AnalyticsData = {
  payments: AnalyticsPayment[];
  expenses: AnalyticsExpense[];
  students: AnalyticsStudent[];
  left: LeftBooking[];
  running: { seat_id: string | null; slot_mask: number }[];
  /** Students with an active booking today or later (rejoined students are not "left"). */
  current: string[];
};

export type LastMonthReport = MonthReport & { profit: number; seats: number; filled: number };

/** Analytics page: 6 reads (payments, expenses, students, left / running / current bookings). */
export async function buildAnalyticsData(
  supabase: SupabaseClient,
  branchId: string,
  today: string,
): Promise<AnalyticsData> {
  const from = windowStart(today);
  // Staff without fee / expense rights get empty lists from RLS, not an error.
  const [p, e, s, l, r, c] = await Promise.all([
    supabase
      .from("payments")
      .select("amount, mode, paid_on")
      .eq("branch_id", branchId)
      .gte("paid_on", from)
      .lte("paid_on", today)
      .limit(MAX_ROWS),
    supabase
      .from("expenses")
      .select("amount, spent_on, category")
      .eq("branch_id", branchId)
      .gte("spent_on", from)
      .lte("spent_on", today)
      .limit(MAX_ROWS),
    supabase
      .from("students")
      .select("joined_on, status, target_exam")
      .eq("branch_id", branchId)
      .is("deleted_at", null)
      .limit(MAX_ROWS),
    supabase
      .from("bookings")
      .select("student_id, start_date, end_date")
      .eq("branch_id", branchId)
      .eq("status", "left")
      .gte("end_date", from)
      .lte("start_date", today)
      .limit(MAX_ROWS),
    supabase
      .from("bookings")
      .select("seat_id, slot_mask")
      .eq("branch_id", branchId)
      .eq("status", "active")
      .lte("start_date", today)
      .gte("end_date", today)
      .limit(5000),
    supabase
      .from("bookings")
      .select("student_id")
      .eq("branch_id", branchId)
      .eq("status", "active")
      .gte("end_date", today)
      .limit(MAX_ROWS),
  ]);
  for (const res of [p, e, s, l, r, c]) if (res.error) throw res.error;
  return {
    payments: (p.data ?? []) as AnalyticsPayment[],
    expenses: (e.data ?? []) as AnalyticsExpense[],
    students: (s.data ?? []) as AnalyticsStudent[],
    left: (l.data ?? []) as LeftBooking[],
    running: (r.data ?? []) as AnalyticsData["running"],
    current: [...new Set(((c.data ?? []) as { student_id: string }[]).map((x) => x.student_id))],
  };
}

/** Last-month report (Analytics → Monthly report): 6 small reads. */
export async function buildLastMonthReport(
  supabase: SupabaseClient,
  branchId: string,
  m: { start: string; end: string },
): Promise<LastMonthReport> {
  const [p, e, j, l, s, r] = await Promise.all([
    supabase
      .from("payments")
      .select("amount, mode")
      .eq("branch_id", branchId)
      .gte("paid_on", m.start)
      .lte("paid_on", m.end)
      .limit(10000),
    supabase
      .from("expenses")
      .select("amount")
      .eq("branch_id", branchId)
      .gte("spent_on", m.start)
      .lte("spent_on", m.end)
      .limit(5000),
    supabase
      .from("students")
      .select("id", { count: "exact", head: true })
      .eq("branch_id", branchId)
      .is("deleted_at", null)
      .gte("joined_on", m.start)
      .lte("joined_on", m.end),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("branch_id", branchId)
      .eq("status", "left")
      .gte("end_date", m.start)
      .lte("end_date", m.end),
    supabase.from("seats").select("id", { count: "exact", head: true }).eq("branch_id", branchId),
    supabase
      .from("bookings")
      .select("seat_id")
      .eq("branch_id", branchId)
      .eq("status", "active")
      .lte("start_date", m.end)
      .gte("end_date", m.end)
      .limit(5000),
  ]);
  if (p.error) throw p.error;
  const base = buildMonthReport({
    payments: (p.data ?? []) as { amount: number; mode: string }[],
    expenses: (e.data ?? []) as { amount: number }[],
    joined: j.count ?? 0,
    left: l.count ?? 0,
  });
  const filled = new Set(
    ((r.data ?? []) as { seat_id: string | null }[]).map((x) => x.seat_id).filter(Boolean),
  ).size;
  return { ...base, seats: s.count ?? 0, filled };
}
