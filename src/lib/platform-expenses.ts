import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { isMissingTable } from "@/lib/backup";
import type { ExpenseValues } from "@/components/settings/ExpenseFormDialog";
import { STALE_MS } from "@/lib/refresh";

/** Super Admin's own business costs (table `platform_expenses`). */
export const PLATFORM_EXPENSE_CATEGORIES = [
  "hosting",
  "domain",
  "marketing",
  "salary",
  "software",
  "phone",
  "travel",
  "other",
] as const;

export type PlatformExpense = ExpenseValues & { id: string; created_at: string };

export function platformCategoryKey(c: string): string {
  return (PLATFORM_EXPENSE_CATEGORIES as readonly string[]).includes(c) ? c : "other";
}

/** Missing table = the 26 Dec migration isn't run yet. */
export class NeedsMigration extends Error {}

export function usePlatformExpenses(enabled = true) {
  return useQuery({
    queryKey: ["platform-expenses"],
    enabled,
    staleTime: STALE_MS,
    retry: (n, err) => !(err instanceof NeedsMigration) && n < 2,
    queryFn: async (): Promise<PlatformExpense[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("platform_expenses")
        .select("id, category, amount, mode, spent_on, note, created_at")
        .order("spent_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) {
        if (isMissingTable(error)) throw new NeedsMigration();
        throw error;
      }
      return ((data ?? []) as PlatformExpense[]).map((r) => ({ ...r, amount: Number(r.amount) }));
    },
  });
}

export function usePlatformExpenseActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ["platform-expenses"] });
  return {
    save: async (v: ExpenseValues, id?: string): Promise<boolean> => {
      const supabase = getSupabase();
      if (!supabase) return false;
      const q = id
        ? supabase.from("platform_expenses").update(v).eq("id", id)
        : supabase.from("platform_expenses").insert(v);
      const { error } = await q;
      if (error) return false;
      await done();
      return true;
    },
    remove: async (id: string): Promise<boolean> => {
      const supabase = getSupabase();
      if (!supabase) return false;
      const { error } = await supabase.from("platform_expenses").delete().eq("id", id);
      if (error) return false;
      await done();
      return true;
    },
  };
}

/** Sum of rows whose `spent_on` falls in month "YYYY-MM". */
export function monthTotal(rows: { amount: number | string; spent_on: string }[], ym: string) {
  return rows.reduce((s, r) => (r.spent_on.startsWith(ym) ? s + Number(r.amount) : s), 0);
}

export function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

export function lastYms(today: string, n = 6): string[] {
  const cur = today.slice(0, 7);
  return Array.from({ length: n }, (_, i) => shiftYm(cur, i - (n - 1)));
}
