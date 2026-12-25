import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import {
  STUDENT_FIELDS,
  STUDENTS_PAGE_SIZE,
  searchPattern,
  type StudentRow,
  type StudentStatus,
} from "@/lib/student-helpers";

export type StudentView = StudentStatus | "bin";

export function useStudents(
  branchId: string | undefined,
  view: StudentView,
  search: string,
  page: number,
) {
  return useQuery({
    queryKey: ["students", branchId, view, search, page],
    enabled: !!branchId,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<{ rows: StudentRow[]; count: number }> => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [], count: 0 };
      let q = supabase
        .from("students")
        .select(STUDENT_FIELDS, { count: "exact" })
        .eq("branch_id", branchId!);
      q =
        view === "bin"
          ? q.not("deleted_at", "is", null)
          : q.is("deleted_at", null).eq("status", view);
      const pattern = searchPattern(search);
      if (pattern) q = q.or(`name.ilike.${pattern},phone.ilike.${pattern}`);
      const from = page * STUDENTS_PAGE_SIZE;
      const { data, error, count } = await q
        .order(view === "bin" ? "deleted_at" : "name", { ascending: view !== "bin" })
        .range(from, from + STUDENTS_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as StudentRow[], count: count ?? 0 };
    },
  });
}

export type StudentMoney = {
  paid: number;
  due: number;
  seat: string | null;
  locker: number;
  till: string | null;
  bookings: number;
};

/** Per student on the current page: total paid, due, current seat, locker, valid till. */
export function useStudentMoney(branchId: string | undefined, ids: string[]) {
  const key = [...ids].sort();
  return useQuery({
    queryKey: ["dues", "student-money", branchId, key],
    enabled: !!branchId && key.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<Record<string, StudentMoney>> => {
      const supabase = getSupabase();
      if (!supabase) return {};
      const [bk, bal] = await Promise.all([
        supabase
          .from("bookings")
          .select("id, student_id, locker_fee, status, end_date, seat:seats(seat_no)")
          .in("student_id", key)
          .neq("status", "cancelled")
          .limit(1000),
        supabase
          .from("booking_balances")
          .select("booking_id, student_id, paid, balance_due, status")
          .in("student_id", key)
          .limit(1000),
      ]);
      if (bk.error) throw bk.error;
      if (bal.error) throw bal.error;
      const out: Record<string, StudentMoney> = {};
      const get = (id: string) =>
        (out[id] ??= { paid: 0, due: 0, seat: null, locker: 0, till: null, bookings: 0 });
      for (const b of (bk.data ?? []) as unknown as {
        student_id: string;
        locker_fee: number;
        status: string;
        end_date: string;
        seat: { seat_no: string } | null;
      }[]) {
        const m = get(b.student_id);
        m.bookings += 1;
        if (b.status !== "active") continue;
        m.locker += Number(b.locker_fee) || 0;
        if (!m.till || b.end_date > m.till) {
          m.till = b.end_date;
          m.seat = b.seat?.seat_no ?? m.seat;
        }
      }
      for (const r of (bal.data ?? []) as {
        student_id: string;
        paid: number;
        balance_due: number;
        status: string;
      }[]) {
        const m = get(r.student_id);
        m.paid += Number(r.paid) || 0;
        if (r.status === "active") m.due += Math.max(0, Number(r.balance_due) || 0);
      }
      return out;
    },
  });
}
