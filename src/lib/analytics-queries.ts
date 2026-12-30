import { useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import {
  TREND_MONTHS,
  lastMonths,
  type AnalyticsExpense,
  type AnalyticsPayment,
  type AnalyticsStudent,
  type LeftBooking,
} from "@/lib/analytics-helpers";
import type { AppRole } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { hasRowArrays } from "@/lib/version-cache";

const STALE = 5 * 60 * 1000;
const MAX_ROWS = 10000;

/** First day of the oldest trend month; one fetch covers every range and the trend. */
export const windowStart = (today: string) => `${lastMonths(today, TREND_MONTHS)[0]}-01`;

/** Owners always pass; staff need staff_permissions.can_view_analytics. */
export function useAnalyticsPermission(role: AppRole | null) {
  return useQuery({
    queryKey: ["analytics", "permission", role],
    enabled: role === "owner" || role === "staff",
    staleTime: STALE,
    queryFn: async (): Promise<boolean> => {
      if (role === "owner") return true;
      const supabase = getSupabase();
      if (!supabase) return false;
      const { data, error } = await supabase
        .from("staff_permissions")
        .select("can_view_analytics")
        .maybeSingle();
      if (error) throw error;
      return (data as { can_view_analytics: boolean } | null)?.can_view_analytics === true;
    },
  });
}

export type AnalyticsData = {
  payments: AnalyticsPayment[];
  expenses: AnalyticsExpense[];
  students: AnalyticsStudent[];
  left: LeftBooking[];
  running: { seat_id: string | null; slot_mask: number }[];
  /** Students with an active booking today or later (rejoined students are not "left"). */
  current: string[];
};

/** Saved analytics copy must have all six lists. */
const isAnalytics = hasRowArrays([
  "payments",
  "expenses",
  "students",
  "left",
  "running",
  "current",
]) as (d: unknown) => d is AnalyticsData;

export function useAnalyticsData(branchId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["analytics", branchId],
    enabled: !!branchId && enabled,
    staleTime: STALE,
    queryFn: (): Promise<AnalyticsData> =>
      versioned({
        branchId: branchId!,
        lists: ["payments", "expenses", "students", "bookings"],
        sub: `analytics:${branchId}:${todayIST()}`,
        isData: isAnalytics,
        fetcher: async (): Promise<AnalyticsData> => {
          const empty: AnalyticsData = {
            payments: [],
            expenses: [],
            students: [],
            left: [],
            running: [],
            current: [],
          };
          const supabase = getSupabase();
          if (!supabase) return empty;
          const today = todayIST();
          const from = windowStart(today);
          // Staff without fee / expense rights get empty lists from RLS, not an error.
          const [p, e, s, l, r, c] = await Promise.all([
            supabase
              .from("payments")
              .select("amount, mode, paid_on")
              .eq("branch_id", branchId!)
              .gte("paid_on", from)
              .lte("paid_on", today)
              .limit(MAX_ROWS),
            supabase
              .from("expenses")
              .select("amount, spent_on, category")
              .eq("branch_id", branchId!)
              .gte("spent_on", from)
              .lte("spent_on", today)
              .limit(MAX_ROWS),
            supabase
              .from("students")
              .select("joined_on, status, target_exam")
              .eq("branch_id", branchId!)
              .is("deleted_at", null)
              .limit(MAX_ROWS),
            supabase
              .from("bookings")
              .select("student_id, start_date, end_date")
              .eq("branch_id", branchId!)
              .eq("status", "left")
              .gte("end_date", from)
              .lte("start_date", today)
              .limit(MAX_ROWS),
            supabase
              .from("bookings")
              .select("seat_id, slot_mask")
              .eq("branch_id", branchId!)
              .eq("status", "active")
              .lte("start_date", today)
              .gte("end_date", today)
              .limit(5000),
            supabase
              .from("bookings")
              .select("student_id")
              .eq("branch_id", branchId!)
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
            current: [
              ...new Set(((c.data ?? []) as { student_id: string }[]).map((x) => x.student_id)),
            ],
          };
        },
      }),
  });
}
