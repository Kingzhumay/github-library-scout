import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { todayIST } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import { isMissingDeletedAt } from "@/lib/library-delete";
import {
  GROWTH_SUMMARY_KEY,
  buildGrowthMonths,
  firstDataMonth,
  growthRebuildPlan,
  mergeGrowthSummary,
  monthStartIso,
  parseGrowthSummary,
  serializeGrowthSummary,
  type GrowthHistoryRow,
  type GrowthOrg,
  type GrowthSummary,
} from "@/lib/growth-summary";

/** Step 5.1. Super Admin only; screen (graph) comes in Step 5.2. */
export const GROWTH_QUERY_KEY = ["growth-summary"] as const;
const PAGE = 1000;

type Err = { code?: string; message?: string } | null;
type Result<T> = { data: T | null; error: Err };

/**
 * The few Supabase calls this needs, so tests can pass a fake. Matches supabase-js
 * builders: every step returns something awaitable.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any };

export type GrowthLoad = {
  summary: GrowthSummary;
  /** true = something was rebuilt this time (and a save was tried). */
  rebuilt: boolean;
  /** false = rebuilt but the save failed; the summary shown is still right, it is just not kept. */
  saved: boolean;
};

async function readSaved(supabase: Client): Promise<GrowthSummary | null> {
  const { data, error } = (await supabase
    .from("platform_settings")
    .select("value")
    .eq("key", GROWTH_SUMMARY_KEY)
    .maybeSingle()) as Result<{ value: string | null }>;
  if (error) throw error;
  return parseGrowthSummary(data?.value ?? null);
}

/** Every library, recycle bin too (~75 tiny rows). Falls back when deleted_at doesn't exist yet. */
async function readOrgs(supabase: Client): Promise<GrowthOrg[]> {
  const run = (cols: string) =>
    supabase.from("organizations").select(cols) as PromiseLike<Result<GrowthOrg[]>>;
  let res = await run("id, created_at, plan_expiry, deleted_at");
  if (res.error && isMissingDeletedAt(res.error)) res = await run("id, created_at, plan_expiry");
  if (res.error) throw res.error;
  return res.data ?? [];
}

/** Only UPI / cash rows, only from `from` on (null = all), in pages of 1000. */
async function readHistory(supabase: Client, from: string | null): Promise<GrowthHistoryRow[]> {
  const out: GrowthHistoryRow[] = [];
  for (let start = 0; ; start += PAGE) {
    let q = supabase
      .from("plan_history")
      .select("mode, amount, created_at")
      .in("mode", ["upi", "cash"]);
    if (from) q = q.gte("created_at", monthStartIso(from));
    const { data, error } = (await q
      .order("created_at", { ascending: true })
      .range(start, start + PAGE - 1)) as Result<GrowthHistoryRow[]>;
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/**
 * Saved summary when it was built today; otherwise rebuild only the unfinished month(s)
 * (or everything when nothing usable is saved) and save it back. `force` = Refresh.
 */
export async function loadGrowthSummary(
  supabase: Client,
  opts: { now?: Date; force?: boolean } = {},
): Promise<GrowthLoad> {
  const now = opts.now ?? new Date();
  const today = todayIST(now);
  const saved = await readSaved(supabase);
  const plan = growthRebuildPlan(saved, today, opts.force);
  if (!plan && saved) return { summary: saved, rebuilt: false, saved: true };

  const from = plan?.from ?? null;
  const [orgs, history] = await Promise.all([readOrgs(supabase), readHistory(supabase, from)]);
  const start = from ?? firstDataMonth(orgs, history, today);
  const months = buildGrowthMonths(orgs, history, start, today);
  const summary = mergeGrowthSummary(from ? saved : null, months, start, now);

  const { error } = (await supabase
    .from("platform_settings")
    .upsert(
      { key: GROWTH_SUMMARY_KEY, value: serializeGrowthSummary(summary), is_public: false },
      { onConflict: "key" },
    )) as Result<unknown>;
  return { summary, rebuilt: true, saved: !error };
}

/** Super Admin: monthly summary, 5 min fresh. `refresh()` rebuilds the current month now. */
export function useGrowthSummary(enabled = true) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: GROWTH_QUERY_KEY,
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<GrowthLoad | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      return loadGrowthSummary(supabase);
    },
  });
  const refresh = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) return null;
    const res = await loadGrowthSummary(supabase, { force: true });
    qc.setQueryData(GROWTH_QUERY_KEY, res);
    return res;
  }, [qc]);
  return { ...query, refresh };
}
