import { isNetworkError, offlineStudents, rememberStudents } from "@/lib/offline-fees";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import {
  BALANCE_FIELDS,
  PAYMENTS_PAGE_SIZE,
  monthStart,
  type BalanceRow,
  type PaymentMode,
  type PaymentRow,
} from "@/lib/booking-helpers";
import { searchPattern } from "@/lib/student-helpers";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { isNum, isRows, isRowsPage } from "@/lib/version-cache";

const STALE = 5 * 60 * 1000;
const ATTENTION = "balance_due.gt.0,days_left.lte.0";

export type DueRow = BalanceRow & {
  student: { name: string; phone: string | null } | null;
  seat_no: string | null;
};

/** Active bookings with unpaid balance or an expired end date, with student + seat. */
export function useDues(branchId: string | undefined) {
  return useQuery({
    queryKey: ["dues", branchId],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<DueRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments", "students", "seats"],
        sub: `dues:${branchId}:${todayIST()}`,
        isData: isRows<DueRow>,
        fetcher: async (): Promise<DueRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("booking_balances")
            .select(BALANCE_FIELDS)
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .or(ATTENTION)
            .order("days_left")
            .limit(500);
          if (error) throw error;
          const rows = (data ?? []) as BalanceRow[];
          const studentIds = [...new Set(rows.map((r) => r.student_id))];
          const seatIds = [...new Set(rows.map((r) => r.seat_id).filter(Boolean))] as string[];
          const [st, se] = await Promise.all([
            studentIds.length
              ? supabase.from("students").select("id, name, phone").in("id", studentIds)
              : Promise.resolve({ data: [], error: null }),
            seatIds.length
              ? supabase.from("seats").select("id, seat_no").in("id", seatIds)
              : Promise.resolve({ data: [], error: null }),
          ]);
          if (st.error) throw st.error;
          if (se.error) throw se.error;
          const students = new Map(
            ((st.data ?? []) as { id: string; name: string; phone: string | null }[]).map((s) => [
              s.id,
              s,
            ]),
          );
          const seats = new Map(
            ((se.data ?? []) as { id: string; seat_no: string }[]).map((s) => [s.id, s.seat_no]),
          );
          return rows.map((r) => ({
            ...r,
            student: students.get(r.student_id) ?? null,
            seat_no: r.seat_id ? (seats.get(r.seat_id) ?? null) : null,
          }));
        },
      }),
  });
}

/** Number shown on the red Fees badge. */
export function useAttentionCount(branchId: string | undefined) {
  return useQuery({
    queryKey: ["dues", branchId, "count"],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<number> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments"],
        sub: `attention:${branchId}:${todayIST()}`,
        isData: isNum,
        fetcher: async (): Promise<number> => {
          const supabase = getSupabase();
          if (!supabase) return 0;
          const { count, error } = await supabase
            .from("booking_balances")
            .select("booking_id", { count: "exact", head: true })
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .or(ATTENTION);
          if (error) throw error;
          return count ?? 0;
        },
      }),
  });
}

export function useMonthCollected(branchId: string | undefined) {
  return useQuery({
    queryKey: ["payments", branchId, "month"],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<number> =>
      versioned({
        branchId: branchId!,
        lists: ["payments"],
        sub: `month-total:${branchId}:${monthStart(todayIST())}`,
        isData: isNum,
        fetcher: async (): Promise<number> => {
          const supabase = getSupabase();
          if (!supabase) return 0;
          const { data, error } = await supabase
            .from("payments")
            .select("amount")
            .eq("branch_id", branchId!)
            .gte("paid_on", monthStart(todayIST()))
            .limit(5000);
          if (error) throw error;
          return ((data ?? []) as { amount: number }[]).reduce((s, p) => s + Number(p.amount), 0);
        },
      }),
  });
}

export function usePayments(
  branchId: string | undefined,
  mode: PaymentMode | "all",
  search: string,
  page: number,
) {
  return useQuery({
    queryKey: ["payments", branchId, "list", mode, search, page],
    enabled: !!branchId,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: (): Promise<{ rows: PaymentRow[]; count: number }> =>
      versioned({
        branchId: branchId!,
        lists: ["payments", "students"],
        sub: `list:${branchId}:${mode}:${page}`,
        cacheable: !searchPattern(search),
        isData: isRowsPage<PaymentRow>,
        fetcher: async (): Promise<{ rows: PaymentRow[]; count: number }> => {
          const supabase = getSupabase();
          if (!supabase) return { rows: [], count: 0 };
          const pattern = searchPattern(search);
          let q = supabase
            .from("payments")
            .select(
              `id, student_id, booking_id, amount, mode, paid_on, invoice_no, period_from, period_to, student:students${pattern ? "!inner" : ""}(name, phone)`,
              { count: "exact" },
            )
            .eq("branch_id", branchId!);
          if (mode !== "all") q = q.eq("mode", mode);
          if (pattern)
            q = q.or(`name.ilike.${pattern},phone.ilike.${pattern}`, {
              referencedTable: "students",
            });
          const from = page * PAYMENTS_PAGE_SIZE;
          const { data, error, count } = await q
            .order("created_at", { ascending: false })
            .range(from, from + PAYMENTS_PAGE_SIZE - 1);
          if (error) throw error;
          return { rows: (data ?? []) as unknown as PaymentRow[], count: count ?? 0 };
        },
      }),
  });
}

export type StudentLite = {
  id: string;
  name: string;
  phone: string | null;
  thumb_path?: string | null;
  photo_path?: string | null;
};

/** Active students for pickers (20 at a time, filtered by name/mobile). */
export function useStudentPicker(branchId: string | undefined, search: string, enabled = true) {
  return useQuery({
    queryKey: ["students", branchId, "picker", search],
    enabled: !!branchId && enabled,
    staleTime: STALE,
    placeholderData: keepPreviousData,
    // 27 Dec: runs offline too, answering from the list saved on this phone.
    networkMode: "always",
    queryFn: async (): Promise<StudentLite[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        return offlineStudents(branchId!, search);
      let q = supabase
        .from("students")
        .select("id, name, phone, thumb_path, photo_path")
        .eq("branch_id", branchId!)
        .is("deleted_at", null)
        .eq("status", "active");
      const pattern = searchPattern(search);
      if (pattern) q = q.or(`name.ilike.${pattern},phone.ilike.${pattern}`);
      const { data, error } = await q.order("name").limit(20);
      if (error) {
        if (isNetworkError(error)) return offlineStudents(branchId!, search);
        throw error;
      }
      rememberStudents(branchId!, (data ?? []) as StudentLite[]);
      return (data ?? []) as StudentLite[];
    },
  });
}

/** A student's active bookings with their balances (for the payment dialog). */
export function useStudentBalances(studentId: string | undefined) {
  return useQuery({
    queryKey: ["dues", "student", studentId],
    enabled: !!studentId,
    // Step 6.5 exception: payment dialog dues must be right before taking money. 1 student, only while open.
    staleTime: 30 * 1000,
    queryFn: async (): Promise<BalanceRow[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("booking_balances")
        .select(BALANCE_FIELDS)
        .eq("student_id", studentId!)
        .eq("status", "active")
        .order("end_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as BalanceRow[];
    },
  });
}

/** Library (organization) name for receipts. */
export function useLibraryName(orgId: string | undefined) {
  return useQuery({
    queryKey: ["org-name", orgId],
    enabled: !!orgId,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<string> => {
      const supabase = getSupabase();
      if (!supabase) return "";
      const { data, error } = await supabase
        .from("organizations")
        .select("name")
        .eq("id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return (data as { name: string } | null)?.name ?? "";
    },
  });
}
