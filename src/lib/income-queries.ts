import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import {
  INCOME_PAGE_SIZE,
  type AnnouncementTarget,
  type OrgExpiry,
  type PlanHistoryMode,
  type PlanHistoryType,
  type RevenueRow,
} from "@/lib/income-helpers";
import { isMissingDeletedAt } from "@/lib/library-delete";

const STALE = 5 * 60 * 1000;

/** Libraries that are not in the recycle bin (Step 13C-3); all of them before that migration. */
async function liveOrgs(
  supabase: NonNullable<ReturnType<typeof getSupabase>>,
  cols: string,
  orderBy?: string,
): Promise<{ data: unknown[] | null; error: { message: string } | null }> {
  const run = (c: string) => {
    const q = supabase.from("organizations").select(c);
    return orderBy ? q.order(orderBy) : q;
  };
  const first = await run(`${cols}, deleted_at`);
  if (first.error && isMissingDeletedAt(first.error)) return run(cols);
  if (first.error) return first;
  const rows = (first.data ?? []) as unknown as { deleted_at?: string | null }[];
  return { data: rows.filter((r) => !r.deleted_at), error: null };
}

/** Rows for the metric cards. Small table (one row per subscription payment). */
export function useIncomeStats() {
  return useQuery({
    queryKey: ["income", "stats"],
    staleTime: STALE,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return { history: [] as RevenueRow[], orgs: [] as OrgExpiry[] };
      const [h, o] = await Promise.all([
        supabase.from("plan_history").select("org_id, type, mode, amount, start_date, created_at"),
        liveOrgs(supabase, "id, plan_expiry, created_at"),
      ]);
      if (h.error) throw h.error;
      if (o.error) throw o.error;
      return { history: (h.data ?? []) as RevenueRow[], orgs: (o.data ?? []) as OrgExpiry[] };
    },
  });
}

export type PlanHistoryRow = {
  id: string;
  org_id: string;
  type: PlanHistoryType;
  mode: PlanHistoryMode;
  days: number;
  amount: number | string;
  note: string | null;
  start_date: string;
  end_date: string;
  created_at: string;
  org: { name: string; owner_name: string } | null;
};

export function usePlanHistory(page: number) {
  return useQuery({
    queryKey: ["income", "history", page],
    staleTime: STALE,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [] as PlanHistoryRow[], total: 0 };
      const from = page * INCOME_PAGE_SIZE;
      const { data, error, count } = await supabase
        .from("plan_history")
        .select(
          "id, org_id, type, mode, days, amount, note, start_date, end_date, created_at, org:organizations(name, owner_name)",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(from, from + INCOME_PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as unknown as PlanHistoryRow[], total: count ?? 0 };
    },
  });
}

export type OrgOption = {
  id: string;
  name: string;
  owner_name: string;
  plan_id: string | null;
  plan_expiry: string | null;
};
export type PlanOption = { id: string; name: string; price: number };

export function useSubscriptionOptions(enabled: boolean) {
  return useQuery({
    queryKey: ["income", "options"],
    enabled,
    staleTime: STALE,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return { orgs: [] as OrgOption[], plans: [] as PlanOption[] };
      const [o, p] = await Promise.all([
        liveOrgs(supabase, "id, name, owner_name, plan_id, plan_expiry", "name"),
        supabase.from("plans").select("id, name, price").eq("active", true).order("price"),
      ]);
      if (o.error) throw o.error;
      if (p.error) throw p.error;
      return { orgs: (o.data ?? []) as OrgOption[], plans: (p.data ?? []) as PlanOption[] };
    },
  });
}

export type AnnouncementRow = {
  id: string;
  title: string;
  message: string;
  target: AnnouncementTarget | "selected";
  pinned: boolean;
  expires_at: string | null;
  created_at: string;
  /** 27 Dec banner template; null/missing = plain card. */
  banner?: string | null;
};

export { noBannerColumn };
export const ANNOUNCEMENT_FIELDS = "id, title, message, target, pinned, expires_at, created_at";
const WITH_BANNER = `${ANNOUNCEMENT_FIELDS}, banner`;

/** Missing "banner" column (27 Dec migration not run yet): retry without it. */
function noBannerColumn(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err && (err.code === "42703" || err.code === "PGRST204" || /banner/.test(err.message ?? ""))
  );
}

/** Super admin: every announcement, newest first. */
export function useAllAnnouncements() {
  return useQuery({
    queryKey: ["announcements", "admin"],
    staleTime: STALE,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return [] as AnnouncementRow[];
      const run = (cols: string) =>
        supabase
          .from("announcements")
          .select(cols)
          .order("created_at", { ascending: false })
          .limit(100);
      let { data, error } = await run(WITH_BANNER);
      if (noBannerColumn(error)) ({ data, error } = await run(ANNOUNCEMENT_FIELDS));
      if (error) throw error;
      return (data ?? []) as unknown as AnnouncementRow[];
    },
  });
}

/** Owner/staff: active announcements RLS lets this org see, plus which ones it has read. */
export function useMyAnnouncements(orgId: string | undefined) {
  return useQuery({
    queryKey: ["announcements", "mine", orgId],
    enabled: !!orgId,
    staleTime: STALE,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [] as AnnouncementRow[], read: new Set<string>() };
      const nowIso = new Date().toISOString();
      const run = (cols: string) =>
        supabase
          .from("announcements")
          .select(cols)
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
          .order("created_at", { ascending: false })
          .limit(50);
      const [first, r] = await Promise.all([
        run(WITH_BANNER),
        supabase.from("announcement_reads").select("announcement_id").eq("org_id", orgId!),
      ]);
      let a = first;
      if (noBannerColumn(a.error)) a = await run(ANNOUNCEMENT_FIELDS);
      if (a.error) throw a.error;
      if (r.error) throw r.error;
      return {
        rows: (a.data ?? []) as unknown as AnnouncementRow[],
        read: new Set((r.data ?? []).map((x: { announcement_id: string }) => x.announcement_id)),
      };
    },
  });
}

/** Every subscription entry with the library name, for the CSV download (one query, on tap). */
export async function fetchAllPlanHistory(): Promise<PlanHistoryRow[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const out: PlanHistoryRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("plan_history")
      .select(
        "id, org_id, type, mode, days, amount, note, start_date, end_date, created_at, org:organizations(name, owner_name)",
      )
      .order("created_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as PlanHistoryRow[]));
    if (!data || data.length < 1000) return out;
  }
}
