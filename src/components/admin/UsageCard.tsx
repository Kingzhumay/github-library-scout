import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { getSupabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/db-errors";
import { formatDateTimeIST } from "@/lib/income-helpers";
import { getUsageMeters } from "@/lib/usage-meters.functions";
import { EstimateCalculatorDialog } from "@/components/admin/EstimateCalculatorDialog";
import type { CurrentUsageSnapshot } from "@/lib/estimate-calculator";
import {
  FREE_DB_BYTES,
  daysUntil,
  formatMeterValue,
  hoursUntil,
  meterPercent,
  type Meter,
  type SourceResult,
} from "@/lib/usage-meters";

/** Supabase Free database limit (lives in usage-meters.ts). Egress can't be read from SQL. */
export { FREE_DB_BYTES };
export const WARN_PCT = 70;

export function usagePercent(bytes: number, limit = FREE_DB_BYTES): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.min(100, Math.round((bytes / limit) * 100));
}

type Usage = { db_bytes: number; libraries: number; students: number };

/** One meter: label, used / limit, bar (red from 70%), and when it resets. */
function MeterRow({
  label,
  used,
  limit,
  unit,
  reset,
  resetAt,
  extra,
}: Omit<Meter, "id"> & { label: string; extra?: string | undefined }) {
  const { t, i18n } = useTranslation();
  const pct = meterPercent(used, limit);
  const warn = pct >= WARN_PCT;
  let resetText: string;
  if (reset === "never" || !resetAt) resetText = t("usage.resetNever");
  else if (reset === "daily_utc")
    resetText = t("usage.resetDaily", {
      time: formatDateTimeIST(resetAt, i18n.language),
      hours: hoursUntil(resetAt),
    });
  else
    resetText = t("usage.resetOn", {
      date: formatDateTimeIST(resetAt, i18n.language),
      days: daysUntil(resetAt),
    });
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">{label}</p>
        <p
          className={cn("shrink-0 text-sm tabular-nums", warn && "text-destructive font-semibold")}
        >
          {t("usage.value", {
            used: formatMeterValue(used, unit),
            limit: formatMeterValue(limit, unit),
            pct,
          })}
        </p>
      </div>
      <div
        className="bg-muted h-2.5 overflow-hidden rounded-full"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={label}
      >
        <div
          className={cn("h-full rounded-full", warn ? "bg-destructive" : "bg-primary")}
          style={{ width: `${Math.max(pct, 2)}%` }}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        {extra ? `${extra} · ` : ""}
        {resetText}
      </p>
    </div>
  );
}

function SourceBlock({ title, result }: { title: string; result: SourceResult | undefined }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3 border-t pt-3">
      <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
        {title}
        {result?.status === "ok" && result.plan ? ` · ${result.plan}` : ""}
      </p>
      {!result ? (
        <p className="text-muted-foreground text-sm">{t("usage.loading")}</p>
      ) : result.status === "not_configured" ? (
        <p className="text-muted-foreground text-sm">
          {t("usage.notConfigured", { names: result.missing.join(", ") })}
        </p>
      ) : result.status === "error" ? (
        <p className="text-destructive text-sm">{t("usage.sourceError", { code: result.code })}</p>
      ) : (
        result.meters.map((m) =>
          m.id === "cf_cpu_errors" ? (
            <p
              key={m.id}
              className={cn(
                "text-xs",
                m.used > 0 ? "text-destructive font-semibold" : "text-muted-foreground",
              )}
            >
              {t("usage.meters.cf_cpu_errors", { count: m.used })}
            </p>
          ) : (
            <MeterRow key={m.id} label={t(`usage.meters.${m.id}`)} {...m} />
          ),
        )
      )}
      {result?.status === "ok" && result.noteKey && (
        <p className="text-muted-foreground text-xs">
          {t(`usage.${result.noteKey}`)}
          {result.dashboardUrl ? (
            <>
              {" "}
              <a
                href={result.dashboardUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline underline-offset-2"
              >
                {t("usage.openDashboard")}
              </a>
            </>
          ) : null}
        </p>
      )}
    </div>
  );
}

/** Super Admin → Settings: database size + every Supabase / Cloudflare free-plan meter. */
export function UsageCard() {
  const { t } = useTranslation();
  const callMeters = useServerFn(getUsageMeters);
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
  const live = useQuery({
    queryKey: ["platform-usage-meters"],
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return null;
      return callMeters({ data: { accessToken } });
    },
  });
  const u = q.data && q.data !== "missing" ? q.data : null;
  const dbBytes = u ? Number(u.db_bytes) : 0;
  const pct = usagePercent(dbBytes);
  const warn = pct >= WARN_PCT;
  const mb = u ? (dbBytes / 1024 / 1024).toFixed(1) : "—";
  const meters = live.data ?? null;
  const anyWarn =
    warn ||
    [meters?.supabase, meters?.cloudflare].some(
      (r) => r?.status === "ok" && r.meters.some((m) => meterPercent(m.used, m.limit) >= WARN_PCT),
    );

  const r2Bytes =
    meters?.cloudflare.status === "ok"
      ? (meters.cloudflare.meters.find((m) => m.id === "cf_r2_storage")?.used ?? 0)
      : 0;
  const liveSnapshot = useMemo<CurrentUsageSnapshot | undefined>(
    () =>
      u
        ? {
            libraries: Number(u.libraries) || 0,
            students: Number(u.students) || 0,
            databaseMB: dbBytes / 1024 / 1024,
            r2StorageGB: r2Bytes / 1024 ** 3,
          }
        : undefined,
    [u, dbBytes, r2Bytes],
  );

  return (
    <section>
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
          {t("usage.title")}
        </h2>
        <div className="flex items-center gap-3">
          <EstimateCalculatorDialog {...(liveSnapshot ? { liveSnapshot } : {})} />
          <button
            type="button"
            onClick={() => {
              void q.refetch();
              void live.refetch();
            }}
            disabled={live.isFetching}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs disabled:opacity-50"
            aria-label={t("usage.refresh")}
          >
            <RefreshCw className={cn("size-3.5", live.isFetching && "animate-spin")} />
            {t("usage.refresh")}
          </button>
        </div>
      </div>
      <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
        {q.data === "missing" ? (
          <p className="text-muted-foreground text-sm">{t("usage.needsMigration")}</p>
        ) : q.isError ? (
          <p className="text-destructive text-sm">{t("usage.error")}</p>
        ) : (
          <MeterRow
            label={t("usage.db")}
            used={dbBytes}
            limit={FREE_DB_BYTES}
            unit="bytes"
            reset="never"
            resetAt={null}
            extra={
              u ? t("usage.counts", { libraries: u.libraries, students: u.students }) : undefined
            }
          />
        )}
        {anyWarn && (
          <p
            role="alert"
            className="bg-destructive/10 text-destructive rounded-xl px-3 py-2 text-sm"
          >
            {t("usage.warn")}
          </p>
        )}
        {live.isError ? (
          <p className="text-destructive border-t pt-3 text-sm">{t("usage.error")}</p>
        ) : (
          <>
            <SourceBlock title={t("usage.supabase")} result={meters?.supabase} />
            <SourceBlock title={t("usage.cloudflare")} result={meters?.cloudflare} />
          </>
        )}
        {meters?.checkedAt && (
          <p className="text-muted-foreground border-t pt-3 text-xs">
            {t("usage.checkedAt", { time: formatDateTimeIST(meters.checkedAt, "en") })}
          </p>
        )}
      </div>
    </section>
  );
}
