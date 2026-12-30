import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DeleteSubscriptionDialog } from "@/components/admin/DeleteSubscriptionDialog";
import { EditSubscriptionDialog } from "@/components/admin/EditSubscriptionDialog";
import { RecordSubscriptionDialog } from "@/components/admin/RecordSubscriptionDialog";
import {
  EditPaymentRequestDialog,
  RemovePaymentRequestDialog,
} from "@/components/admin/PaymentRequestFixDialogs";
import { MissingEntryDialog } from "@/components/admin/MissingEntryDialog";
import type { PlanHistoryRow } from "@/lib/income-queries";
import {
  Pencil,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Loader2,
  MessageCircle,
  Receipt,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import { formatDateTimeIST } from "@/lib/income-helpers";
import {
  PAYREQ_FIELDS,
  PAYREQ_FIELDS_BASE,
  PAYREQ_PAGE_SIZE,
  ownerDecisionMessage,
  payreqErrorKey,
  payreqOrder,
  rejectInput,
  type PayReqRow,
} from "@/lib/payreq-helpers";
import { usePendingPaymentCount } from "@/lib/payreq-queries";
import {
  expiryAfterPurchase,
  isMissingPaymentTables,
  type PaymentRequestStatus,
} from "@/lib/subscription-pricing";
import { isMissingColumn, isMissingFunction } from "@/lib/db-errors";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { ReceivingButton } from "@/components/admin/ReceivingButton";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/admin/payments")({
  head: () => ({
    meta: [
      { title: "Payments | LibraryPro" },
      { name: "description", content: "Verify subscription payments sent by library owners." },
      { property: "og:title", content: "Payments | LibraryPro" },
      {
        property: "og:description",
        content: "Verify subscription payments sent by library owners.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const TABS: PaymentRequestStatus[] = ["pending", "verified", "rejected"];
type ListResult = { ready: boolean; rows: PayReqRow[]; total: number };
type Action = { kind: "verify" | "reject"; req: PayReqRow } | null;

function Page() {
  const { t, i18n } = useTranslation();
  const [tab, setTab] = useState<PaymentRequestStatus>("pending");
  const [page, setPage] = useState(0);
  const [action, setAction] = useState<Action>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PlanHistoryRow | null>(null);
  const [removing, setRemoving] = useState<PlanHistoryRow | null>(null);
  const [finding, setFinding] = useState<string | null>(null);
  const [fixing, setFixing] = useState<PayReqRow | null>(null);
  const [dropping, setDropping] = useState<PayReqRow | null>(null);
  const [missing, setMissing] = useState<PayReqRow | null>(null);
  const pendingCount = usePendingPaymentCount(true);
  const today = todayIST();

  const list = useQuery({
    queryKey: ["payment-requests", "list", tab, page],
    staleTime: STALE_MS,
    queryFn: async (): Promise<ListResult> => {
      const supabase = getSupabase();
      if (!supabase) return { ready: false, rows: [], total: 0 };
      const order = payreqOrder(tab);
      const from = page * PAYREQ_PAGE_SIZE;
      const run = (fields: string) =>
        supabase
          .from("payment_requests")
          .select(fields, { count: "exact" })
          .eq("status", tab)
          .order(order.column, { ascending: order.ascending, nullsFirst: false })
          .order("created_at", { ascending: order.ascending })
          .range(from, from + PAYREQ_PAGE_SIZE - 1);
      let { data, error, count } = await run(PAYREQ_FIELDS);
      // Before the 13E-1 referrals migration: same list without referral_discount.
      if (error && isMissingColumn(error, "referral_discount")) {
        ({ data, error, count } = await run(PAYREQ_FIELDS_BASE));
      }
      if (error) {
        if (isMissingPaymentTables(error)) return { ready: false, rows: [], total: 0 };
        throw error;
      }
      return { ready: true, rows: (data ?? []) as unknown as PayReqRow[], total: count ?? 0 };
    },
  });

  const ready = list.data?.ready ?? true;
  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAYREQ_PAGE_SIZE));

  /**
   * A verified request's income entry: linked by request_id (28 Dec migration), else the
   * database re-links it (UTR note, or same amount + days at verify time). Still nothing →
   * the Super Admin chooses to put the entry back or mark the request rejected.
   */
  const openEntry = async (r: PayReqRow, then: (row: PlanHistoryRow) => void) => {
    const supabase = getSupabase();
    if (!supabase) return;
    setFinding(r.id);
    const ENTRY_FIELDS =
      "id, org_id, type, mode, days, amount, note, start_date, end_date, created_at, org:organizations(name, owner_name)";
    const byId = (id: string) =>
      supabase.from("plan_history").select(ENTRY_FIELDS).eq("id", id).maybeSingle();
    try {
      let entryId: string | null = null;
      const linked = await supabase
        .from("plan_history")
        .select("id")
        .eq("request_id", r.id)
        .limit(1)
        .maybeSingle();
      if (!linked.error && linked.data) entryId = (linked.data as { id: string }).id;
      if (!entryId) {
        const fix = await supabase.rpc("lp_fix_verified_request", {
          p_req: r.id,
          p_action: "link",
        });
        if (!fix.error) entryId = (fix.data as string | null) ?? null;
        else if (isMissingFunction(fix.error)) {
          // Before the 28 Dec migration: old lookup by the "UTR <utr>" note.
          const old = await supabase
            .from("plan_history")
            .select("id")
            .eq("org_id", r.org_id)
            .like("note", `UTR ${r.utr}%`)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (old.error) throw old.error;
          if (!old.data) return void toast.error(t("entry.missing.needsMigration"));
          entryId = (old.data as { id: string }).id;
        } else throw fix.error;
      }
      if (!entryId) return void setMissing(r);
      const { data, error } = await byId(entryId);
      if (error) throw error;
      if (!data) return void setMissing(r);
      then(data as unknown as PlanHistoryRow);
    } catch {
      toast.error(t("payreq.loadError"));
    } finally {
      setFinding(null);
    }
  };

  const copyUtr = (utr: string) =>
    void navigator.clipboard?.writeText(utr).then(
      () => toast(t("payreq.utrCopied")),
      () => toast.error(t("payreq.copyFailed")),
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.payments")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("payreq.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11 rounded-full" onClick={() => setAdding(true)}>
            <Plus strokeWidth={1.75} aria-hidden />
            {t("entry.add")}
          </Button>
          <ReceivingButton />
        </div>
      </div>

      {ready && (
        <div role="tablist" aria-label={t("nav.payments")} className="flex flex-wrap gap-2">
          {TABS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={tab === s}
              onClick={() => {
                setTab(s);
                setPage(0);
              }}
              className={cn(
                "min-h-10 rounded-full px-4 text-sm font-semibold transition-colors",
                tab === s
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground shadow-soft",
              )}
            >
              {t(`subscription.req.${s}`)}
              {s === "pending" && (pendingCount.data ?? 0) > 0 && ` (${pendingCount.data})`}
            </button>
          ))}
        </div>
      )}

      {list.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-64 rounded-lg" />
          ))}
        </div>
      ) : list.isError ? (
        <div className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
          <p className="text-destructive text-sm">{t("payreq.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => list.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : !ready ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Database className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("offers.pendingTitle")}</h2>
          <p className="text-muted-foreground mt-2 max-w-md text-sm">{t("payreq.pendingHelp")}</p>
          <code className="bg-muted mt-3 rounded-md px-2 py-1 text-xs break-all">
            20261225170000_offers_payment_requests.sql
          </code>
        </section>
      ) : rows.length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Receipt className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t(`payreq.empty.${tab}`)}</h2>
          {tab === "pending" && (
            <p className="text-muted-foreground mt-2 max-w-sm text-sm">{t("payreq.emptyHelp")}</p>
          )}
        </section>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => {
              const expiry = r.org?.plan_expiry ?? null;
              return (
                <li key={r.id} className="bg-card shadow-soft flex flex-col gap-3 rounded-lg p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-semibold break-words">{r.org?.name ?? "—"}</h2>
                      <p className="text-muted-foreground text-xs break-words">
                        {[r.org?.owner_name, r.org?.phone, r.org?.city].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <StatusChip status={r.status} />
                  </div>
                  <p className="text-2xl font-bold tracking-tight">
                    {formatINR(Number(r.amount_paid))}
                  </p>
                  <div className="bg-muted flex items-center justify-between gap-2 rounded-xl px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-muted-foreground text-[11px] font-medium">UTR</p>
                      <p className="font-mono text-base font-semibold tracking-wider break-all">
                        {r.utr}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 shrink-0 rounded-full"
                      aria-label={t("payreq.copyUtr")}
                      onClick={() => copyUtr(r.utr)}
                    >
                      <Copy strokeWidth={1.75} aria-hidden />
                    </Button>
                  </div>
                  <dl className="grid gap-1.5 text-sm">
                    <Row label={t("payreq.plan")}>
                      {t("payreq.planDays", { plan: r.plan?.name ?? "—", days: r.days })}
                    </Row>
                    <Row label={t("payreq.listPrice")}>{formatINR(Number(r.list_amount))}</Row>
                    {Number(r.discount) > 0 && (
                      <Row label={r.offer?.name ?? t("payreq.offer")}>
                        − {formatINR(Number(r.discount))}
                      </Row>
                    )}
                    {Number(r.referral_discount) > 0 && (
                      <Row label={t("payreq.referral")}>
                        − {formatINR(Number(r.referral_discount))}
                      </Row>
                    )}
                    <Row label={t("payreq.sentAt")}>
                      {formatDateTimeIST(r.created_at, i18n.language)}
                    </Row>
                    {r.status === "pending" ? (
                      <>
                        <Row label={t("payreq.currentExpiry")}>
                          {formatDate(expiry, i18n.language)}
                        </Row>
                        <Row label={t("payreq.newExpiry")}>
                          <span className="text-primary font-semibold">
                            {formatDate(expiryAfterPurchase(expiry, r.days, today), i18n.language)}
                          </span>
                        </Row>
                      </>
                    ) : (
                      r.decided_at && (
                        <Row label={t(`payreq.decidedAt.${r.status}`)}>
                          {formatDateTimeIST(r.decided_at, i18n.language)}
                        </Row>
                      )
                    )}
                  </dl>
                  {r.status === "rejected" && r.reject_reason && (
                    <p className="bg-destructive/10 text-destructive rounded-xl px-3 py-2 text-sm">
                      {t("payreq.reasonLabel")}: {r.reject_reason}
                    </p>
                  )}
                  {r.status === "verified" && (
                    <div className="mt-auto flex gap-2 pt-2">
                      <Button
                        variant="outline"
                        className="min-h-11 flex-1 rounded-full"
                        disabled={finding === r.id}
                        onClick={() => void openEntry(r, setEditing)}
                      >
                        <Pencil strokeWidth={1.75} aria-hidden />
                        {t("entry.edit")}
                      </Button>
                      <Button
                        variant="outline"
                        className="text-destructive min-h-11 flex-1 rounded-full"
                        disabled={finding === r.id}
                        onClick={() => void openEntry(r, setRemoving)}
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden />
                        {t("entry.remove")}
                      </Button>
                    </div>
                  )}
                  {r.status !== "verified" && (
                    <div className="flex gap-2 pt-2">
                      {r.status === "pending" && (
                        <Button
                          variant="ghost"
                          className="min-h-11 flex-1 rounded-full"
                          onClick={() => setFixing(r)}
                        >
                          <Pencil strokeWidth={1.75} aria-hidden />
                          {t("entry.edit")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="text-destructive min-h-11 flex-1 rounded-full"
                        onClick={() => setDropping(r)}
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden />
                        {t("entry.remove")}
                      </Button>
                    </div>
                  )}
                  {r.status === "pending" && (
                    <div className="mt-auto flex gap-2 pt-2">
                      <Button
                        className="min-h-11 flex-1 rounded-full"
                        onClick={() => setAction({ kind: "verify", req: r })}
                      >
                        <CheckCircle2 strokeWidth={1.75} aria-hidden />
                        {t("payreq.verify")}
                      </Button>
                      <Button
                        variant="outline"
                        className="text-destructive min-h-11 flex-1 rounded-full"
                        onClick={() => setAction({ kind: "reject", req: r })}
                      >
                        <XCircle strokeWidth={1.75} aria-hidden />
                        {t("payreq.reject")}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {pages > 1 && (
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                {t("payreq.prev")}
              </Button>
              <span className="text-muted-foreground text-sm">
                {page + 1} / {pages}
              </span>
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("payreq.next")}
              </Button>
            </div>
          )}
        </>
      )}

      <DecisionDialog action={action} today={today} onClose={() => setAction(null)} />
      <RecordSubscriptionDialog open={adding} onOpenChange={setAdding} />
      <EditSubscriptionDialog row={editing} onOpenChange={(o) => !o && setEditing(null)} />
      <DeleteSubscriptionDialog row={removing} onOpenChange={(o) => !o && setRemoving(null)} />
      <MissingEntryDialog req={missing} onClose={() => setMissing(null)} />
      <EditPaymentRequestDialog req={fixing} onClose={() => setFixing(null)} />
      <RemovePaymentRequestDialog req={dropping} onClose={() => setDropping(null)} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function StatusChip({ status }: { status: PaymentRequestStatus }) {
  const { t } = useTranslation();
  const Icon = status === "verified" ? CheckCircle2 : status === "rejected" ? XCircle : Clock;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
        status === "verified" &&
          "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
        status === "rejected" && "bg-destructive/10 text-destructive",
        status === "pending" && "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
      )}
    >
      <Icon className="size-3.5" strokeWidth={2} aria-hidden />
      {t(`subscription.req.${status}`)}
    </span>
  );
}

type Done = { kind: "verified"; expiry: string } | { kind: "rejected"; reason: string };

function DecisionDialog({
  action,
  today,
  onClose,
}: {
  action: Action;
  today: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const req = action?.req ?? null;

  useEffect(() => {
    if (!action) return;
    setReason("");
    setError(null);
    setDone(null);
  }, [action]);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["payment-requests"] }),
      queryClient.invalidateQueries({ queryKey: ["libraries"] }),
      queryClient.invalidateQueries({ queryKey: ["income"] }),
      queryClient.invalidateQueries({ queryKey: ["offers"] }),
    ]);
  };

  const onConfirm = async () => {
    if (!action || !req) return;
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    if (action.kind === "verify") {
      setBusy(true);
      try {
        setError(null);
        const { data, error: err } = await supabase.rpc("lp_verify_payment_request", {
          req: req.id,
        });
        setBusy(false);
        if (err) {
          if (/LP_ALREADY_DECIDED/.test(err.message)) void refresh();
          return setError(t(payreqErrorKey(err)));
        }
        const expiry =
          typeof data === "string"
            ? data
            : expiryAfterPurchase(req.org?.plan_expiry ?? null, req.days, today);
        await refresh();
        toast(t("payreq.verifiedToast", { date: formatDate(expiry, i18n.language) }));
        setDone({ kind: "verified", expiry });
      } catch (err) {
        showSaveError(err, () => void onConfirm());
      } finally {
        setBusy(false);
      }
      return;
    }
    const parsed = rejectInput.safeParse({ reason });
    if (!parsed.success) return setError(t("payreq.errReason"));
    setBusy(true);
    try {
      setError(null);
      const { data, error: err } = await supabase
        .from("payment_requests")
        .update({
          status: "rejected",
          reject_reason: parsed.data.reason,
          decided_at: new Date().toISOString(),
        })
        .eq("id", req.id)
        .eq("status", "pending")
        .select("id");
      setBusy(false);
      if (err) return setError(t(payreqErrorKey(err)));
      if (!data || data.length === 0) {
        void refresh();
        return setError(t("payreq.errDecided"));
      }
      await refresh();
      toast(t("payreq.rejectedToast"));
      setDone({ kind: "rejected", reason: parsed.data.reason });
    } catch (err) {
      showSaveError(err, () => void onConfirm());
    } finally {
      setBusy(false);
    }
  };

  const waText =
    req && done
      ? ownerDecisionMessage(
          t,
          done.kind === "verified"
            ? {
                status: "verified",
                library: req.org?.name ?? "",
                amount: Number(req.amount_paid),
                utr: req.utr,
                expiry: formatDate(done.expiry, i18n.language),
              }
            : {
                status: "rejected",
                library: req.org?.name ?? "",
                amount: Number(req.amount_paid),
                utr: req.utr,
                reason: done.reason,
              },
        )
      : "";

  const QUICK = [t("payreq.quick.notFound"), t("payreq.quick.amount")];

  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        closeLabel={t("libraries.close")}
        className="bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill"
      >
        {action && req && (
          <div className="grid gap-4">
            {done ? (
              <>
                <DialogHeader className="pr-6 text-left">
                  <DialogTitle>
                    {done.kind === "verified" ? t("payreq.doneVerified") : t("payreq.doneRejected")}
                  </DialogTitle>
                  <DialogDescription>
                    {done.kind === "verified"
                      ? t("payreq.doneVerifiedHelp", {
                          name: req.org?.name ?? "",
                          date: formatDate(done.expiry, i18n.language),
                        })
                      : t("payreq.doneRejectedHelp", { name: req.org?.name ?? "" })}
                  </DialogDescription>
                </DialogHeader>
                <DialogFooter className="gap-2">
                  <Button variant="outline" className="min-h-11 rounded-full" onClick={onClose}>
                    {t("subscription.done")}
                  </Button>
                  {req.org?.phone && (
                    <Button asChild className="min-h-11 rounded-full">
                      <a href={whatsappUrl(req.org.phone, waText)} target="_blank" rel="noreferrer">
                        <MessageCircle strokeWidth={1.75} aria-hidden />
                        {t("payreq.tellOwner")}
                      </a>
                    </Button>
                  )}
                </DialogFooter>
              </>
            ) : (
              <>
                <DialogHeader className="pr-6 text-left">
                  <DialogTitle>
                    {action.kind === "verify" ? t("payreq.verifyTitle") : t("payreq.rejectTitle")}
                  </DialogTitle>
                  <DialogDescription>
                    {action.kind === "verify"
                      ? t("payreq.verifyHelp", {
                          amount: formatINR(Number(req.amount_paid)),
                          utr: req.utr,
                        })
                      : t("payreq.rejectHelp", { name: req.org?.name ?? "" })}
                  </DialogDescription>
                </DialogHeader>
                {action.kind === "verify" ? (
                  <dl className="bg-muted grid gap-1.5 rounded-xl p-3 text-sm">
                    <Row label={t("payreq.library")}>{req.org?.name ?? "—"}</Row>
                    <Row label={t("payreq.plan")}>
                      {t("payreq.planDays", { plan: req.plan?.name ?? "—", days: req.days })}
                    </Row>
                    <Row label={t("payreq.listPrice")}>{formatINR(Number(req.list_amount))}</Row>
                    {Number(req.discount) > 0 && (
                      <Row label={req.offer?.name ?? t("payreq.offer")}>
                        − {formatINR(Number(req.discount))}
                      </Row>
                    )}
                    {Number(req.referral_discount) > 0 && (
                      <Row label={t("payreq.referral")}>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                          − {formatINR(Number(req.referral_discount))}
                        </span>
                      </Row>
                    )}
                    <Row label={t("payreq.newExpiry")}>
                      <span className="text-primary font-semibold">
                        {formatDate(
                          expiryAfterPurchase(req.org?.plan_expiry ?? null, req.days, today),
                          i18n.language,
                        )}
                      </span>
                    </Row>
                  </dl>
                ) : (
                  <div className="grid gap-2">
                    <label htmlFor="reject-reason" className="text-sm font-medium">
                      {t("payreq.reasonLabel")}
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {QUICK.map((q) => (
                        <button
                          key={q}
                          type="button"
                          onClick={() => setReason(q)}
                          className="bg-muted min-h-9 rounded-full px-3 text-xs font-medium"
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                    <Textarea
                      id="reject-reason"
                      maxLength={200}
                      rows={3}
                      value={reason}
                      placeholder={t("payreq.reasonPlaceholder")}
                      onChange={(e) => setReason(e.target.value)}
                      className="rounded-xl"
                    />
                    <p className="text-muted-foreground text-xs">{t("payreq.reasonHelp")}</p>
                  </div>
                )}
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
                    disabled={busy}
                    onClick={onClose}
                  >
                    {t("libraries.cancel")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy}
                    className={cn(
                      "min-h-11 rounded-full",
                      action.kind === "reject" && "bg-destructive text-destructive-foreground",
                    )}
                    onClick={() => void onConfirm()}
                  >
                    {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                    {action.kind === "verify"
                      ? t("payreq.verifyConfirm")
                      : t("payreq.rejectConfirm")}
                  </Button>
                </DialogFooter>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
