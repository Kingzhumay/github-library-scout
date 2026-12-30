import { useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadDailyReport, type Daily, type DailyReportKind } from "@/lib/daily-report";
import { getDailyReport } from "@/lib/reports.functions";
import { getSupabase } from "@/lib/supabase";
import { freshLoadsActive } from "@/lib/version-cache";

/**
 * Step 6.7 — load one daily report: phone copy for today → Worker (Cloudflare cache) → direct.
 * A Refresh (header button, pull-down, Analytics Refresh) runs inside `withFreshLoads`, which
 * makes this build the report again.
 */
export function useDailyRemote() {
  const call = useServerFn(getDailyReport);
  return useCallback(
    async <T>(
      kind: DailyReportKind,
      branchId: string,
      isData: (d: unknown) => d is T,
      direct: () => Promise<T>,
    ): Promise<Daily<T>> => {
      const supabase = getSupabase();
      let session: { access_token: string; user: { id: string } } | null = null;
      try {
        session = (await supabase?.auth.getSession())?.data.session ?? null;
      } catch {
        session = null;
      }
      return loadDailyReport({
        userId: session?.user.id ?? null,
        kind,
        branchId,
        force: freshLoadsActive(),
        isData,
        remote: session
          ? (fresh) => call({ data: { accessToken: session.access_token, branchId, kind, fresh } })
          : null,
        direct,
      });
    },
    [call],
  );
}
