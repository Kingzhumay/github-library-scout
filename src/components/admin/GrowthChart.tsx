import { Loader2, RefreshCw, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ymLabel } from "@/components/settings/MonthStepper";
import { formatINR } from "@/lib/booking-helpers";
import {
  formatBuiltAt,
  growthTotals,
  growthWindow,
  type GrowthRange,
  type GrowthSummary,
} from "@/lib/growth-summary";
import { useGrowthSummary } from "@/lib/growth-summary-queries";
import { MONEY_HEX } from "@/lib/money-tone";
import { cn } from "@/lib/utils";

/**
 * Step 5.2: Super Admin → Income growth graph. Reads only the saved 5.1 summary
 * (no new maths, no extra reads when it was built today). Refresh = rebuild this month now.
 */
const NEW_HEX = "#6366f1";
const LEFT_HEX = MONEY_HEX.expense;

const tooltipStyle = {
  borderRadius: 12,
  border: "none",
  background: "var(--card)",
  color: "var(--foreground)",
  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
  fontSize: 12,
};

const short = (n: number) =>
  n >= 100000
    ? `${Math.round(n / 1000) / 100}L`
    : n >= 1000
      ? `${Math.round(n / 100) / 10}k`
      : String(n);

export type GrowthChartViewProps = {
  summary: GrowthSummary | null;
  loading?: boolean;
  error?: boolean;
  notSaved?: boolean;
  refreshing?: boolean;
  onRefresh: () => void;
  onRetry?: () => void;
};

/** Pure view, so tests can render it without Supabase. */
export function GrowthChartView({
  summary,
  loading,
  error,
  notSaved,
  refreshing,
  onRefresh,
  onRetry,
}: GrowthChartViewProps) {
  const { t, i18n } = useTranslation();
  const [range, setRange] = useState<GrowthRange>(12);
  const months = useMemo(() => growthWindow(summary?.months ?? [], range), [summary, range]);
  const data = months.map((m) => ({ ...m, label: ymLabel(m.month, i18n.language, "short") }));
  const totals = growthTotals(months);
  const updated = formatBuiltAt(summary?.builtAt, i18n.language);

  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4" aria-labelledby="growth-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="growth-title" className="flex items-center gap-2 text-base font-semibold">
            <TrendingUp className="size-4" aria-hidden />
            {t("growthChart.title")}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs" data-testid="growth-updated">
            {updated ? t("growthChart.lastUpdated", { time: updated }) : t("growthChart.never")}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={refreshing || loading}
          aria-label={t("growthChart.refresh")}
        >
          {refreshing ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="size-4" aria-hidden />
          )}
          {refreshing ? t("growthChart.refreshing") : t("growthChart.refresh")}
        </Button>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : error ? (
        <div className="mt-4 space-y-2">
          <p className="text-destructive text-sm">{t("growthChart.loadError")}</p>
          {onRetry && (
            <Button size="sm" variant="outline" onClick={onRetry}>
              {t("libraries.retry")}
            </Button>
          )}
        </div>
      ) : months.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm">{t("growthChart.empty")}</p>
      ) : (
        <>
          <div
            className="bg-muted mt-3 inline-flex rounded-xl p-1 text-xs"
            role="group"
            aria-label={t("growthChart.range")}
          >
            {([6, 12, "all"] as const).map((r) => (
              <button
                key={String(r)}
                type="button"
                aria-pressed={range === r}
                onClick={() => setRange(r)}
                className={cn(
                  "rounded-lg px-3 py-1.5 font-medium",
                  range === r ? "bg-card shadow-sm" : "text-muted-foreground",
                )}
              >
                {r === "all" ? t("growthChart.all") : t("growthChart.months", { count: r })}
              </button>
            ))}
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
            <Stat label={t("growthChart.new")} value={String(totals.newLibraries)} />
            <Stat label={t("growthChart.left")} value={String(totals.left)} />
            <Stat
              label={t("growthChart.net")}
              value={(totals.net > 0 ? "+" : "") + totals.net}
              tone={totals.net < 0 ? "text-rose-600 dark:text-rose-400" : undefined}
            />
            <Stat label={t("growthChart.earnings")} value={formatINR(totals.earnings)} />
          </dl>

          <div className="text-muted-foreground mt-4 flex gap-4 text-xs">
            <Legend color="bg-indigo-500" label={t("growthChart.new")} />
            <Legend color="bg-rose-500" label={t("growthChart.left")} />
          </div>
          <div className="mt-1 h-48 w-full" role="img" aria-label={t("growthChart.librariesAria")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 4, left: -20, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  width={36}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                  contentStyle={tooltipStyle}
                />
                <Bar
                  dataKey="newLibraries"
                  name={t("growthChart.new")}
                  fill={NEW_HEX}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={16}
                />
                <Bar
                  dataKey="left"
                  name={t("growthChart.left")}
                  fill={LEFT_HEX}
                  fillOpacity={0.85}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={16}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="text-muted-foreground mt-4 flex gap-4 text-xs">
            <Legend color="bg-emerald-500" label={t("growthChart.earnings")} />
          </div>
          <div className="mt-1 h-40 w-full" role="img" aria-label={t("growthChart.earningsAria")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  tickFormatter={short}
                  width={44}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                  contentStyle={tooltipStyle}
                  formatter={(v: number) => [formatINR(v), t("growthChart.earnings")]}
                />
                <Bar
                  dataKey="earnings"
                  name={t("growthChart.earnings")}
                  fill={MONEY_HEX.income}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="text-muted-foreground mt-3 text-xs">{t("growthChart.help")}</p>
          {notSaved && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
              {t("growthChart.notSaved")}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string | undefined }) {
  return (
    <div className="bg-muted rounded-xl p-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("text-sm font-bold", tone)}>{value}</dd>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-full", color)} aria-hidden />
      {label}
    </span>
  );
}

/** Connected card for the Income page. */
export function GrowthChart() {
  const { t } = useTranslation();
  const q = useGrowthSummary();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await q.refresh();
      if (res) toast(t("growthChart.refreshed"));
    } catch {
      toast.error(t("growthChart.loadError"));
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <GrowthChartView
      summary={q.data?.summary ?? null}
      loading={q.isLoading}
      error={q.isError}
      notSaved={q.data ? !q.data.saved : false}
      refreshing={refreshing}
      onRefresh={onRefresh}
      onRetry={() => void q.refetch()}
    />
  );
}
