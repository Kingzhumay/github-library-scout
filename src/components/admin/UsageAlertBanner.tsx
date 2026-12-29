import { skipToken, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { getUsageAlert, type AlertMeterId } from "@/lib/usage-alerts";
import type { UsageMeters } from "@/lib/usage-meters";

type PlatformUsage = { db_bytes: number } | "missing" | null;

/**
 * Step 2.1: banner at the top of the Super Admin dashboard when a free-plan meter
 * crosses 70% (amber) or 90% (red). Reads ONLY data already in the query cache
 * (loaded by Settings → Free plan usage). No extra calls: both queries are skipToken.
 */
export function UsageAlertBanner() {
  const { t } = useTranslation();
  const usage = useQuery<PlatformUsage>({ queryKey: ["platform-usage"], queryFn: skipToken });
  const live = useQuery<UsageMeters | null>({
    queryKey: ["platform-usage-meters"],
    queryFn: skipToken,
  });
  const dbBytes = usage.data && usage.data !== "missing" ? usage.data.db_bytes : null;
  const alert = getUsageAlert({ dbBytes, meters: live.data ?? null });
  if (!alert) return null;

  const label = (id: AlertMeterId) => (id === "db" ? t("usage.db") : t(`usage.meters.${id}`));
  const list = alert.items.map((i) => `${label(i.id)} ${i.pct}%`).join(", ");
  const red = alert.level === "red";
  return (
    <div
      role="alert"
      data-testid="usage-alert-banner"
      data-level={alert.level}
      className={cn(
        "flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm",
        red
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{t(red ? "usageAlert.redTitle" : "usageAlert.amberTitle")}</p>
        <p>{t("usageAlert.list", { list })}</p>
        <Link to="/admin/settings" className="inline-block font-semibold underline">
          {t("usageAlert.open")}
        </Link>
      </div>
    </div>
  );
}
