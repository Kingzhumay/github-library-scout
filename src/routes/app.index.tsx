import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Armchair,
  CalendarPlus,
  MessageCircle,
  Receipt,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { useOwnerActions } from "@/components/owner/BookingDialogs";
import { ExpenseDialog, PlanBanner } from "@/components/owner/HomeDialogs";
import { formatDate, todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useSeats, useShifts } from "@/lib/branch-queries";
import { formatINR, totalPending, whatsappUrl } from "@/lib/booking-helpers";
import { useDues, useLibraryName, useMonthCollected } from "@/lib/booking-queries";
import { currentShiftBit, nowISTTime, occupancyRate, occupiedSeats } from "@/lib/home-helpers";
import {
  useActiveStudentCount,
  useDueSoon,
  useRunningBookings,
  useTodayPayments,
} from "@/lib/home-queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/")({
  head: () => ({
    meta: [
      { title: "Home | LibraryPro" },
      {
        name: "description",
        content: "Today at a glance for your library: seats, students and fees.",
      },
      { property: "og:title", content: "Home | LibraryPro" },
      {
        property: "og:description",
        content: "Today at a glance for your library: seats, students and fees.",
      },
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
  sub,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <div className="bg-card shadow-soft rounded-[20px] p-4">
      <Icon className={cn("size-5", tone)} strokeWidth={1.75} aria-hidden />
      <p className="mt-3 text-2xl leading-tight font-bold">{value}</p>
      <p className="text-muted-foreground text-xs leading-tight">{label}</p>
      {sub && <p className="text-muted-foreground mt-1 text-xs">{sub}</p>}
    </div>
  );
}

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, limits, perms, isLoading, isError } = useBranch();
  const owner = useOwnerActions();
  const [expenseOpen, setExpenseOpen] = useState(false);
  const seats = useSeats(branch?.id);
  const shifts = useShifts(branch?.id);
  const running = useRunningBookings(branch?.id);
  const students = useActiveStudentCount(branch?.id);
  const month = useMonthCollected(branch?.id);
  const dues = useDues(branch?.id);
  const soon = useDueSoon(branch?.id, 3);
  const today = useTodayPayments(branch?.id);
  const library = useLibraryName(branch?.org_id);

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <div className="grid grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-[20px]" />
          ))}
        </div>
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.home")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const dateStr = todayIST();
  const bit = currentShiftBit(shifts.data ?? [], nowISTTime());
  const shiftName = bit !== null ? shifts.data?.find((s) => s.bit === bit)?.name : null;
  const total = seats.data?.length ?? 0;
  const occupied = occupiedSeats(running.data ?? [], bit);
  const occ = occupancyRate(occupied, total);
  const dueRows = dues.data ?? [];
  const overdueAmount = totalPending(dueRows);
  const libName = library.data || branch.name;
  const loading = (q: { isLoading: boolean }) => q.isLoading;

  const actions: { key: string; icon: LucideIcon; onClick: () => void }[] = [
    ...(perms.can_add_students
      ? [{ key: "actions.newBooking", icon: CalendarPlus, onClick: () => owner.openBooking() }]
      : []),
    ...(perms.can_collect_fees
      ? [{ key: "actions.collectFee", icon: Wallet, onClick: () => owner.openPayment() }]
      : []),
    ...(limits.expenses && perms.can_view_expenses
      ? [{ key: "expenses.add", icon: Receipt, onClick: () => setExpenseOpen(true) }]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-sm">{formatDate(dateStr, i18n.language)}</p>
          <h1 className="truncate text-2xl font-bold tracking-tight">{branch.name}</h1>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-3 py-1 text-xs font-semibold",
            limits.writable ? "bg-primary/10 text-primary" : "bg-destructive/15 text-destructive",
          )}
        >
          {limits.writable ? t("home.open") : t("home.locked")}
        </span>
      </div>

      <PlanBanner />

      <div className="grid grid-cols-2 gap-3">
        <Metric
          icon={Armchair}
          label={t("home.occupancy")}
          value={loading(seats) || loading(running) ? "…" : `${occ}%`}
          sub={t("home.occupancySub", {
            used: occupied,
            total,
            shift: shiftName ?? t("home.allShifts"),
          })}
          tone="text-primary"
        />
        <Metric
          icon={Users}
          label={t("home.activeStudents")}
          value={students.isLoading ? "…" : String(students.data ?? 0)}
        />
        <Metric
          icon={TrendingUp}
          label={t("fees.thisMonth")}
          value={month.isLoading ? "…" : formatINR(month.data ?? 0)}
          tone="text-primary"
        />
        <Metric
          icon={AlertTriangle}
          label={t("home.pending")}
          value={dues.isLoading ? "…" : formatINR(overdueAmount)}
          sub={t("home.pendingSub", { count: dueRows.length })}
          tone="text-destructive"
        />
      </div>

      {limits.writable && (
        <section className="space-y-2">
          <h2 className="text-base font-bold">{t("home.quick")}</h2>
          <div className="grid grid-cols-3 gap-3">
            {actions.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={a.onClick}
                className="bg-card shadow-soft flex min-h-11 flex-col items-center gap-2 rounded-[20px] p-3 text-center text-xs font-semibold"
              >
                <span className="bg-primary text-primary-foreground flex size-11 items-center justify-center rounded-full">
                  <a.icon className="size-5" strokeWidth={1.75} aria-hidden />
                </span>
                {t(a.key)}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold">{t("home.dueSoon")}</h2>
          <Link
            to="/app/fees"
            className="text-primary min-h-11 content-center text-sm font-semibold"
          >
            {t("home.seeAll")}
          </Link>
        </div>
        <div className="bg-card shadow-soft divide-border divide-y rounded-[20px]">
          {soon.isLoading && <Skeleton className="m-4 h-12" />}
          {!soon.isLoading && (soon.data ?? []).length === 0 && (
            <p className="text-muted-foreground px-4 py-6 text-center text-sm">
              {t("home.noDueSoon")}
            </p>
          )}
          {(soon.data ?? []).map((r) => (
            <div key={r.booking_id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{r.student?.name ?? "—"}</p>
                <p className="text-muted-foreground text-xs">
                  {r.days_left === 0
                    ? t("home.endsToday")
                    : t("home.endsIn", { count: r.days_left })}
                  {Number(r.balance_due) > 0 &&
                    ` · ${t("fees.dueShort", { amount: formatINR(Number(r.balance_due)) })}`}
                </p>
              </div>
              <a
                href={whatsappUrl(
                  r.student?.phone,
                  t("fees.reminderMsg", {
                    name: r.student?.name ?? "",
                    library: libName,
                    amount: formatINR(Math.max(0, Number(r.balance_due))),
                    date: formatDate(r.end_date, i18n.language),
                    interpolation: { escapeValue: false },
                  }),
                )}
                target="_blank"
                rel="noreferrer"
                aria-label={t("fees.remind")}
                className="bg-muted flex size-11 shrink-0 items-center justify-center rounded-full"
              >
                <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
              </a>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-bold">{t("home.todayPayments")}</h2>
        <div className="bg-card shadow-soft divide-border divide-y rounded-[20px]">
          {today.isLoading && <Skeleton className="m-4 h-12" />}
          {!today.isLoading && (today.data ?? []).length === 0 && (
            <p className="text-muted-foreground px-4 py-6 text-center text-sm">
              {t("home.noPaymentsToday")}
            </p>
          )}
          {(today.data ?? []).map((p) => (
            <div key={p.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.student?.name ?? "—"}</p>
                <p className="text-muted-foreground text-xs">
                  {p.invoice_no ?? "—"} · {t(`fees.${p.mode}`)}
                </p>
              </div>
              <p className="font-bold">{formatINR(Number(p.amount))}</p>
            </div>
          ))}
        </div>
      </section>

      <ExpenseDialog open={expenseOpen} onOpenChange={setExpenseOpen} />
    </div>
  );
}
