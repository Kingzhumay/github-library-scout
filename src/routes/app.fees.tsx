import { Link, createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  Check,
  FileDown,
  IndianRupee,
  MessageCircle,
  Plus,
  Search,
  Undo2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useOwnerActions } from "@/components/owner/BookingDialogs";
import { HelpTip } from "@/components/owner/HelpTip";
import { ExportCsvButton } from "@/components/owner/ExportCsvButton";
import { PaymentFixDialog, type FixPaymentTarget } from "@/components/owner/PaymentFixDialog";
import { formatDate } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useShifts } from "@/lib/branch-queries";
import {
  PAYMENTS_PAGE_SIZE,
  dueBadge,
  formatINR,
  receiptVars,
  totalPending,
  whatsappNumber,
  whatsappUrl,
  type PaymentMode,
  type PaymentRow,
} from "@/lib/booking-helpers";
import {
  useDues,
  useLibraryName,
  useMonthCollected,
  usePayments,
  type DueRow,
} from "@/lib/booking-queries";
import { bitsInMask } from "@/lib/seat-helpers";
import { cn } from "@/lib/utils";
import { downloadInvoicePdf } from "@/lib/invoice-pdf";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { useRemindedToday } from "@/lib/reminder-log";
import { useMessages } from "@/lib/use-messages";

export const Route = createFileRoute("/app/fees")({
  head: () => ({
    meta: [
      { title: "Fees | LibraryPro" },
      { name: "description", content: "Fees collected and students with dues." },
      { property: "og:title", content: "Fees | LibraryPro" },
      { property: "og:description", content: "Fees collected and students with dues." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Tab = "dues" | "history";

const badgeClass: Record<string, string> = {
  overdue: "bg-destructive/15 text-destructive",
  expiring: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  due: "bg-primary/10 text-primary",
  ok: "bg-muted text-muted-foreground",
};

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, limits, perms, isLoading, isError, isOwner } = useBranch();
  const owner = useOwnerActions();
  const queryClient = useQueryClient();
  const [fix, setFix] = useState<FixPaymentTarget | null>(null);
  const [tab, setTab] = useState<Tab>("dues");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<PaymentMode | "all">("all");
  const [page, setPage] = useState(0);
  const dues = useDues(branch?.id);
  const month = useMonthCollected(branch?.id);
  const payments = usePayments(branch?.id, mode, tab === "history" ? search : "", page);
  const shifts = useShifts(branch?.id);
  const library = useLibraryName(branch?.org_id);
  const reminded = useRemindedToday(branch?.id);

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(input);
      setPage(0);
    }, 300);
    return () => clearTimeout(id);
  }, [input]);

  const soon = branch?.reminder_days ?? 3;
  const msg = useMessages();
  const dueRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = dues.data ?? [];
    if (!q) return rows;
    return rows.filter(
      (r) => r.student?.name.toLowerCase().includes(q) || (r.student?.phone ?? "").includes(q),
    );
  }, [dues.data, search]);

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-32" />
        <div className="grid grid-cols-3 gap-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-[20px]" />
          ))}
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-[20px]" />
        ))}
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.fees")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const allDues = dues.data ?? [];
  const attention = allDues.filter((r) => r.days_left <= soon).length;
  const shiftName = (mask: number) =>
    bitsInMask(mask)
      .map((b) => shifts.data?.find((s) => s.bit === b)?.name)
      .filter(Boolean)
      .join(", ") || t("fees.fullDay");
  const libName = library.data || branch.name;

  // Money still due → fee reminder; fully paid but ending → renewal reminder.
  const reminder = (r: DueRow) => {
    const balance = Math.max(0, Number(r.balance_due));
    return whatsappUrl(
      r.student?.phone,
      msg(balance > 0 ? "fee" : "renew", {
        name: r.student?.name ?? "",
        amount: formatINR(balance),
        date: formatDate(r.end_date, i18n.language),
        seat: r.seat_no ?? "",
      }),
    );
  };
  const toRemind = allDues.filter((r) => !reminded.sent.has(r.booking_id));
  const nextRemind = toRemind[0];

  const receipt = (p: PaymentRow) =>
    whatsappUrl(
      p.student?.phone,
      t("fees.receiptMsg", {
        ...receiptVars({
          name: p.student?.name ?? "",
          library: libName,
          amount: Number(p.amount),
          mode: p.mode,
          date: formatDate(p.paid_on, i18n.language),
          invoice: p.invoice_no,
        }),
        interpolation: { escapeValue: false },
      }),
    );

  const pdf = async (p: PaymentRow) => {
    try {
      await downloadInvoicePdf(
        {
          invoiceNo: p.invoice_no,
          library: libName,
          branch: branch?.name ?? "",
          branchAddress: branch?.address,
          studentName: p.student?.name ?? "",
          studentPhone: p.student?.phone,
          amount: Number(p.amount),
          mode: p.mode,
          paidOn: p.paid_on,
          periodFrom: p.period_from,
          periodTo: p.period_to,
        },
        { share: true },
      );
    } catch {
      toast.error(t("fees.pdfFailed"));
    }
  };

  const card = (icon: typeof Wallet, label: string, value: string, tone?: string) => {
    const Icon = icon;
    return (
      <div className="bg-card shadow-soft rounded-[20px] p-3">
        <Icon className={cn("size-5", tone)} strokeWidth={1.75} aria-hidden />
        <p className="mt-2 text-lg leading-tight font-bold">{value}</p>
        <p className="text-muted-foreground text-xs leading-tight">{label}</p>
      </div>
    );
  };

  const count = payments.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / PAYMENTS_PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.fees")}</h1>
        <div className="flex gap-2">
          {isOwner && branch && <ExportCsvButton kind="payments" branchId={branch.id} />}
          {limits.writable && perms.can_collect_fees && (
            <Button className="min-h-11 rounded-full" onClick={() => owner.openPayment()}>
              <Plus strokeWidth={2} aria-hidden />
              {t("actions.collectFee")}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {card(
          IndianRupee,
          t("fees.pendingTotal"),
          dues.isLoading ? "…" : formatINR(totalPending(allDues)),
          "text-destructive",
        )}
        {card(
          AlertTriangle,
          t("fees.overdueSoon"),
          dues.isLoading ? "…" : String(attention),
          "text-amber-600",
        )}
        {card(
          TrendingUp,
          t("fees.thisMonth"),
          month.isLoading ? "…" : formatINR(month.data ?? 0),
          "text-primary",
        )}
      </div>

      <div className="bg-muted flex gap-1 rounded-full p-1" role="tablist">
        {(["dues", "history"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              setPage(0);
            }}
            className={cn(
              "min-h-11 flex-1 rounded-full text-sm font-semibold transition-colors",
              tab === k ? "bg-card shadow-soft" : "text-muted-foreground",
            )}
          >
            {t(`fees.tab.${k}`)}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search
          className="text-muted-foreground absolute top-1/2 left-4 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("students.search")}
          aria-label={t("students.search")}
          className="min-h-11 rounded-full pl-10"
        />
      </div>

      {tab === "dues" ? (
        <section className="space-y-3">
          {dues.isError && <p className="text-destructive text-sm">{t("fees.loadError")}</p>}
          {dues.isLoading &&
            Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-[20px]" />
            ))}
          {!dues.isLoading && !search && allDues.length > 0 && (
            <div className="rounded-[20px] border border-[#25D366]/40 bg-[#25D366]/10 p-4">
              {nextRemind ? (
                <>
                  <p className="font-semibold">
                    {t("fees.remindPanel.title", { count: toRemind.length })}
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">{t("fees.remindPanel.help")}</p>
                  <a
                    href={reminder(nextRemind)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => reminded.mark(nextRemind.booking_id)}
                    className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#25D366] px-4 text-sm font-semibold text-white"
                  >
                    <MessageCircle className="size-4 shrink-0" strokeWidth={2} aria-hidden />
                    <span className="truncate">
                      {t("fees.remindPanel.next", { name: nextRemind.student?.name ?? "—" })}
                    </span>
                  </a>
                </>
              ) : (
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <Check className="size-4 text-[#128C4A] dark:text-[#4ADE80]" aria-hidden />
                  {t("fees.remindPanel.allDone")}
                </p>
              )}
              <Link
                to="/app/messages"
                className="text-primary mt-2 flex min-h-10 items-center justify-center text-sm font-semibold underline-offset-2 hover:underline"
              >
                {t("bulkMsg.openPage")}
              </Link>
            </div>
          )}
          {!dues.isLoading && dueRows.length === 0 && (
            <p className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-10 text-center text-sm">
              {search ? t("students.noMatch") : t("fees.noDues")}
            </p>
          )}
          {dueRows.map((r) => {
            const badge = dueBadge(r, soon);
            const balance = Math.max(0, Number(r.balance_due));
            return (
              <article key={r.booking_id} className="bg-card shadow-soft rounded-[20px] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{r.student?.name ?? "—"}</p>
                    <p className="text-muted-foreground text-xs">
                      {r.student?.phone ?? ""} ·{" "}
                      {r.seat_no ? t("seats.seatTitle", { seat: r.seat_no }) : t("fees.general")} ·{" "}
                      {shiftName(r.slot_mask)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-bold whitespace-nowrap">{formatINR(balance)}</p>
                    <span
                      className={cn(
                        "mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
                        badgeClass[badge],
                      )}
                    >
                      {r.days_left < 0
                        ? t("fees.overdueDays", { days: -r.days_left })
                        : t("seats.daysLeft", { days: r.days_left })}
                    </span>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    className="min-h-11 rounded-full"
                    disabled={!limits.writable}
                    onClick={() =>
                      owner.openPayment({
                        student: r.student ? { id: r.student_id, ...r.student } : undefined,
                        bookingId: r.booking_id,
                      })
                    }
                  >
                    <Wallet strokeWidth={1.75} aria-hidden />
                    {t("actions.collectFee")}
                  </Button>
                  <Button size="sm" variant="outline" className="min-h-11 rounded-full" asChild>
                    <a
                      href={reminder(r)}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => reminded.mark(r.booking_id)}
                    >
                      {reminded.sent.has(r.booking_id) ? (
                        <Check strokeWidth={2} aria-hidden />
                      ) : (
                        <MessageCircle strokeWidth={1.75} aria-hidden />
                      )}
                      {reminded.sent.has(r.booking_id)
                        ? t("fees.remindPanel.sent")
                        : t("fees.remind")}
                    </a>
                  </Button>
                </div>
                {!whatsappNumber(r.student?.phone) && (
                  <p className="text-destructive mt-2 text-xs">{t("fees.remindPanel.badPhone")}</p>
                )}
              </article>
            );
          })}
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex gap-2" role="radiogroup" aria-label={t("fees.mode")}>
            {(["all", "cash", "upi"] as const).map((m) => (
              <Button
                key={m}
                size="sm"
                role="radio"
                aria-checked={mode === m}
                variant={mode === m ? "default" : "outline"}
                className="min-h-11 rounded-full"
                onClick={() => {
                  setMode(m);
                  setPage(0);
                }}
              >
                {t(`fees.${m}`)}
              </Button>
            ))}
          </div>
          {isOwner && (
            <p className="text-muted-foreground flex items-center gap-1 px-1 text-xs">
              <Undo2 className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
              {t("fees.fix.hint")}
              <HelpTip text={t("help.items.refund.text")} />
            </p>
          )}
          {payments.isError && <p className="text-destructive text-sm">{t("fees.loadError")}</p>}
          {payments.isLoading &&
            Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-20 rounded-[20px]" />
            ))}
          {!payments.isLoading && (payments.data?.rows.length ?? 0) === 0 && (
            <p className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-10 text-center text-sm">
              {search ? t("students.noMatch") : t("fees.noPayments")}
            </p>
          )}
          {payments.data?.rows.map((p) => (
            <article
              key={p.id}
              className="bg-card shadow-soft flex items-center gap-3 rounded-[20px] p-4"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.student?.name ?? "—"}</p>
                <p className="text-muted-foreground text-xs">
                  {p.invoice_no ?? "—"} · {formatDate(p.paid_on, i18n.language)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-extrabold text-emerald-600 dark:text-emerald-400">
                  {formatINR(Number(p.amount))}
                </p>
                <span
                  className={cn(
                    "inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    p.mode === "upi" ? "bg-primary/10 text-primary" : "bg-muted text-foreground",
                  )}
                >
                  {t(`fees.${p.mode}`)}
                </span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="size-11 rounded-full"
                aria-label={t("fees.invoicePdf")}
                onClick={() => void pdf(p)}
              >
                <FileDown strokeWidth={1.75} aria-hidden />
              </Button>
              {isOwner && (
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive size-11 rounded-full"
                  aria-label={t("fees.fix.button")}
                  title={t("fees.fix.button")}
                  disabled={!limits.writable}
                  onClick={() =>
                    setFix({
                      id: p.id,
                      student_id: p.student_id,
                      booking_id: p.booking_id,
                      amount: Number(p.amount),
                      mode: p.mode,
                      paid_on: p.paid_on,
                      invoice_no: p.invoice_no,
                      name: p.student?.name ?? "—",
                    })
                  }
                >
                  <Undo2 strokeWidth={1.75} aria-hidden />
                </Button>
              )}
              <Button size="icon" variant="ghost" className="size-11 rounded-full" asChild>
                <a
                  href={receipt(p)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t("fees.shareReceipt")}
                >
                  <MessageCircle strokeWidth={1.75} aria-hidden />
                </a>
              </Button>
            </article>
          ))}
          {pages > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                {t("students.prev")}
              </Button>
              <span className="text-muted-foreground text-sm">
                {t("students.page", { page: page + 1, pages })}
              </span>
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("students.next")}
              </Button>
            </div>
          )}
        </section>
      )}
      <PaymentFixDialog target={fix} onClose={() => setFix(null)} />
    </div>
  );
}
