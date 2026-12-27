import { Link, createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Copy,
  IndianRupee,
  Download,
  Loader2,
  MessageCircle,
  Plus,
  Sparkles,
  TrendingUp,
  Trash2,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, selectClass } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR, toAmount, whatsappUrl } from "@/lib/booking-helpers";
import {
  DURATION_PRESETS,
  INCOME_PAGE_SIZE,
  PLAN_HISTORY_MODES,
  PLAN_HISTORY_TYPES,
  activeLibraryIncome,
  activeSubscriptions,
  backfillStart,
  monthRevenue,
  revenueTotal,
  subscriptionEnd,
  subscriptionStart,
  trialCount,
  type PlanHistoryMode,
  type PlanHistoryType,
} from "@/lib/income-helpers";
import { DeleteSubscriptionDialog } from "@/components/admin/DeleteSubscriptionDialog";
import {
  usePlanHistory,
  type PlanHistoryRow,
  useIncomeStats,
  fetchAllPlanHistory,
  useSubscriptionOptions,
} from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { TONE, profitTone, type Tone } from "@/lib/money-tone";
import {
  conversionFunnel,
  downloadText,
  funnelPercent,
  toCsv,
  type Funnel,
} from "@/lib/library-insights";
import { ymLabel } from "@/components/settings/MonthStepper";
import { NeedsMigration, lastYms, monthTotal, usePlatformExpenses } from "@/lib/platform-expenses";
import { IncomeMeter } from "@/components/charts/IncomeMeter";
import { CHART_COLORS, Donut, IncomeSpentChart } from "@/components/charts/MoneyCharts";
import { averageOr } from "@/lib/meter-helpers";

export const Route = createFileRoute("/admin/income")({
  head: () => ({
    meta: [
      { title: "Analytics & Income | LibraryPro" },
      { name: "description", content: "Income from library plans." },
      { property: "og:title", content: "Income | LibraryPro" },
      { property: "og:description", content: "Income from library plans." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Metric({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof IndianRupee;
  label: string;
  value: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={cn("bg-card shadow-soft rounded-[20px] p-4", tone && TONE[tone].card)}>
      <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-full",
            tone ? TONE[tone].icon : "bg-muted",
          )}
        >
          <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        </span>
        {label}
      </div>
      <p className={cn("mt-2 text-2xl font-bold tracking-tight", tone && TONE[tone].text)}>
        {value}
      </p>
    </div>
  );
}

function FunnelCard({ funnel }: { funnel: Funnel }) {
  const { t } = useTranslation();
  const rows = [
    {
      label: t("sa27.funnel.trials"),
      done: funnel.trialsPaid,
      of: funnel.trials,
    },
    {
      label: t("sa27.funnel.signups"),
      done: funnel.signupsPaid,
      of: funnel.signups,
    },
  ];
  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4" aria-labelledby="funnel-title">
      <h2
        id="funnel-title"
        className="text-muted-foreground flex items-center gap-2 text-xs font-medium"
      >
        <Sparkles className="size-4" strokeWidth={1.75} aria-hidden />
        {t("sa27.funnel.title")}
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label}>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm">{r.label}</p>
              <p className="text-2xl font-bold tracking-tight">{funnelPercent(r.done, r.of)}%</p>
            </div>
            <div className="bg-muted mt-2 h-2 overflow-hidden rounded-full">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${funnelPercent(r.done, r.of)}%` }}
              />
            </div>
            <p className="text-muted-foreground mt-1 text-xs">
              {t("sa27.funnel.ofLine", { done: r.done, of: r.of })}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Page() {
  const { t, i18n } = useTranslation();
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const stats = useIncomeStats();
  const history = usePlanHistory(page);
  const [deleting, setDeleting] = useState<PlanHistoryRow | null>(null);
  // Active library without a recorded payment: record the money for its running plan.
  const [backfillOrg, setBackfillOrg] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const h = stats.data?.history ?? [];
    const o = stats.data?.orgs ?? [];
    return {
      total: revenueTotal(h),
      month: monthRevenue(h),
      active: activeSubscriptions(o),
      trial: trialCount(o, h),
      funnel: conversionFunnel(h, o),
    };
  }, [stats.data]);

  const pexp = usePlatformExpenses();
  const money = useMemo(() => {
    const h = stats.data?.history ?? [];
    const e = pexp.data ?? [];
    const now = todayIST().slice(0, 7);
    const spentAll = e.reduce((sum, r) => sum + Number(r.amount), 0);
    const spentMonth = monthTotal(e, now);
    const trend = lastYms(todayIST()).map((ym) => ({
      ym,
      income: monthRevenue(h, ym),
      spent: monthTotal(e, ym),
    }));
    return { spentAll, spentMonth, trend };
  }, [stats.data, pexp.data]);
  const expensesReady = !(pexp.error instanceof NeedsMigration);
  const options = useSubscriptionOptions(true);

  const activeLibs = useMemo(
    () =>
      activeLibraryIncome(
        options.data?.orgs ?? [],
        stats.data?.history ?? [],
        options.data?.plans ?? [],
      ),
    [options.data, stats.data],
  );

  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    try {
      const all = await fetchAllPlanHistory();
      const csv = toCsv(
        [
          t("sa27.csv.date"),
          t("sa27.csv.library"),
          t("sa27.csv.owner"),
          t("sa27.csv.type"),
          t("sa27.csv.mode"),
          t("sa27.csv.amount"),
          t("sa27.csv.days"),
          t("sa27.csv.from"),
          t("sa27.csv.to"),
          t("sa27.csv.note"),
        ],
        all.map((r) => [
          todayIST(new Date(r.created_at)),
          r.org?.name ?? "",
          r.org?.owner_name ?? "",
          t(`income.type.${r.type}`),
          t(`income.mode.${r.mode}`),
          Number(r.amount),
          r.days,
          r.start_date,
          r.end_date,
          r.note ?? "",
        ]),
      );
      downloadText(`librarypro-income-${todayIST()}.csv`, csv);
      toast(t("sa27.csv.done", { count: all.length }));
    } catch {
      toast.error(t("income.loadError"));
    } finally {
      setExporting(false);
    }
  };

  const rows = history.data?.rows ?? [];
  const total = history.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / INCOME_PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("aIncome.title")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("aIncome.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={exporting}
            onClick={() => void exportCsv()}
            className="min-h-11 rounded-full px-4"
          >
            {exporting ? (
              <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
            ) : (
              <Download strokeWidth={1.75} aria-hidden />
            )}
            {t("sa27.csv.button")}
          </Button>
          <Button
            onClick={() => setOpen(true)}
            className="bg-brand-gradient text-brand-foreground shadow-glow min-h-11 rounded-full px-5"
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("income.record")}
          </Button>
        </div>
      </div>

      {stats.isError ? (
        <div className="bg-card shadow-soft rounded-[20px] px-6 py-8 text-center">
          <p className="text-destructive text-sm">{t("income.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => stats.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {stats.isLoading ? (
            Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-[20px]" />
            ))
          ) : (
            <>
              <Metric
                icon={IndianRupee}
                label={t("income.total")}
                value={formatINR(metrics.total)}
                tone="income"
              />
              <Metric
                icon={TrendingUp}
                label={t("income.month")}
                value={formatINR(metrics.month)}
                tone="income"
              />
              <Metric
                icon={BadgeCheck}
                label={t("income.active")}
                value={metrics.active}
                tone="info"
              />
              <Metric
                icon={Sparkles}
                label={t("income.trial")}
                value={metrics.trial}
                tone="trial"
              />
            </>
          )}
        </div>
      )}

      {!stats.isLoading && !stats.isError && <FunnelCard funnel={metrics.funnel} />}

      {!stats.isLoading && !stats.isError && (
        <section className="grid gap-3 lg:grid-cols-3">
          <div className="bg-card shadow-soft rounded-[20px] p-4 lg:col-span-1">
            <div className="text-muted-foreground flex items-center gap-2 text-xs font-medium">
              <Wallet className="size-4" strokeWidth={1.75} aria-hidden />
              {t("aIncome.profitMonth")}
            </div>
            <p
              className={cn(
                "mt-2 text-3xl font-bold tracking-tight",
                TONE[profitTone(metrics.month - money.spentMonth)].text,
              )}
            >
              {formatINR(metrics.month - money.spentMonth)}
            </p>
            <div className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("income.month")}</span>
                <span className={cn("font-semibold", TONE.income.text)}>
                  {formatINR(metrics.month)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("aIncome.spentMonth")}</span>
                <span className={cn("font-semibold", expensesReady && TONE.expense.text)}>
                  {expensesReady ? formatINR(money.spentMonth) : "—"}
                </span>
              </div>
              <div className="flex justify-between border-t pt-1">
                <span className="text-muted-foreground">{t("aIncome.profitAll")}</span>
                <span
                  className={cn(
                    "font-semibold",
                    TONE[profitTone(metrics.total - money.spentAll)].text,
                  )}
                >
                  {formatINR(metrics.total - money.spentAll)}
                </span>
              </div>
            </div>
            <Link
              to="/admin/expenses"
              className="text-primary mt-3 inline-flex min-h-10 items-center text-sm font-semibold"
            >
              {expensesReady ? t("aIncome.openExpenses") : t("dbUpdate.title")} →
            </Link>
          </div>
          <div className="bg-card shadow-soft rounded-[20px] p-4 lg:col-span-2">
            <p className="text-muted-foreground text-xs font-medium">{t("aIncome.trend")}</p>
            <div className="mt-2">
              <IncomeSpentChart
                data={money.trend.map((p) => ({
                  label: ymLabel(p.ym, i18n.language, "short"),
                  income: p.income,
                  spent: p.spent,
                }))}
                incomeLabel={t("aIncome.income")}
                spentLabel={t("menu.expenses")}
                profitLabel={t("x26.profit")}
              />
            </div>
          </div>
        </section>
      )}

      {!stats.isLoading && !stats.isError && (
        <section className="grid gap-3 lg:grid-cols-2">
          <IncomeMeter
            title={t("x26.meter.adminTitle")}
            help={t("x26.meter.adminHelp")}
            countLabel={t("x26.meter.libraries")}
            feeLabel={t("x26.meter.planPrice")}
            initialCount={metrics.active}
            initialFee={averageOr(
              (options.data?.plans ?? []).map((p) => p.price),
              499,
            )}
            capacity={Math.max(50, (stats.data?.orgs.length ?? 0) * 2)}
          />
          <div className="bg-card shadow-soft rounded-[20px] p-4">
            <p className="text-muted-foreground mb-3 text-xs font-medium">{t("x26.byType")}</p>
            {metrics.total > 0 ? (
              <Donut
                centerLabel={formatINR(metrics.total)}
                data={(["paid", "paid_trial"] as const).map((ty, i) => ({
                  name: t(`income.type.${ty}`),
                  value: (stats.data?.history ?? [])
                    .filter((r) => r.type === ty && r.mode !== "free")
                    .reduce((sum, r) => sum + Number(r.amount), 0),
                  color: CHART_COLORS[i]!,
                }))}
              />
            ) : (
              <p className="text-muted-foreground text-sm">{t("x26.noIncome")}</p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2 text-center text-xs">
              <div className="bg-muted rounded-xl p-2">
                <p className="text-muted-foreground">{t("x26.libsTotal")}</p>
                <p className="text-sm font-bold">{stats.data?.orgs.length ?? 0}</p>
              </div>
              <div className="bg-muted rounded-xl p-2">
                <p className="text-muted-foreground">{t("x26.libsExpired")}</p>
                <p className="text-sm font-bold">
                  {Math.max(0, (stats.data?.orgs.length ?? 0) - metrics.active)}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {!stats.isLoading && !stats.isError && (
        <ActiveLibraries
          loading={options.isLoading}
          libs={activeLibs}
          onRecord={(id) => setBackfillOrg(id)}
        />
      )}

      <section className="space-y-3" aria-labelledby="income-history">
        <h2 id="income-history" className="text-lg font-semibold">
          {t("income.history")}
        </h2>
        {history.isLoading ? (
          <Skeleton className="h-48 rounded-[20px]" />
        ) : history.isError ? (
          <div className="bg-card shadow-soft rounded-[20px] px-6 py-8 text-center">
            <p className="text-destructive text-sm">{t("income.loadError")}</p>
            <Button
              variant="outline"
              className="mt-4 min-h-11 rounded-full"
              onClick={() => history.refetch()}
            >
              {t("libraries.retry")}
            </Button>
          </div>
        ) : total === 0 ? (
          <div className="bg-card shadow-soft rounded-[20px] px-6 py-10 text-center">
            <CalendarClock
              className="text-muted-foreground mx-auto size-8"
              strokeWidth={1.75}
              aria-hidden
            />
            <p className="text-muted-foreground mt-3 text-sm">{t("income.empty")}</p>
          </div>
        ) : (
          <div className="bg-card shadow-soft relative overflow-x-auto rounded-[20px]">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-muted-foreground text-xs">
                <tr className="border-b">
                  <th className="px-4 py-3 font-medium">{t("income.col.date")}</th>
                  <th className="px-4 py-3 font-medium">{t("income.col.library")}</th>
                  <th className="px-4 py-3 font-medium">{t("income.col.type")}</th>
                  <th className="px-4 py-3 text-right font-medium">{t("income.col.amount")}</th>
                  <th className="px-4 py-3 font-medium">{t("income.col.mode")}</th>
                  <th className="px-4 py-3 font-medium">{t("income.col.validity")}</th>
                  <th className="px-4 py-3 font-medium">{t("income.col.note")}</th>
                  <th className="px-4 py-3">
                    <span className="sr-only">{t("income.del.title")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatDate(todayIST(new Date(r.created_at)), i18n.language)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{r.org?.name ?? "—"}</p>
                      <p className="text-muted-foreground text-xs">{r.org?.owner_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
                          r.type === "paid" ? "bg-primary text-primary-foreground" : "bg-muted",
                        )}
                      >
                        {t(`income.type.${r.type}`)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                      {formatINR(toAmount(r.amount))}
                    </td>
                    <td className="px-4 py-3">{t(`income.mode.${r.mode}`)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {formatDate(r.start_date, i18n.language)} –{" "}
                      {formatDate(r.end_date, i18n.language)}
                      <p className="text-muted-foreground text-xs">
                        {t("income.daysCount", { count: r.days })}
                      </p>
                    </td>
                    <td className="text-muted-foreground max-w-[200px] truncate px-4 py-3">
                      {r.note || "—"}
                    </td>
                    <td className="px-2 py-3 text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-destructive size-10 rounded-full"
                        aria-label={t("income.del.aria", { name: r.org?.name ?? "" })}
                        onClick={() => setDeleting(r)}
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav
            className="flex items-center justify-center gap-3"
            aria-label={t("libraries.pagination")}
          >
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeft strokeWidth={1.75} aria-hidden />
              {t("libraries.prev")}
            </Button>
            <span className="text-muted-foreground text-sm">
              {t("libraries.pageOf", { page: page + 1, pages })}
            </span>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={page + 1 >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("libraries.next")}
              <ChevronRight strokeWidth={1.75} aria-hidden />
            </Button>
          </nav>
        )}
      </section>

      <RecordSubscriptionDialog open={open} onOpenChange={setOpen} />
      <RecordSubscriptionDialog
        open={!!backfillOrg}
        backfillOrgId={backfillOrg}
        onOpenChange={(o) => !o && setBackfillOrg(null)}
      />
      <DeleteSubscriptionDialog row={deleting} onOpenChange={(o) => !o && setDeleting(null)} />
    </div>
  );
}

function ActiveLibraries({
  loading,
  libs,
  onRecord,
}: {
  loading: boolean;
  libs: ReturnType<typeof activeLibraryIncome>;
  onRecord: (orgId: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const missing = libs.filter((l) => l.paid <= 0).length;
  return (
    <section className="space-y-3" aria-labelledby="active-libs">
      <div>
        <h2 id="active-libs" className="text-lg font-semibold">
          {t("aIncome.activeTitle")}
        </h2>
        {!loading && libs.length > 0 && (
          <p className="text-muted-foreground mt-1 text-sm">
            {missing > 0
              ? t("aIncome.activeMissing", { count: missing, total: libs.length })
              : t("aIncome.activeAllRecorded")}
          </p>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-32 rounded-[20px]" />
      ) : libs.length === 0 ? (
        <div className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-8 text-center text-sm">
          {t("aIncome.noActive")}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {libs.map((l) => (
            <li key={l.id} className="bg-card shadow-soft flex flex-col gap-3 rounded-[20px] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{l.name}</p>
                  <p className="text-muted-foreground truncate text-xs">{l.owner_name}</p>
                </div>
                {l.paid > 0 ? (
                  <span className="bg-primary/10 text-primary shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap">
                    {formatINR(l.paid)}
                  </span>
                ) : (
                  <span className="bg-destructive/10 text-destructive shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap">
                    {t("aIncome.noPayment")}
                  </span>
                )}
              </div>
              <dl className="text-muted-foreground grid gap-1 text-xs">
                <div className="flex justify-between gap-2">
                  <dt>{t("libraries.plan")}</dt>
                  <dd className="text-foreground truncate font-medium">
                    {l.plan_name ? `${l.plan_name} · ${formatINR(l.plan_price ?? 0)}` : "—"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>{t("aIncome.validTill")}</dt>
                  <dd className="text-foreground font-medium">
                    {formatDate(l.plan_expiry, i18n.language)}
                  </dd>
                </div>
                {l.lastPaidAt && (
                  <div className="flex justify-between gap-2">
                    <dt>{t("aIncome.lastPaid")}</dt>
                    <dd className="text-foreground font-medium">
                      {formatDate(todayIST(new Date(l.lastPaidAt)), i18n.language)}
                    </dd>
                  </div>
                )}
              </dl>
              {l.paid <= 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-auto min-h-11 rounded-full"
                  onClick={() => onRecord(l.id)}
                >
                  <Plus strokeWidth={1.75} aria-hidden />
                  {t("aIncome.recordPayment")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** RPC not created yet (migration not run): PostgREST PGRST202 / Postgres 42883. */
function isMissingFunction(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === "PGRST202" || err.code === "42883");
}

function RecordSubscriptionDialog({
  open,
  onOpenChange,
  backfillOrgId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Record money for this library's plan that is already running (no extension). */
  backfillOrgId?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const options = useSubscriptionOptions(open);
  const orgs = options.data?.orgs ?? [];
  const plans = options.data?.plans ?? [];

  const [orgId, setOrgId] = useState("");
  const [planId, setPlanId] = useState("");
  const [type, setType] = useState<PlanHistoryType>("paid");
  const [mode, setMode] = useState<PlanHistoryMode>("upi");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("30");
  const [start, setStart] = useState(todayIST());
  const [end, setEnd] = useState(subscriptionEnd(todayIST(), 30));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setOrgId("");
    setPlanId("");
    setType("paid");
    setMode("upi");
    setAmount("");
    setDays("30");
    setStart(todayIST());
    setEnd(subscriptionEnd(todayIST(), 30));
    setNote("");
    setError(null);
  }, [open]);

  const backfill = !!backfillOrgId;
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!open) return setPrefilled(false);
    if (!backfillOrgId || prefilled || options.isLoading) return;
    const orgs = options.data?.orgs ?? [];
    const plans = options.data?.plans ?? [];
    const o = orgs.find((x) => x.id === backfillOrgId);
    if (!o?.plan_expiry) return;
    setPrefilled(true);
    setOrgId(o.id);
    if (o.plan_id) setPlanId(o.plan_id);
    const p = plans.find((x) => x.id === o.plan_id);
    setAmount(p ? String(p.price) : "");
    setDays("30");
    setStart(backfillStart(o.plan_expiry, 30));
    setEnd(o.plan_expiry);
  }, [open, backfillOrgId, prefilled, options.isLoading, options.data]);

  const org = orgs.find((o) => o.id === orgId);

  const pickOrg = (id: string) => {
    setOrgId(id);
    const o = orgs.find((x) => x.id === id);
    if (!o) return;
    if (o.plan_id) setPlanId(o.plan_id);
    const s = subscriptionStart(o.plan_expiry);
    setStart(s);
    setEnd(subscriptionEnd(s, Number(days) || 30));
    const p = plans.find((x) => x.id === o.plan_id);
    if (p && mode !== "free" && !amount) setAmount(String(p.price));
  };
  const pickPlan = (id: string) => {
    setPlanId(id);
    const p = plans.find((x) => x.id === id);
    if (p && mode !== "free") setAmount(String(p.price));
  };
  const pickDays = (v: string) => {
    setDays(v);
    const n = Number(v);
    // Backfill keeps the plan's end date and moves the start back instead.
    if (n > 0 && backfill && end) setStart(backfillStart(end, n));
    else if (n > 0 && start) setEnd(subscriptionEnd(start, n));
  };
  const pickStart = (v: string) => {
    setStart(v);
    const n = Number(days);
    if (v && n > 0) setEnd(subscriptionEnd(v, n));
  };
  const pickMode = (m: PlanHistoryMode) => {
    setMode(m);
    if (m === "free") setAmount("0");
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = Math.round(Number(days));
    const amt = mode === "free" ? 0 : Number(amount);
    if (!orgId) return setError(t("income.errOrg"));
    if (!planId) return setError(t("income.errPlan"));
    if (!(n > 0)) return setError(t("income.errDays"));
    if (!start || !end || end < start) return setError(t("income.errDates"));
    if (!Number.isFinite(amt) || amt < 0 || (mode !== "free" && amt <= 0))
      return setError(t("income.errAmount"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("income.saveFailed"));
    setBusy(true);
    setError(null);
    try {
      // One transaction on the server: Income row + new expiry together, or nothing.
      const rpc = await supabase.rpc("lp_record_subscription", {
        p_org: orgId,
        p_plan: planId,
        p_type: type,
        p_mode: mode,
        p_amount: amt,
        p_days: n,
        p_start: start,
        p_end: end,
        p_note: note.trim() || null,
        p_backfill: backfill,
      });
      let newExpiry: string;
      if (!rpc.error) {
        newExpiry = String(rpc.data);
      } else if (isMissingFunction(rpc.error)) {
        // 27 Dec migration not run yet: two saves, and undo the first if the second fails.
        const { data: ins, error: insErr } = await supabase
          .from("plan_history")
          .insert({
            org_id: orgId,
            type,
            mode,
            amount: amt,
            days: n,
            start_date: start,
            end_date: end,
            note: note.trim() || null,
            // Backfill: count the money in the month the plan started, not today.
            ...(backfill && start < todayIST() ? { created_at: `${start}T06:30:00Z` } : {}),
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        // Backfill never shortens a running plan.
        newExpiry = backfill && org?.plan_expiry && org.plan_expiry > end ? org.plan_expiry : end;
        const { error: updErr } = await supabase
          .from("organizations")
          .update({ plan_expiry: newExpiry, plan_id: planId })
          .eq("id", orgId);
        if (updErr) {
          await supabase
            .from("plan_history")
            .delete()
            .eq("id", (ins as { id: string }).id);
          throw updErr;
        }
      } else {
        throw rpc.error;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["income"] }),
        queryClient.invalidateQueries({ queryKey: ["libraries"] }),
      ]);
      toast.success(
        t("income.saved", { name: org?.name ?? "", date: formatDate(newExpiry, i18n.language) }),
      );
      onOpenChange(false);
    } catch {
      setError(t("income.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>
            {backfill ? t("aIncome.recordPayment") : t("income.recordTitle")}
          </DialogTitle>
          <DialogDescription>
            {backfill
              ? t("aIncome.backfillHelp", { name: org?.name ?? "" })
              : org
                ? t("libraries.currentExpiry", {
                    name: org.name,
                    date: formatDate(org.plan_expiry, i18n.language),
                  })
                : t("income.recordHelp")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <Field id="sub-org" label={t("income.library")}>
            <select
              id="sub-org"
              className={selectClass}
              value={orgId}
              disabled={backfill}
              onChange={(e) => pickOrg(e.target.value)}
            >
              <option value="">
                {options.isLoading ? t("auth.loading") : t("income.pickLibrary")}
              </option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {o.owner_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-plan" label={t("libraries.plan")}>
              <select
                id="sub-plan"
                className={selectClass}
                value={planId}
                onChange={(e) => pickPlan(e.target.value)}
              >
                <option value="">{t("income.pickPlan")}</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.price}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="sub-type" label={t("income.planType")}>
              <select
                id="sub-type"
                className={selectClass}
                value={type}
                onChange={(e) => setType(e.target.value as PlanHistoryType)}
              >
                {PLAN_HISTORY_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`income.type.${x}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{t("income.col.mode")}</p>
            <div className="flex gap-2" role="radiogroup" aria-label={t("income.col.mode")}>
              {PLAN_HISTORY_MODES.map((m) => (
                <Button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  variant={mode === m ? "default" : "outline"}
                  className="min-h-11 flex-1 rounded-full"
                  onClick={() => pickMode(m)}
                >
                  {t(`income.mode.${m}`)}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-amount" label={t("income.amount")}>
              <Input
                id="sub-amount"
                inputMode="decimal"
                type="number"
                min={0}
                step="0.01"
                disabled={mode === "free"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="sub-days" label={t("income.days")}>
              <Input
                id="sub-days"
                inputMode="numeric"
                type="number"
                min={1}
                value={days}
                onChange={(e) => pickDays(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {DURATION_PRESETS.map((d) => (
              <Button
                key={d}
                type="button"
                variant={Number(days) === d ? "default" : "outline"}
                className="min-h-11 rounded-full"
                onClick={() => pickDays(String(d))}
              >
                {t("income.daysCount", { count: d })}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-start" label={t("income.start")}>
              <Input
                id="sub-start"
                type="date"
                value={start}
                onChange={(e) => pickStart(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="sub-end" label={t("income.end")}>
              <Input
                id="sub-end"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          <Field id="sub-note" label={t("income.note")}>
            <Input
              id="sub-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("income.notePlaceholder")}
              className="min-h-11 rounded-xl"
            />
          </Field>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("income.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
