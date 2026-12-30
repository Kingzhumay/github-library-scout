import { useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import type { AppRole } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { hasRowArrays } from "@/lib/version-cache";
import { buildAnalyticsData, type AnalyticsData } from "@/lib/report-builders";
import type { Daily } from "@/lib/daily-report";
import { useDailyRemote } from "@/lib/daily-report-query";

const STALE = 5 * 60 * 1000;
export { windowStart, type AnalyticsData } from "@/lib/report-builders";

/** Owners always pass; staff need staff_permissions.can_view_analytics. */
export function useAnalyticsPermission(role: AppRole | null) {
  return useQuery({
    queryKey: ["analytics", "permission", role],
    enabled: role === "owner" || role === "staff",
    staleTime: STALE,
    queryFn: async (): Promise<boolean> => {
      if (role === "owner") return true;
      const supabase = getSupabase();
      if (!supabase) return false;
      const { data, error } = await supabase
        .from("staff_permissions")
        .select("can_view_analytics")
        .maybeSingle();
      if (error) throw error;
      return (data as { can_view_analytics: boolean } | null)?.can_view_analytics === true;
    },
  });
}

/** Saved analytics copy must have all six lists. */
const isAnalytics = hasRowArrays([
  "payments",
  "expenses",
  "students",
  "left",
  "running",
  "current",
]) as (d: unknown) => d is AnalyticsData;

/** Old direct read (phone copy + version check): used only when the Worker can't answer. */
function directAnalytics(branchId: string): Promise<AnalyticsData> {
  return versioned({
    branchId,
    lists: ["payments", "expenses", "students", "bookings"],
    sub: `analytics:${branchId}:${todayIST()}`,
    isData: isAnalytics,
    fetcher: async (): Promise<AnalyticsData> => {
      const supabase = getSupabase();
      if (!supabase)
        return { payments: [], expenses: [], students: [], left: [], running: [], current: [] };
      return buildAnalyticsData(supabase, branchId, todayIST());
    },
  });
}

/**
 * Step 6.7: the analytics report is built once a day (Worker + Cloudflare cache) and kept on
 * the phone for the day. Refresh builds it again. `builtAt` = when it was built.
 */
export function useAnalyticsData(branchId: string | undefined, enabled: boolean) {
  const remote = useDailyRemote();
  return useQuery({
    queryKey: ["analytics", branchId],
    enabled: !!branchId && enabled,
    staleTime: STALE,
    queryFn: (): Promise<Daily<AnalyticsData>> =>
      remote("analytics", branchId!, isAnalytics, () => directAnalytics(branchId!)),
  });
}
