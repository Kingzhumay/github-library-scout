import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import {
  STUDENT_FIELDS,
  STUDENTS_PAGE_SIZE,
  searchPattern,
  type StudentRow,
  type StudentStatus,
} from "@/lib/student-helpers";
import {
  isObjMap,
  loadWithVersionCheck,
  shortHash,
  type CacheSource,
  type VersionCheck,
} from "@/lib/version-cache";
import { versioned } from "@/lib/versioned-query";
import { STALE_MS } from "@/lib/refresh";

export type StudentView = StudentStatus | "bin";

export type StudentPage = { rows: StudentRow[]; count: number };

/** Phone-copy check: a saved students page must look like this, else it is ignored. */
export function isStudentPage(d: unknown): d is StudentPage {
  if (!d || typeof d !== "object") return false;
  const p = d as { rows?: unknown; count?: unknown };
  return (
    Array.isArray(p.rows) &&
    typeof p.count === "number" &&
    p.rows.every(
      (r) =>
        !!r &&
        typeof (r as StudentRow).id === "string" &&
        typeof (r as StudentRow).name === "string",
    )
  );
}

export type StudentsResult = StudentPage & { source: CacheSource; check: VersionCheck };

async function fetchStudentPage(
  supabase: NonNullable<ReturnType<typeof getSupabase>>,
  branchId: string,
  view: StudentView,
  search: string,
  page: number,
): Promise<StudentPage> {
  let q = supabase
    .from("students")
    .select(STUDENT_FIELDS, { count: "exact" })
    .eq("branch_id", branchId);
  q =
    view === "bin" ? q.not("deleted_at", "is", null) : q.is("deleted_at", null).eq("status", view);
  const pattern = searchPattern(search);
  if (pattern) q = q.or(`name.ilike.${pattern},phone.ilike.${pattern}`);
  const from = page * STUDENTS_PAGE_SIZE;
  const { data, error, count } = await q
    .order(view === "bin" ? "deleted_at" : "name", { ascending: view !== "bin" })
    .range(from, from + STUDENTS_PAGE_SIZE - 1);
  if (error) throw error;
  return { rows: (data ?? []) as StudentRow[], count: count ?? 0 };
}

/**
 * Owner / staff Students list. Step 6.2: pages without a search are kept on the phone with the
 * library's "students" version; reopening after 5 min only asks the tiny version call and
 * downloads again only when a student changed. Searches always come from the server.
 */
export function useStudents(
  branchId: string | undefined,
  view: StudentView,
  search: string,
  page: number,
  orgId?: string | null,
) {
  return useQuery({
    queryKey: ["students", branchId, view, search, page],
    enabled: !!branchId,
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<StudentsResult> => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [], count: 0, source: "server", check: "error" };
      const fetcher = () => fetchStudentPage(supabase, branchId!, view, search, page);
      if (!orgId) return { ...(await fetcher()), source: "server", check: "error" };
      const { data: session } = await supabase.auth.getSession();
      const r = await loadWithVersionCheck({
        client: supabase,
        userId: session.session?.user.id ?? null,
        orgId,
        list: "students",
        sub: `${branchId}:${view}:${page}`,
        cacheable: !searchPattern(search),
        isData: isStudentPage,
        fetcher,
      });
      return { ...r.data, source: r.source, check: r.check };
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
    staleTime: STALE_MS,
    queryFn: (): Promise<Record<string, StudentMoney>> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments", "seats"],
        sub: `money:${branchId}:${shortHash(key.join(","))}`,
        isData: isObjMap<StudentMoney>,
        fetcher: async (): Promise<Record<string, StudentMoney>> => {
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
      }),
  });
}
