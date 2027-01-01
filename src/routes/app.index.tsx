import { useMessages } from "@/lib/use-messages";
import { MorningDue } from "@/components/owner/MorningDue";
import { MonthlyReportCard } from "@/components/owner/MonthlyReport";
import { WaitlistNudge } from "@/components/owner/Waitlist";
import { initials } from "@/lib/seat-helpers";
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
  ChevronRight,
  Tags,
  Megaphone,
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
  tone = "brand",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  tone?: Tone;
}) {
  const c = TONES[tone];
  return (
    <div className={cn("bg-card shadow-soft relative overflow-hidden rounded-[20px] p-4", c.ring)}>
      <span className={cn("flex size-10 items-center justify-center rounded-2xl", c.chip)}>
        <Icon className="size-5" strokeWidth={2} aria-hidden />
      </span>
      <p className={cn("mt-3 text-2xl leading-tight font-extrabold tracking-tight", c.text)}>
        {value}
      </p>
      <p className="text-foreground/80 mt-0.5 text-xs leading-tight font-semibold">{label}</p>
      {sub && <p className="text-muted-foreground mt-1 text-xs">{sub}</p>}
    </div>
  );
}

type Tone = "brand" | "blue" | "green" | "red";
const TONES: Record<Tone, { chip: string; text: string; glow: string; ring: string }> = {
  brand: {
    chip: "bg-primary/12 text-primary",
    text: "text-foreground",
    glow: "bg-primary/10",
    ring: "",
  },
  blue: {
    chip: "bg-sky-500/12 text-sky-600 dark:text-sky-400",
    text: "text-foreground",
    glow: "bg-sky-500/10",
    ring: "",
  },
  green: {
    chip: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
    text: "text-emerald-600 dark:text-emerald-400",
    glow: "bg-emerald-500/10",
    ring: "",
  },
  red: {
    chip: "bg-rose-500/12 text-rose-600 dark:text-rose-400",
    text: "text-rose-600 dark:text-rose-400",
    glow: "bg-rose-500/10",
    ring: "",
  },
};

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, limits, perms, isLoading, isError, viewAs, isOwner } = useBranch();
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
  const msg = useMessages();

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
    ...(perms.can_add_students && limits.on.students
      ? [{ key: "actions.newBooking", icon: CalendarPlus, onClick: () => owner.openBooking() }]
      : []),
    ...(perms.can_collect_fees && limits.on.fees
      ? [{ key: "actions.collectFee", icon: Wallet, onClick: () => owner.openPayment() }]
      : []),
    ...(limits.expenses && perms.can_view_expenses && limits.on.expenses
      ? [{ key: "expenses.add", icon: Receipt, onClick: () => setExpenseOpen(true) }]
      : []),
  ];

  // 8.8b: suspended, but Super Admin kept some services on.
  const partlyOpen = !limits.writable && Object.values(limits.on).some(Boolean);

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
            limits.writable
              ? "bg-primary/10 text-primary"
              : partlyOpen
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                : viewAs
                  ? "bg-muted text-muted-foreground"
                  : "bg-destructive/15 text-destructive",
          )}
        >
          {limits.writable
            ? t("home.open")
            : partlyOpen
              ? t("x88b.partlyOpen")
              : viewAs
                ? t("home.viewOnly")
                : t("home.locked")}
        </span>
      </div>

      {/* Expired banner is shown on every owner page by AppShell. */}
      <PlanBanner only="soon" />

      {/* Price list to show students: plans, shifts, UPI QR. */}
      <Link
        to="/app/price-list"
        className="bg-card shadow-soft hover:bg-muted/60 flex min-h-16 items-center gap-3 rounded-[20px] px-4 py-3 transition-colors"
      >
        <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
          <Tags className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t("priceList.homeTitle")}</span>
          <span className="text-muted-foreground block text-xs break-words">
            {t("priceList.homeHelp")}
          </span>
        </span>
        <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
      </Link>

      {/* Step 7.4b: notices for this library's students. */}
      <Link
        to="/app/announcements"
        className="bg-card shadow-soft hover:bg-muted/60 flex min-h-16 items-center gap-3 rounded-[20px] px-4 py-3 transition-colors"
      >
        <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-full">
          <Megaphone className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t("libAnn.homeTitle")}</span>
          <span className="text-muted-foreground block text-xs break-words">
            {t("libAnn.homeHelp")}
          </span>
        </span>
        <ChevronRight className="text-muted-foreground size-5 shrink-0" aria-hidden />
      </Link>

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
          tone="brand"
        />
        <Metric
          icon={Users}
          label={t("home.activeStudents")}
          value={students.isLoading ? "…" : String(students.data ?? 0)}
          tone="blue"
        />
        <Metric
          icon={TrendingUp}
          label={t("fees.thisMonth")}
          value={month.isLoading ? "…" : formatINR(month.data ?? 0)}
          tone="green"
        />
        <Metric
          icon={AlertTriangle}
          label={t("home.pending")}
          value={dues.isLoading ? "…" : formatINR(overdueAmount)}
          sub={t("home.pendingSub", { count: dueRows.length })}
          tone="red"
        />
      </div>

      {actions.length > 0 && (limits.writable || partlyOpen) && (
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
                <span className="bg-brand-gradient text-brand-foreground shadow-glow flex size-11 items-center justify-center rounded-2xl">
                  <a.icon className="size-5" strokeWidth={1.75} aria-hidden />
                </span>
                {t(a.key)}
              </button>
            ))}
          </div>
        </section>
      )}

      <MorningDue branchId={branch.id} rows={dueRows} />
      <WaitlistNudge />
      {isOwner && <MonthlyReportCard branchId={branch.id} library={library.data || branch.name} />}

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
              <span
                className={cn(
                  "flex size-10 shrink-0 flex-col items-center justify-center rounded-2xl leading-none font-extrabold",
                  r.days_left === 0
                    ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                    : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
                )}
              >
                <span className="text-base">{r.days_left}</span>
                <span className="text-[9px] font-bold uppercase">{t("home.daysShort")}</span>
              </span>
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
                  msg(Number(r.balance_due) > 0 ? "fee" : "renew", {
                    name: r.student?.name ?? "",
                    amount: formatINR(Math.max(0, Number(r.balance_due))),
                    date: formatDate(r.end_date, i18n.language),
                  }),
                )}
                target="_blank"
                rel="noreferrer"
                aria-label={t("fees.remind")}
                className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4A] dark:text-[#4ADE80]"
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
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/12 text-sm font-bold text-emerald-600 dark:text-emerald-400">
                {initials(p.student?.name ?? "") || "₹"}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.student?.name ?? "—"}</p>
                <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                  <span className="truncate">{p.invoice_no ?? "—"}</span>
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold uppercase",
                      p.mode === "upi"
                        ? "bg-violet-500/12 text-violet-600 dark:text-violet-400"
                        : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
                    )}
                  >
                    {t(`fees.${p.mode}`)}
                  </span>
                </p>
              </div>
              <p className="shrink-0 font-extrabold text-emerald-600 dark:text-emerald-400">
                +{formatINR(Number(p.amount))}
              </p>
            </div>
          ))}
        </div>
      </section>

      <ExpenseDialog open={expenseOpen} onOpenChange={setExpenseOpen} />
    </div>
  );
}
