import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { getSupabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/db-errors";

/** Supabase Free database limit. Egress (5 GB/month) can't be read from SQL. */
export const FREE_DB_BYTES = 500 * 1024 * 1024;
export const WARN_PCT = 70;

export function usagePercent(bytes: number, limit = FREE_DB_BYTES): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.min(100, Math.round((bytes / limit) * 100));
}

type Usage = { db_bytes: number; libraries: number; students: number };

/** Super Admin → Settings: database size vs the free 500 MB, warning from 70%. */
export function UsageCard() {
  const { t } = useTranslation();
  const q = useQuery({
    queryKey: ["platform-usage"],
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<Usage | "missing" | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase.rpc("lp_platform_usage");
      if (error) {
        if (isMissingFunction(error)) return "missing";
        throw error;
      }
      return data as Usage;
    },
  });
  const u = q.data && q.data !== "missing" ? q.data : null;
  const pct = u ? usagePercent(Number(u.db_bytes)) : 0;
  const warn = pct >= WARN_PCT;
  const mb = u ? (Number(u.db_bytes) / 1024 / 1024).toFixed(1) : "—";

  return (
    <section>
      <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
        {t("usage.title")}
      </h2>
      <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
        {q.data === "missing" ? (
          <p className="text-muted-foreground text-sm">{t("usage.needsMigration")}</p>
        ) : q.isError ? (
          <p className="text-destructive text-sm">{t("usage.error")}</p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold">{t("usage.db")}</p>
              <p className="text-sm tabular-nums">{t("usage.dbValue", { mb, pct })}</p>
            </div>
            <div
              className="bg-muted h-2.5 overflow-hidden rounded-full"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              aria-label={t("usage.db")}
            >
              <div
                className={cn("h-full rounded-full", warn ? "bg-destructive" : "bg-primary")}
                style={{ width: `${Math.max(pct, 2)}%` }}
              />
            </div>
            {u && (
              <p className="text-muted-foreground text-xs">
                {t("usage.counts", { libraries: u.libraries, students: u.students })}
              </p>
            )}
            {warn && (
              <p
                role="alert"
                className="bg-destructive/10 text-destructive rounded-xl px-3 py-2 text-sm"
              >
                {t("usage.warn")}
              </p>
            )}
          </>
        )}
        <p className="text-muted-foreground border-t pt-3 text-xs">{t("usage.egressHelp")}</p>
      </div>
    </section>
  );
}
