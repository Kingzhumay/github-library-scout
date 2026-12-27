import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import type { LibraryActivity } from "@/lib/library-insights";

/** Until 20261227120000_library_notes_activity_live.sql runs, the table / function is missing. */
export function isMissingInsights(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err &&
    (["42P01", "42883", "PGRST202", "PGRST205"].includes(err.code ?? "") ||
      /library_notes|lp_library_activity/.test(err.message ?? ""))
  );
}

export type LibraryNote = { org_id: string; note: string; follow_up_on: string | null };

/** All follow-up notes (one short row per library). null = migration pending. */
export function useLibraryNotes() {
  return useQuery({
    queryKey: ["libraries", "notes"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Map<string, LibraryNote> | null> => {
      const supabase = getSupabase();
      if (!supabase) return new Map();
      const { data, error } = await supabase
        .from("library_notes")
        .select("org_id, note, follow_up_on");
      if (error) {
        if (isMissingInsights(error)) return null;
        throw error;
      }
      return new Map(((data ?? []) as LibraryNote[]).map((n) => [n.org_id, n]));
    },
  });
}

/** Last new student / fee entry per library, one RPC. null = migration pending. */
export function useLibraryActivity() {
  return useQuery({
    queryKey: ["libraries", "activity"],
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<Map<string, LibraryActivity> | null> => {
      const supabase = getSupabase();
      if (!supabase) return new Map();
      const { data, error } = await supabase.rpc("lp_library_activity");
      if (error) {
        if (isMissingInsights(error)) return null;
        throw error;
      }
      return new Map(((data ?? []) as LibraryActivity[]).map((a) => [a.org_id, a]));
    },
  });
}

/** Saves (or clears) a library's note. An empty note and no date deletes the row. */
export async function saveLibraryNote(
  orgId: string,
  note: string,
  followUpOn: string | null,
): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) throw new Error("LP_NOT_CONFIGURED");
  const clean = note.trim().slice(0, 300);
  const res =
    !clean && !followUpOn
      ? await supabase.from("library_notes").delete().eq("org_id", orgId)
      : await supabase.from("library_notes").upsert({
          org_id: orgId,
          note: clean,
          follow_up_on: followUpOn || null,
          updated_at: new Date().toISOString(),
        });
  if (res.error)
    throw new Error(isMissingInsights(res.error) ? "LP_MIGRATION_PENDING" : "LP_FAILED");
}

/** Libraries that have paid real money (UPI / cash) at least once → "Paid" badge. */
export function usePaidLibraries() {
  return useQuery({
    queryKey: ["libraries", "paid-ids"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Set<string>> => {
      const supabase = getSupabase();
      if (!supabase) return new Set();
      const { data, error } = await supabase
        .from("plan_history")
        .select("org_id")
        .in("mode", ["upi", "cash"])
        .gt("amount", 0);
      if (error) throw error;
      return new Set((data ?? []).map((r: { org_id: string }) => r.org_id));
    },
  });
}
