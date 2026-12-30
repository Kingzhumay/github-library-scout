import { Link, createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Armchair,
  ArrowDownRight,
  ArrowUpRight,
  GraduationCap,
  Lock,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { todayIST } from "@/lib/admin-data";
import {
  ANALYTICS_RANGES,
  avgSeatRevenue,
  bookedSeatCount,
  examBreakdown,
  filterExpenses,
  filterPayments,
  lastMonths,
  leftInRange,
  modeSplit,
  monthlyTrend,
  netProfit,
  newAdmissions,
  rangeBounds,
  shiftOccupancy,
  total,
  type AnalyticsRange,
} from "@/lib/analytics-helpers";
import { useAnalyticsData, useAnalyticsPermission, windowStart } from "@/lib/analytics-queries";
import { useBranch } from "@/lib/branch-context";
import { formatLastUpdated } from "@/lib/offline-status";
import { withFreshLoads } from "@/lib/version-cache";
import { FixEntriesCard } from "@/components/owner/FixEntriesDialog";
import { RefundsCard } from "@/components/owner/RefundsCard";
import { useShifts } from "@/lib/branch-queries";
import { formatINR } from "@/lib/booking-helpers";
import { cn } from "@/lib/utils";
import { byCategory } from "@/lib/home-helpers";
import { IncomeMeter } from "@/components/charts/IncomeMeter";
import { CHART_COLORS, Donut, IncomeSpentChart } from "@/components/charts/MoneyCharts";

export const Route = createFileRoute("/app/analytics")({
  head: () => ({
    meta: [
      { title: "Analytics | LibraryPro" },
      {
        name: "description",
        content: "Library profit, collections, occupancy and student trends.",
      },
      { property: "og:title", content: "Analytics | LibraryPro" },
      {
        property: "og:description",
        content: "Library profit, collections, occupancy and student trends.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const LOCALES: Record<string, string> = { en: "en-IN", hi: "hi-IN", hinglish: "en-IN" };

function monthLabel(ym: string, lang: string) {
  return new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(LOCALES[lang] ?? "en-IN", {
    month: "short",
    timeZone: "UTC",
  });
}

function Card({
  icon: Icon,
  title,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("bg-card shadow-soft rounded-[20px] p-4", className)}>
      <div className="text-muted-foreground flex items-center gap-2 text-xs font-semibold">
        <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        {title}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Bar({ pct, className }: { pct: number; className?: string }) {
  return (
    <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
      <div
        className={cn("h-full rounded-full", className)}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </div>
  );
}

function Locked({ title, help }: { title: string; help: string }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">{t("menu.analytics")}</h1>
      <section className="bg-card shadow-soft rounded-[20px] px-6 py-10 text-center">
        <Lock className="text-primary mx-auto size-10" strokeWidth={1.75} aria-hidden />
        <h2 className="mt-3 text-lg font-bold">{title}</h2>
        <p className="text-muted-foreground mt-2 text-sm">{help}</p>
      </section>
    </div>
  );
}

function Page() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { branch, role, limits, isLoading, isError, isOwner, perms } = useBranch();
  const [range, setRange] = useState<AnalyticsRange>("this");
  const perm = useAnalyticsPermission(role);
  const allowed = limits.analytics && perm.data === true;
  const data = useAnalyticsData(branch?.id, allowed);
  const shifts = useShifts(allowed ? branch?.id : undefined);

  if (isLoading || perm.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-11 rounded-full" />
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 rounded-[20px]" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.analytics")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  if (!limits.analytics) {
    return <Locked title={t("analytics.planLocked")} help={t("analytics.planLockedHelp")} />;
  }
  if (perm.data !== true) {
    return <Locked title={t("analytics.noAccess")} help={t("analytics.noAccessHelp")} />;
  }

  const today = todayIST();
  const { from, to } = rangeBounds(range, today);
  const d = data.data?.data;
  const payments = d ? filterPayments(d.payments, from, to) : [];
  const expenses = d ? filterExpenses(d.expenses, from, to) : [];
  const collected = total(payments);
  const spent = total(expenses);
  const profit = netProfit(collected, spent);
  const split = modeSplit(payments);
  const booked = bookedSeatCount(d?.running ?? []);
  const perSeat = avgSeatRevenue(collected, booked);
  const joined = d ? newAdmissions(d.students, from, to) : 0;
  const left = d ? leftInRange(d.left, from, to, d.current) : 0;
  const trend = d ? monthlyTrend(d.payments, d.expenses, lastMonths(today)) : [];
  const occ = shiftOccupancy(shifts.data ?? [], d?.running ?? [], branch.total_seats);
  const exams = d ? examBreakdown(d.students) : [];
  const spentBy = byCategory(
    expenses.map((e) => ({ category: e.category ?? "other", amount: Number(e.amount) })),
  );

  // Step 6.7: Refresh builds the daily report again (for every phone of this library).
  const refresh = () => {
    void withFreshLoads(() => qc.invalidateQueries({ queryKey: ["analytics"] }));
    void qc.invalidateQueries({ queryKey: ["shifts"] });
    void qc.invalidateQueries({ queryKey: ["refunds"] });
  };
  const builtAt = data.data?.builtAt;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("menu.analytics")}</h1>
          <p className="text-muted-foreground truncate text-sm">
            {t("analytics.branch", { name: branch.name })}
          </p>
          {builtAt ? (
            <p className="text-muted-foreground mt-0.5 text-xs" data-testid="analytics-built-at">
              {t("analytics.builtAt", {
                time: formatLastUpdated(builtAt, Date.now(), i18n.language),
              })}
            </p>
          ) : null}
        </div>
        <Button
          variant="secondary"
          className="min-h-11 shrink-0 rounded-full"
          onClick={refresh}
          disabled={data.isFetching}
          aria-label={t("analytics.refresh")}
        >
          <RefreshCw
            className={cn("size-4", data.isFetching && "animate-spin")}
            strokeWidth={1.75}
            aria-hidden
          />
          {t("analytics.refresh")}
        </Button>
      </div>

      <div
        role="tablist"
        aria-label={t("analytics.range")}
        className="bg-card shadow-soft relative flex gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none]"
      >
        {ANALYTICS_RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={range === r}
            onClick={() => setRange(r)}
            className={cn(
              "min-h-10 flex-1 rounded-full px-3 text-sm font-semibold whitespace-nowrap",
              range === r ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {t(`analytics.ranges.${r}`)}
          </button>
        ))}
      </div>

      {data.isError && (
        <p className="bg-destructive/10 text-destructive rounded-[20px] p-4 text-sm">
          {t("analytics.loadError")}
        </p>
      )}

      {data.isLoading ? (
        <div className="grid grid-cols-2 gap-3" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-32 rounded-[20px]" />
          ))}
        </div>
      ) : (
        <>
          <Card icon={TrendingUp} title={t("analytics.netProfit")}>
            <p
              className={cn(
                "text-3xl font-bold",
                profit.positive ? "text-emerald-600 dark:text-emerald-400" : "text-destructive",
              )}
            >
              {formatINR(profit.net)}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div className="flex items-center gap-1.5">
                <ArrowUpRight className="size-4 text-emerald-600" strokeWidth={1.75} aria-hidden />
                <span className="text-muted-foreground">{t("analytics.collected")}</span>
                <span className="ml-auto font-semibold">{formatINR(collected)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ArrowDownRight
                  className="text-destructive size-4"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="text-muted-foreground">{t("analytics.spent")}</span>
                <span className="ml-auto font-semibold">{formatINR(spent)}</span>
              </div>
            </div>
          </Card>

          <IncomeMeter
            title={t("x26.meter.ownerTitle")}
            help={t("x26.meter.ownerHelp")}
            countLabel={t("x26.meter.students")}
            feeLabel={t("x26.meter.fee")}
            initialCount={d?.current.length ?? 0}
            initialFee={Number(branch.default_fee) || perSeat || 500}
            capacity={branch.total_seats * Math.max(1, (shifts.data ?? []).length)}
          />

          <Card icon={Receipt} title={t("analytics.expensesBy")}>
            {spentBy.length > 0 && (
              <div className="mb-4">
                <Donut
                  centerLabel={formatINR(spent)}
                  data={spentBy.map((b, i) => ({
                    name: t(`expenses.cat.${b.category}`),
                    value: b.total,
                    color: CHART_COLORS[(i + 1) % CHART_COLORS.length]!,
                  }))}
                />
              </div>
            )}
            {spentBy.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("analytics.noExpenses")}</p>
            ) : (
              spentBy.map((b) => (
                <div key={b.category} className="mb-2 last:mb-0">
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{t(`expenses.cat.${b.category}`)}</span>
                    <span className="font-semibold">
                      {formatINR(b.total)} · {spent > 0 ? Math.round((b.total / spent) * 100) : 0}%
                    </span>
                  </div>
                  <Bar
                    pct={spent > 0 ? Math.round((b.total / spent) * 100) : 0}
                    className="bg-destructive/70"
                  />
                </div>
              ))
            )}
            {perms.can_view_expenses && (
              <Link
                to="/app/expenses"
                className="text-primary mt-3 inline-flex min-h-10 items-center text-sm font-semibold"
              >
                {t("analytics.openExpenses")} →
              </Link>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Card icon={Wallet} title={t("analytics.modeSplit")}>
              {collected > 0 && (
                <div className="mb-3">
                  <Donut
                    centerLabel={formatINR(collected)}
                    data={[
                      { name: t("fees.upi"), value: split.upi, color: "var(--primary)" },
                      { name: t("fees.cash"), value: split.cash, color: "#f59e0b" },
                    ]}
                  />
                </div>
              )}
              {(["cash", "upi"] as const).map((m) => (
                <div key={m} className="mb-2 last:mb-0">
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{t(`fees.${m}`)}</span>
                    <span className="font-semibold">
                      {formatINR(split[m])} · {split[`${m}Pct`]}%
                    </span>
                  </div>
                  <Bar
                    pct={split[`${m}Pct`]}
                    className={m === "cash" ? "bg-amber-500" : "bg-primary"}
                  />
                </div>
              ))}
            </Card>

            <Card icon={Armchair} title={t("analytics.perSeat")}>
              <p className="text-2xl font-bold">{formatINR(perSeat)}</p>
              <p className="text-muted-foreground mt-1 text-xs">
                {t("analytics.perSeatHelp", { count: booked })}
              </p>
            </Card>

            <Card icon={Users} title={t("analytics.turnout")} className="sm:col-span-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    +{joined}
                  </p>
                  <p className="text-muted-foreground text-xs">{t("analytics.joined")}</p>
                </div>
                <div>
                  <p className="text-destructive text-2xl font-bold">−{left}</p>
                  <p className="text-muted-foreground text-xs">{t("analytics.left")}</p>
                </div>
              </div>
            </Card>
          </div>

          <Card icon={TrendingUp} title={t("analytics.trend")}>
            <IncomeSpentChart
              data={trend.map((p) => ({
                label: monthLabel(p.month, i18n.language),
                income: p.collected,
                spent: p.spent,
              }))}
              incomeLabel={t("analytics.collected")}
              spentLabel={t("analytics.spent")}
              profitLabel={t("analytics.netProfit")}
            />
            <div className="divide-border mt-3 divide-y text-sm">
              {[...trend].reverse().map((p) => (
                <div key={p.month} className="flex justify-between gap-2 py-1.5">
                  <span>{monthLabel(p.month, i18n.language)}</span>
                  <span className="text-muted-foreground">
                    {formatINR(p.collected)} / {formatINR(p.spent)}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card icon={Armchair} title={t("analytics.shiftOccupancy")}>
            {occ.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("analytics.noShifts")}</p>
            ) : (
              occ.map((s) => (
                <div key={s.bit} className="mb-3 last:mb-0">
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{s.name}</span>
                    <span className="font-semibold">
                      {t("analytics.seatsOf", { used: s.occupied, total: branch.total_seats })} ·{" "}
                      {s.pct}%
                    </span>
                  </div>
                  <Bar pct={s.pct} className="bg-primary" />
                </div>
              ))
            )}
          </Card>

          <Card icon={GraduationCap} title={t("analytics.exams")}>
            {exams.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t("analytics.noStudents")}</p>
            ) : (
              exams.map((e) => (
                <div key={e.exam ?? "-"} className="mb-3 last:mb-0">
                  <div className="mb-1 flex justify-between text-sm">
                    <span>{e.exam ?? t("analytics.examNotSet")}</span>
                    <span className="font-semibold">
                      {e.count} · {e.pct}%
                    </span>
                  </div>
                  <Bar pct={e.pct} className="bg-primary" />
                </div>
              ))
            )}
          </Card>

          <RefundsCard branchId={branch.id} windowFrom={windowStart(today)} from={from} to={to} />

          {isOwner && limits.writable && <FixEntriesCard branchId={branch.id} />}

          <p className="text-muted-foreground px-1 text-xs">{t("analytics.note")}</p>
        </>
      )}
    </div>
  );
}
