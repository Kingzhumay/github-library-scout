import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/db-errors";
import { STALE_MS } from "@/lib/refresh";

/**
 * Step 8.4c — per student of a branch: "shared phone" yes / no and "Phone changed on".
 * One small RPC (`lp_student_phones`, 8.4a) per branch, cached 5 min like every list;
 * only students that ever had a phone come back (~0–85 tiny rows). Never a device hash.
 */
export type StudentPhoneInfo = { shared: boolean; changedOn: string | null };
export type StudentPhones = { map: Record<string, StudentPhoneInfo>; missing: boolean };

/** timestamptz → IST date "YYYY-MM-DD" (for `formatDate`); odd → null. */
export function istDay(ts: unknown): string | null {
  if (typeof ts !== "string") return null;
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/** RPC rows → map by student id; bad rows skipped. */
export function parseStudentPhones(rows: unknown): Record<string, StudentPhoneInfo> {
  const out: Record<string, StudentPhoneInfo> = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    const o = r as { student_id?: unknown; shared_phone?: unknown; phone_changed_at?: unknown };
    if (typeof o.student_id !== "string") continue;
    out[o.student_id] = { shared: o.shared_phone === true, changedOn: istDay(o.phone_changed_at) };
  }
  return out;
}

export const studentPhonesKey = (branchId: string | undefined) => ["student-phones", branchId];

export function useStudentPhones(branchId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: studentPhonesKey(branchId),
    enabled: !!branchId && enabled,
    staleTime: STALE_MS,
    queryFn: async (): Promise<StudentPhones> => {
      const supabase = getSupabase();
      if (!supabase || !branchId) return { map: {}, missing: false };
      const { data, error } = await supabase.rpc("lp_student_phones", { p_branch: branchId });
      // 8.4a SQL not run yet → no labels (nothing breaks).
      if (error) {
        if (isMissingFunction(error)) return { map: {}, missing: true };
        throw error;
      }
      return { map: parseStudentPhones(data), missing: false };
    },
  });
}

/** Allowed values of `branches.students_per_phone` (8.4a check 1–3). */
export const STUDENTS_PER_PHONE = [1, 2, 3] as const;
export const isStudentsPerPhone = (n: unknown): n is 1 | 2 | 3 => n === 1 || n === 2 || n === 3;
