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
