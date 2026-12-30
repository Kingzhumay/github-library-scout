import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import {
  BALANCE_FIELDS,
  monthStart,
  type BalanceRow,
  type PaymentMode,
} from "@/lib/booking-helpers";
import { EXPENSES_PAGE_SIZE, type ExpenseRow } from "@/lib/home-helpers";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { isNum, isRows, isRowsPage } from "@/lib/version-cache";

// Step 6.5: 5 min like every list (was 1 min). Refresh / pull-down loads at once.
const STALE = 5 * 60 * 1000;

export function useActiveStudentCount(branchId: string | undefined) {
  return useQuery({
    queryKey: ["students", branchId, "active-count"],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<number> =>
      versioned({
        branchId: branchId!,
        lists: ["students"],
        sub: `active-count:${branchId}`,
        isData: isNum,
        fetcher: async (): Promise<number> => {
          const supabase = getSupabase();
          if (!supabase) return 0;
          const { count, error } = await supabase
            .from("students")
            .select("id", { count: "exact", head: true })
            .eq("branch_id", branchId!)
            .is("deleted_at", null)
            .eq("status", "active");
          if (error) throw error;
          return count ?? 0;
        },
      }),
  });
}

/** Active bookings running today (for occupancy). */
export function useRunningBookings(branchId: string | undefined) {
  return useQuery({
    queryKey: ["bookings", branchId, "running"],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<{ seat_id: string | null; slot_mask: number }[]> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings"],
        sub: `running:${branchId}:${todayIST()}`,
        isData: isRows<{ seat_id: string | null; slot_mask: number }>,
        fetcher: async (): Promise<{ seat_id: string | null; slot_mask: number }[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const today = todayIST();
          const { data, error } = await supabase
            .from("bookings")
            .select("seat_id, slot_mask")
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .lte("start_date", today)
            .gte("end_date", today)
            .limit(5000);
          if (error) throw error;
          return (data ?? []) as { seat_id: string | null; slot_mask: number }[];
        },
      }),
  });
}

export type DueSoonRow = BalanceRow & { student: { name: string; phone: string | null } | null };

/** Active bookings ending within `days` days (today included). */
export function useDueSoon(branchId: string | undefined, days = 3) {
  return useQuery({
    queryKey: ["dues", branchId, "soon", days],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<DueSoonRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments", "students"],
        sub: `soon:${branchId}:${days}:${todayIST()}`,
        isData: isRows<DueSoonRow>,
        fetcher: async (): Promise<DueSoonRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("booking_balances")
            .select(BALANCE_FIELDS)
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .gte("days_left", 0)
            .lte("days_left", days)
            .order("days_left")
            .limit(50);
          if (error) throw error;
          const rows = (data ?? []) as BalanceRow[];
          const ids = [...new Set(rows.map((r) => r.student_id))];
          if (!ids.length) return [];
          const st = await supabase.from("students").select("id, name, phone").in("id", ids);
          if (st.error) throw st.error;
          const map = new Map(
            ((st.data ?? []) as { id: string; name: string; phone: string | null }[]).map((s) => [
              s.id,
              s,
            ]),
          );
          return rows.map((r) => ({ ...r, student: map.get(r.student_id) ?? null }));
        },
      }),
  });
}

export type TodayPayment = {
  id: string;
  amount: number;
  mode: PaymentMode;
  invoice_no: string | null;
  student: { name: string } | null;
};

export function useTodayPayments(branchId: string | undefined) {
  return useQuery({
    queryKey: ["payments", branchId, "today"],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<TodayPayment[]> =>
      versioned({
        branchId: branchId!,
        lists: ["payments", "students"],
        sub: `today:${branchId}:${todayIST()}`,
        isData: isRows<TodayPayment>,
        fetcher: async (): Promise<TodayPayment[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("payments")
            .select("id, amount, mode, invoice_no, student:students(name)")
            .eq("branch_id", branchId!)
            .eq("paid_on", todayIST())
            .order("created_at", { ascending: false })
            .limit(20);
          if (error) throw error;
          return (data ?? []) as unknown as TodayPayment[];
        },
      }),
  });
}

/** Super Admin WhatsApp number (public platform setting). */
export function useAdminContact() {
  return useQuery({
    queryKey: ["admin-contact"],
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<string | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", "admin_contact_number")
        .maybeSingle();
      if (error) return null;
      return (data as { value: string | null } | null)?.value ?? null;
    },
  });
}

/** All expenses of one month "YYYY-MM" (default: this month) for totals and breakdown. */
export function useMonthExpenses(branchId: string | undefined, enabled = true, ym?: string) {
  return useQuery({
    queryKey: ["expenses", branchId, "month", ym ?? "current"],
    enabled: !!branchId && enabled,
    staleTime: STALE,
    queryFn: (): Promise<ExpenseRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["expenses"],
        sub: `month:${branchId}:${ym ?? monthStart(todayIST())}`,
        isData: isRows<ExpenseRow>,
        fetcher: async (): Promise<ExpenseRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const start = ym ? `${ym}-01` : monthStart(todayIST());
          const [y, m] = start.split("-").map(Number) as [number, number];
          const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
          const { data, error } = await supabase
            .from("expenses")
            .select("id, branch_id, category, amount, mode, spent_on, note")
            .eq("branch_id", branchId!)
            .gte("spent_on", start)
            .lt("spent_on", next)
            .order("spent_on", { ascending: false })
            .limit(5000);
          if (error) throw error;
          return (data ?? []) as ExpenseRow[];
        },
      }),
  });
}

export function useExpenses(
  branchId: string | undefined,
  category: string,
  page: number,
  enabled = true,
  ym?: string,
) {
  return useQuery({
    queryKey: ["expenses", branchId, "list", category, page, ym ?? "all"],
    enabled: !!branchId && enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: (): Promise<{ rows: ExpenseRow[]; count: number }> =>
      versioned({
        branchId: branchId!,
        lists: ["expenses"],
        sub: `list:${branchId}:${category}:${page}:${ym ?? "all"}`,
        isData: isRowsPage<ExpenseRow>,
        fetcher: async (): Promise<{ rows: ExpenseRow[]; count: number }> => {
          const supabase = getSupabase();
          if (!supabase) return { rows: [], count: 0 };
          let q = supabase
            .from("expenses")
            .select("id, branch_id, category, amount, mode, spent_on, note", { count: "exact" })
            .eq("branch_id", branchId!);
          if (category !== "all") q = q.eq("category", category);
          if (ym) {
            const [y, m] = ym.split("-").map(Number) as [number, number];
            q = q
              .gte("spent_on", `${ym}-01`)
              .lt("spent_on", new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10));
          }
          const from = page * EXPENSES_PAGE_SIZE;
          const { data, error, count } = await q
            .order("spent_on", { ascending: false })
            .order("id")
            .range(from, from + EXPENSES_PAGE_SIZE - 1);
          if (error) throw error;
          return { rows: (data ?? []) as ExpenseRow[], count: count ?? 0 };
        },
      }),
  });
}
