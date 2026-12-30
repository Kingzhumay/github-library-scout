import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgePercent,
  Gift,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  MessageCircle,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPayDialog } from "@/components/owner/HomeDialogs";
import { AdminQr } from "@/components/owner/AdminQr";
import { ExpiryTimer } from "@/components/layout/ExpiryTimer";
import { formatDate, libraryStatus } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import { useBranch } from "@/lib/branch-context";
import { useTodayIST } from "@/lib/expiry-timer";
import { ADMIN_UPI } from "@/lib/home-helpers";
import { useAdminContact } from "@/lib/home-queries";
import { formatDateTimeIST } from "@/lib/income-helpers";
import {
  PLAN_DAYS,
  adminWhatsAppMessage,
  bestOffer,
  expiryAfterPurchase,
  finalAmount,
  isDuplicateUtr,
  isMissingReferral,
  isMissingPaymentTables,
  isReferralRefused,
  isValidUtr,
  normalizeUtr,
  referralUse,
  upiPayUrl,
  type Offer,
  type PaymentRequestStatus,
} from "@/lib/subscription-pricing";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { PlanChips } from "@/components/admin/PlanFeatures";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/app/subscription")({
  head: () => ({
    meta: [
      { title: "Subscription | LibraryPro" },
      { name: "description", content: "Renew your LibraryPro plan with UPI." },
      { property: "og:title", content: "Subscription | LibraryPro" },
      { property: "og:description", content: "Renew your LibraryPro plan with UPI." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type OrgInfo = {
  name: string;
  plan_id: string | null;
  plan_expiry: string | null;
  suspended: boolean;
  plan: { name: string; price: number } | null;
};
type PlanOption = {
  id: string;
  name: string;
  price: number;
  // 30 Dec: plan details for "Includes" chips (same cache key in PayDialog + Subscription).
  max_seats?: number;
  max_branches?: number;
  max_shifts?: number;
  features?: Record<string, unknown> | null;
};
type RequestRow = {
  id: string;
  plan_id: string;
  days: number;
  amount_paid: number;
  utr: string;
  status: PaymentRequestStatus;
  reject_reason: string | null;
  created_at: string;
  plan: { name: string } | null;
};
type PayData = { ready: boolean; offers: Offer[]; requests: RequestRow[] };

const card = "bg-card shadow-soft rounded-[20px] p-5";

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, isOwner, viewAs, isLoading, role } = useBranch();
  const orgId = branch?.org_id;
  const today = useTodayIST();
  const qc = useQueryClient();
  const contact = useAdminContact();
  const [planId, setPlanId] = useState<string | null>(null);
  const [utr, setUtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{
    plan: string;
    amount: number;
    utr: string;
    referral: number;
  } | null>(null);
  const [useReferral, setUseReferral] = useState(true);
  const [fallbackOpen, setFallbackOpen] = useState(false);

  const org = useQuery({
    queryKey: ["subscription-org", orgId],
    enabled: !!orgId,
    staleTime: STALE_MS,
    queryFn: async (): Promise<OrgInfo | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("organizations")
        .select("name, plan_id, plan_expiry, suspended, plan:plans(name, price)")
        .eq("id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return data as unknown as OrgInfo | null;
    },
  });

  const plans = useQuery({
    queryKey: ["plans", "for-owner"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PlanOption[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, price, max_seats, max_branches, max_shifts, features")
        .eq("active", true)
        .order("price");
      if (error) throw error;
      return ((data ?? []) as PlanOption[]).map((p) => ({ ...p, price: Number(p.price) || 0 }));
    },
  });

  const pay = useQuery({
    queryKey: ["subscription-pay", orgId],
    enabled: !!orgId && isOwner,
    staleTime: STALE_MS,
    queryFn: async (): Promise<PayData> => {
      const supabase = getSupabase();
      if (!supabase) return { ready: false, offers: [], requests: [] };
      const [offers, requests] = await Promise.all([
        // RLS returns only running offers to owners.
        supabase
          .from("offers")
          .select(
            "id, name, kind, value, plan_ids, start_date, end_date, max_uses, used_count, active",
          ),
        supabase
          .from("payment_requests")
          .select(
            "id, plan_id, days, amount_paid, utr, status, reject_reason, created_at, plan:plans(name)",
          )
          .eq("org_id", orgId!)
          .order("created_at", { ascending: false })
          .limit(20),
      ]);
      const err = offers.error ?? requests.error;
      if (err) {
        if (isMissingPaymentTables(err)) return { ready: false, offers: [], requests: [] };
        throw err;
      }
      return {
        ready: true,
        offers: (offers.data ?? []) as Offer[],
        requests: (requests.data ?? []) as unknown as RequestRow[],
      };
    },
  });

  // Step 13E-3: the owner's earned, unused referral ₹ (0 before the 13E-1 migration).
  const referral = useQuery({
    queryKey: ["referral-available", orgId],
    enabled: !!orgId && isOwner && !!pay.data?.ready,
    staleTime: STALE_MS,
    queryFn: async (): Promise<number> => {
      const supabase = getSupabase();
      if (!supabase) return 0;
      const { data, error } = await supabase.rpc("lp_referral_available", { o: orgId! });
      if (error) {
        if (isMissingReferral(error)) return 0;
        throw error;
      }
      const n = Number(data);
      return Number.isFinite(n) && n > 0 ? n : 0;
    },
  });
  const refAvailable = referral.data ?? 0;

  // Default selection: the current plan if it is on sale, else the cheapest one.
  useEffect(() => {
    if (planId || !plans.data?.length) return;
    const current = plans.data.find((p) => p.id === org.data?.plan_id);
    setPlanId((current ?? plans.data[0]!).id);
  }, [planId, plans.data, org.data?.plan_id]);

  const plan = plans.data?.find((p) => p.id === planId) ?? null;
  const price = useMemo(() => {
    if (!plan) return null;
    const best = bestOffer(pay.data?.offers ?? [], plan.id, plan.price, today);
    const discount = best?.discount ?? 0;
    const ref = useReferral ? referralUse(refAvailable, plan.price, discount) : 0;
    return {
      list: plan.price,
      best,
      discount,
      referral: ref,
      total: finalAmount(plan.price, discount + ref),
    };
  }, [plan, pay.data?.offers, today, useReferral, refAvailable]);

  if (isLoading || (orgId && org.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 rounded-[20px]" />
        <Skeleton className="h-64 rounded-[20px]" />
      </div>
    );
  }

  const title = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">{t("subscription.title")}</h1>
      <p className="text-muted-foreground mt-2 text-sm">{t("subscription.subtitle")}</p>
    </div>
  );

  if (!isOwner || role === "staff") {
    return (
      <div className="space-y-6">
        {title}
        <section className={cn(card, "text-center")}>
          <p className="text-muted-foreground text-sm">{t("subscription.ownerOnly")}</p>
        </section>
      </div>
    );
  }

  if (org.isError || !org.data) {
    return (
      <div className="space-y-6">
        {title}
        <section className={cn(card, "text-center")}>
          <p className="text-destructive text-sm">{t("subscription.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => void org.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </section>
      </div>
    );
  }

  const o = org.data;
  const status = libraryStatus(o, today);
  const pending = (pay.data?.requests ?? []).filter((r) => r.status === "pending");
  const newExpiry = expiryAfterPurchase(o.plan_expiry, PLAN_DAYS, today);
  const readOnly = !!viewAs;

  const copyUpi = () =>
    void navigator.clipboard?.writeText(ADMIN_UPI.upi).then(
      () => toast.success(t("home.pay.copied")),
      () => {},
    );

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!plan || !price || !orgId || readOnly) return;
    if (!isValidUtr(utr)) return setError(t("subscription.errUtr"));
    if (price.total <= 0) return setError(t("subscription.errZero"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const clean = normalizeUtr(utr);
      const { error: err } = await supabase.from("payment_requests").insert({
        org_id: orgId,
        plan_id: plan.id,
        days: PLAN_DAYS,
        offer_id: price.best?.offer.id ?? null,
        list_amount: price.list,
        discount: price.discount,
        amount_paid: price.total,
        utr: clean,
        // Only sent when used, so the insert also works before the 13E-1 migration.
        ...(price.referral > 0 ? { referral_discount: price.referral } : {}),
      });
      setBusy(false);
      if (err) {
        if (isDuplicateUtr(err)) return setError(t("subscription.errDuplicate"));
        if (isReferralRefused(err)) {
          void referral.refetch();
          return setError(t("subscription.errReferral"));
        }
        return setError(t("subscription.errSave"));
      }
      setSent({ plan: plan.name, amount: price.total, utr: clean, referral: price.referral });
      setUtr("");
      toast.success(t("subscription.sent"));
      void qc.invalidateQueries({ queryKey: ["subscription-pay", orgId] });
      void qc.invalidateQueries({ queryKey: ["referral-available", orgId] });
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  const waText = sent
    ? adminWhatsAppMessage(t, {
        library: o.name,
        plan: sent.plan,
        amount: sent.amount,
        utr: sent.utr,
        referral: sent.referral,
      })
    : "";

  return (
    <div className="space-y-6">
      {title}

      {/* Current plan */}
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-muted-foreground text-xs">{t("subscription.currentPlan")}</p>
            <p className="text-lg font-semibold">{o.plan?.name ?? "—"}</p>
          </div>
          <span
            className={cn(
              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
              status === "active"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "bg-destructive/10 text-destructive",
            )}
          >
            {t(`libraries.status.${status}`)}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span>
            {t("subscription.validTill")}{" "}
            <strong>{formatDate(o.plan_expiry, i18n.language)}</strong>
          </span>
          <ExpiryTimer expiry={o.plan_expiry} />
        </div>
        {o.suspended && (
          <p className="text-destructive mt-3 text-sm">{t("subscription.suspended")}</p>
        )}
      </section>

      {pay.isLoading ? (
        <Skeleton className="h-64 rounded-[20px]" />
      ) : pay.isError ? (
        <section className={cn(card, "text-center")}>
          <p className="text-destructive text-sm">{t("subscription.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => void pay.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </section>
      ) : !pay.data?.ready ? (
        // Before the 13D-1 migration: the old "pay + WhatsApp" flow.
        <section className={cn(card, "text-center")}>
          <p className="text-muted-foreground text-sm">{t("subscription.notReady")}</p>
          <Button className="mt-4 min-h-11 rounded-full" onClick={() => setFallbackOpen(true)}>
            {t("home.plan.pay")}
          </Button>
          <AdminPayDialog open={fallbackOpen} onOpenChange={setFallbackOpen} />
        </section>
      ) : (
        <>
          {pending.length > 0 && !sent && (
            <section
              role="status"
              className="flex items-start gap-3 rounded-[20px] bg-sky-500/10 p-4 text-sky-800 dark:text-sky-300"
            >
              <Clock className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <p className="text-sm font-semibold">
                {t("subscription.pendingNote", { count: pending.length })}
              </p>
            </section>
          )}

          {sent ? (
            <section className={cn(card, "space-y-4 text-center")}>
              <CheckCircle2
                className="mx-auto size-12 text-emerald-600"
                strokeWidth={1.75}
                aria-hidden
              />
              <div>
                <h2 className="text-lg font-bold">{t("subscription.sentTitle")}</h2>
                <p className="text-muted-foreground mt-1 text-sm">{t("subscription.sentHelp")}</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button asChild className="min-h-11 rounded-full">
                  <a href={whatsappUrl(contact.data, waText)} target="_blank" rel="noreferrer">
                    <MessageCircle strokeWidth={1.75} aria-hidden />
                    {t("subscription.tellAdmin")}
                  </a>
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11 rounded-full"
                  onClick={() => setSent(null)}
                >
                  {t("subscription.done")}
                </Button>
              </div>
            </section>
          ) : (
            <form onSubmit={onSubmit} className="space-y-6" noValidate>
              {/* 1. Plan */}
              <section className={card}>
                <h2 className="mb-3 font-semibold">{t("subscription.step1")}</h2>
                {(plans.data ?? []).length === 0 ? (
                  <p className="text-muted-foreground text-sm">{t("subscription.noPlans")}</p>
                ) : (
                  <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">
                    {plans.data!.map((p) => {
                      const off = bestOffer(pay.data!.offers, p.id, p.price, today);
                      const selected = p.id === planId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setPlanId(p.id)}
                          className={cn(
                            "flex min-h-14 items-start justify-between gap-3 rounded-2xl border-2 px-4 py-3 text-left transition-colors",
                            selected ? "border-primary bg-primary/5" : "border-border",
                          )}
                        >
                          <span className="min-w-0">
                            <span className="block font-semibold">{p.name}</span>
                            {p.id === o.plan_id && (
                              <span className="text-muted-foreground text-xs">
                                {t("subscription.yourPlan")}
                              </span>
                            )}
                            <PlanChips plan={p} />
                          </span>
                          <span className="shrink-0 text-right">
                            {off ? (
                              <>
                                <span className="text-muted-foreground block text-xs line-through">
                                  {formatINR(p.price)}
                                </span>
                                <span className="font-bold">
                                  {formatINR(finalAmount(p.price, off.discount))}
                                </span>
                              </>
                            ) : (
                              <span className="font-bold">{formatINR(p.price)}</span>
                            )}
                            <span className="text-muted-foreground block text-xs">
                              {t("subscription.perDays", { days: PLAN_DAYS })}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {plan && price && (
                <>
                  {/* Summary */}
                  <section className={card}>
                    <dl className="grid gap-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {t("subscription.price", { days: PLAN_DAYS })}
                        </dt>
                        <dd>{formatINR(price.list)}</dd>
                      </div>
                      {price.best && (
                        <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
                          <dt className="flex items-center gap-1.5">
                            <BadgePercent className="size-4" strokeWidth={1.75} aria-hidden />
                            {price.best.offer.name}
                          </dt>
                          <dd>− {formatINR(price.discount)}</dd>
                        </div>
                      )}
                      {price.referral > 0 && (
                        <div className="flex justify-between gap-3 text-emerald-700 dark:text-emerald-400">
                          <dt className="flex items-center gap-1.5">
                            <Gift className="size-4" strokeWidth={1.75} aria-hidden />
                            {t("subscription.referralApplied")}
                          </dt>
                          <dd>− {formatINR(price.referral)}</dd>
                        </div>
                      )}
                      <div className="border-border flex justify-between gap-3 border-t pt-2 text-base font-bold">
                        <dt>{t("subscription.toPay")}</dt>
                        <dd>{formatINR(price.total)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-muted-foreground">{t("subscription.newExpiry")}</dt>
                        <dd className="font-medium">{formatDate(newExpiry, i18n.language)}</dd>
                      </div>
                    </dl>
                    <p className="text-muted-foreground mt-3 text-xs">
                      {t("subscription.expiryNote")}
                    </p>
                    {refAvailable > 0 && (
                      <div className="bg-muted mt-4 rounded-2xl p-3">
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
                          <input
                            type="checkbox"
                            className="accent-primary size-5 shrink-0"
                            checked={useReferral}
                            disabled={readOnly}
                            onChange={(e) => setUseReferral(e.target.checked)}
                          />
                          <span>
                            {t("subscription.referralUse", { amount: formatINR(refAvailable) })}
                          </span>
                        </label>
                        {useReferral && price.referral > 0 && price.referral % 100 !== 0 && (
                          <p className="text-muted-foreground mt-1 text-xs">
                            {t("subscription.referralLeftover")}
                          </p>
                        )}
                      </div>
                    )}
                  </section>

                  {/* 2. Pay */}
                  <section className={cn(card, "space-y-4")}>
                    <h2 className="font-semibold">
                      {t("subscription.step2", { amount: formatINR(price.total) })}
                    </h2>
                    <AdminQr />
                    <div className="bg-muted flex items-center justify-between gap-2 rounded-2xl p-4">
                      <div className="min-w-0">
                        <p className="text-muted-foreground text-xs">{ADMIN_UPI.name}</p>
                        <p className="truncate font-semibold">{ADMIN_UPI.upi}</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11 shrink-0 rounded-full"
                        onClick={copyUpi}
                        aria-label={t("home.pay.copy")}
                      >
                        <Copy strokeWidth={1.75} aria-hidden />
                      </Button>
                    </div>
                    {price.total > 0 && (
                      <Button asChild variant="outline" className="min-h-11 w-full rounded-full">
                        <a
                          href={upiPayUrl({
                            upi: ADMIN_UPI.upi,
                            name: ADMIN_UPI.name,
                            amount: price.total,
                            note: `LibraryPro ${plan.name}`,
                          })}
                        >
                          <CreditCard strokeWidth={1.75} aria-hidden />
                          {t("subscription.openUpi", { amount: formatINR(price.total) })}
                        </a>
                      </Button>
                    )}
                  </section>

                  {/* 3. UTR */}
                  <section className={cn(card, "space-y-3")}>
                    <h2 className="font-semibold">{t("subscription.step3")}</h2>
                    <label htmlFor="sub-utr" className="text-sm font-medium">
                      {t("subscription.utr")}
                    </label>
                    <Input
                      id="sub-utr"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={16}
                      placeholder="123456789012"
                      value={utr}
                      disabled={readOnly}
                      onChange={(e) => {
                        setUtr(e.target.value.replace(/[^\d\s]/g, ""));
                        setError(null);
                      }}
                      className="min-h-11 rounded-xl tracking-widest"
                    />
                    <p className="text-muted-foreground text-xs">{t("subscription.utrHelp")}</p>
                    {error && (
                      <p role="alert" className="text-destructive text-sm">
                        {error}
                      </p>
                    )}
                    <Button
                      type="submit"
                      disabled={busy || readOnly || price.total <= 0}
                      className="min-h-12 w-full rounded-full"
                    >
                      {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                      {t("subscription.submit")}
                    </Button>
                    {price.total <= 0 && (
                      <p className="text-muted-foreground text-xs">{t("subscription.errZero")}</p>
                    )}
                  </section>
                </>
              )}
            </form>
          )}

          {/* History */}
          {(pay.data?.requests ?? []).length > 0 && (
            <section className={card}>
              <h2 className="mb-3 font-semibold">{t("subscription.history")}</h2>
              <ul className="divide-border divide-y">
                {pay.data!.requests.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {r.plan?.name ?? "—"} · {formatINR(Number(r.amount_paid))}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        UTR {r.utr} · {formatDateTimeIST(r.created_at, i18n.language)}
                      </p>
                      {r.status === "rejected" && r.reject_reason && (
                        <p className="text-destructive mt-1 text-xs">{r.reject_reason}</p>
                      )}
                    </div>
                    <RequestChip status={r.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function RequestChip({ status }: { status: PaymentRequestStatus }) {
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
