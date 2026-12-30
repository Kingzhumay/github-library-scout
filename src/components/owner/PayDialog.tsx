import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Copy, Loader2, MessageCircle, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AdminQr } from "./AdminQr";
import { dialogClass } from "./BranchSettingsDialog";
import { useBranch } from "@/lib/branch-context";
import { useTodayIST } from "@/lib/expiry-timer";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import { ADMIN_UPI } from "@/lib/home-helpers";
import { useAdminContact } from "@/lib/home-queries";
import {
  PLAN_DAYS,
  adminWhatsAppMessage,
  bestOffer,
  finalAmount,
  isDuplicateUtr,
  isMissingPaymentTables,
  isMissingReferral,
  isReferralRefused,
  isValidUtr,
  normalizeUtr,
  referralUse,
  upiPayUrl,
  type Offer,
} from "@/lib/subscription-pricing";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";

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

/**
 * Pay subscription window (plan banner, Subscription page fallback):
 * 1. pick a plan (offers + referral ₹ applied, same rules as the Subscription page),
 * 2. scan / open UPI with the amount filled,
 * 3. owner types the 12-digit UTR and submits it for the Super Admin to verify, and/or
 *    sends the payment screenshot on WhatsApp (message has library, plan, amount, UTR).
 * Staff and "view as" can't submit (owner-only); they still see plans and WhatsApp.
 */
export function AdminPayDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const contact = useAdminContact();
  const today = useTodayIST();
  const { branch, isOwner, viewAs, role } = useBranch();
  const orgId = branch?.org_id;
  const canSubmit = isOwner && !viewAs && role !== "staff";
  const [planId, setPlanId] = useState<string | null>(null);
  const [utr, setUtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentUtr, setSentUtr] = useState<string | null>(null);

  const plans = useQuery({
    queryKey: ["plans", "for-owner"],
    enabled: open,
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
  const current = useQuery({
    queryKey: ["pay-dialog-org", orgId],
    enabled: open && !!orgId,
    staleTime: STALE_MS,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data } = await supabase
        .from("organizations")
        .select("name, plan_id")
        .eq("id", orgId!)
        .maybeSingle();
      return (data as { name: string; plan_id: string | null } | null) ?? null;
    },
  });
  const offers = useQuery({
    queryKey: ["pay-dialog-offers"],
    enabled: open && canSubmit,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ ready: boolean; offers: Offer[] }> => {
      const supabase = getSupabase();
      if (!supabase) return { ready: false, offers: [] };
      const { data, error } = await supabase
        .from("offers")
        .select(
          "id, name, kind, value, plan_ids, start_date, end_date, max_uses, used_count, active",
        );
      if (error) {
        if (isMissingPaymentTables(error)) return { ready: false, offers: [] };
        throw error;
      }
      return { ready: true, offers: (data ?? []) as Offer[] };
    },
  });
  const referral = useQuery({
    queryKey: ["referral-available", orgId],
    enabled: open && canSubmit && !!orgId && !!offers.data?.ready,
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

  useEffect(() => {
    if (!open) {
      setError(null);
      setSentUtr(null);
      return;
    }
    if (planId || !plans.data?.length) return;
    const cur = plans.data.find((p) => p.id === current.data?.plan_id);
    setPlanId((cur ?? plans.data[0]!).id);
  }, [open, planId, plans.data, current.data?.plan_id]);

  const plan = plans.data?.find((p) => p.id === planId) ?? null;
  const price = useMemo(() => {
    if (!plan) return null;
    const best = bestOffer(offers.data?.offers ?? [], plan.id, plan.price, today);
    const discount = best?.discount ?? 0;
    const ref = canSubmit ? referralUse(referral.data ?? 0, plan.price, discount) : 0;
    return {
      list: plan.price,
      best,
      discount,
      referral: ref,
      total: finalAmount(plan.price, discount + ref),
    };
  }, [plan, offers.data?.offers, today, referral.data, canSubmit]);

  const library = current.data?.name ?? branch?.name ?? "";
  const cleanUtr = normalizeUtr(utr);
  const waText =
    plan && price
      ? isValidUtr(utr)
        ? adminWhatsAppMessage(t, {
            library,
            plan: plan.name,
            amount: price.total,
            utr: cleanUtr,
            referral: price.referral,
          })
        : t("home.pay.waPlan", {
            library,
            plan: plan.name,
            amount: formatINR(price.total),
            interpolation: { escapeValue: false },
          })
      : t("home.pay.waText");

  const copy = () =>
    void navigator.clipboard?.writeText(ADMIN_UPI.upi).then(
      () => toast.success(t("home.pay.copied")),
      () => {},
    );

  const submit = async () => {
    if (!plan || !price || !orgId || !canSubmit) return;
    if (!isValidUtr(utr)) return setError(t("subscription.errUtr"));
    if (price.total <= 0) return setError(t("subscription.errZero"));
    if (offers.data && !offers.data.ready) return setError(t("home.pay.notReady"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const { error: err } = await supabase.from("payment_requests").insert({
        org_id: orgId,
        plan_id: plan.id,
        days: PLAN_DAYS,
        offer_id: price.best?.offer.id ?? null,
        list_amount: price.list,
        discount: price.discount,
        amount_paid: price.total,
        utr: cleanUtr,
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
      setSentUtr(cleanUtr);
      toast.success(t("subscription.sent"));
      void qc.invalidateQueries({ queryKey: ["subscription-pay", orgId] });
      void qc.invalidateQueries({ queryKey: ["referral-available", orgId] });
    } catch (err) {
      showSaveError(err, () => void submit());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("home.pay.title")}</DialogTitle>
          <DialogDescription>{t("home.pay.help2")}</DialogDescription>
        </DialogHeader>

        {/* 1. Plan */}
        <div className="grid gap-2">
          <p id="pay-plan" className="text-sm font-semibold">
            {t("home.pay.step1")}
          </p>
          {plans.isLoading ? (
            <Loader2 className="text-muted-foreground size-5 animate-spin" aria-hidden />
          ) : !plans.data?.length ? (
            <p className="text-muted-foreground text-sm">{t("home.pay.noPlans")}</p>
          ) : (
            <div role="radiogroup" aria-labelledby="pay-plan" className="grid gap-2">
              {plans.data.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={planId === p.id}
                  onClick={() => setPlanId(p.id)}
                  className={cn(
                    "flex min-h-12 items-center justify-between gap-3 rounded-2xl border px-4 py-2 text-left",
                    planId === p.id
                      ? "border-primary bg-primary/10"
                      : "border-border hover:bg-muted",
                  )}
                >
                  <span className="min-w-0 font-medium break-words">
                    {p.name}
                    {p.id === current.data?.plan_id && (
                      <span className="text-muted-foreground ml-1 text-xs">
                        ({t("home.pay.current")})
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">
                    {formatINR(p.price)}
                    <span className="text-muted-foreground text-xs font-normal">
                      {" "}
                      / {PLAN_DAYS} {t("home.daysShort")}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {price && (price.discount > 0 || price.referral > 0) && (
            <div className="bg-muted space-y-1 rounded-2xl p-3 text-sm">
              {price.discount > 0 && (
                <p className="flex justify-between gap-2">
                  <span className="break-words">{price.best?.offer.name}</span>
                  <span className="tabular-nums">− {formatINR(price.discount)}</span>
                </p>
              )}
              {price.referral > 0 && (
                <p className="flex justify-between gap-2">
                  <span>{t("subscription.wa.referral")}</span>
                  <span className="tabular-nums">− {formatINR(price.referral)}</span>
                </p>
              )}
            </div>
          )}
          {price && (
            <p className="flex items-baseline justify-between text-base font-bold">
              <span>{t("home.pay.toPay")}</span>
              <span className="tabular-nums">{formatINR(price.total)}</span>
            </p>
          )}
        </div>

        {/* 2. Pay */}
        <div className="grid gap-2 border-t pt-3">
          <p className="text-sm font-semibold">{t("home.pay.step2")}</p>
          <AdminQr />
          <div className="bg-muted flex items-center justify-between gap-2 rounded-[20px] p-4">
            <div className="min-w-0">
              <p className="text-muted-foreground text-xs">{ADMIN_UPI.name}</p>
              <p className="truncate font-semibold">{ADMIN_UPI.upi}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 shrink-0 rounded-full"
              onClick={copy}
              aria-label={t("home.pay.copy")}
            >
              <Copy strokeWidth={1.75} aria-hidden />
            </Button>
          </div>
          <Button asChild variant="outline" className="min-h-11 rounded-full">
            <a
              href={upiPayUrl({
                upi: ADMIN_UPI.upi,
                name: ADMIN_UPI.name,
                amount: price?.total ?? 0,
                ...(plan ? { note: `LibraryPro ${plan.name}` } : {}),
              })}
            >
              {price
                ? t("home.pay.openUpiAmount", { amount: formatINR(price.total) })
                : t("home.pay.openUpi")}
            </a>
          </Button>
        </div>

        {/* 3. Tell the Super Admin */}
        <div className="grid gap-2 border-t pt-3">
          <p className="text-sm font-semibold">{t("home.pay.step3")}</p>
          {sentUtr ? (
            <p
              role="status"
              className="bg-primary/10 text-primary flex items-start gap-2 rounded-2xl p-3 text-sm font-medium"
            >
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
              {t("home.pay.submitted", { utr: sentUtr })}
            </p>
          ) : (
            <>
              <label htmlFor="pay-utr" className="text-sm font-medium">
                {t("subscription.utr")}
              </label>
              <Input
                id="pay-utr"
                inputMode="numeric"
                autoComplete="off"
                maxLength={12}
                value={utr}
                onChange={(e) => {
                  setUtr(e.target.value.replace(/\D/g, ""));
                  setError(null);
                }}
                placeholder="123456789012"
                className="min-h-12 rounded-xl font-mono tracking-wider"
              />
              <p className="text-muted-foreground text-xs">{t("subscription.utrHelp")}</p>
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              {canSubmit ? (
                <Button
                  type="button"
                  disabled={busy || !plan}
                  onClick={() => void submit()}
                  className="min-h-11 rounded-full"
                >
                  {busy ? (
                    <Loader2 className="animate-spin" aria-hidden />
                  ) : (
                    <Send strokeWidth={1.75} aria-hidden />
                  )}
                  {t("home.pay.submitUtr")}
                </Button>
              ) : (
                <p className="text-muted-foreground text-xs">{t("home.pay.ownerOnly")}</p>
              )}
            </>
          )}
          <Button
            asChild
            variant={sentUtr ? "default" : "outline"}
            className="min-h-11 rounded-full"
          >
            <a href={whatsappUrl(contact.data, waText)} target="_blank" rel="noreferrer">
              <MessageCircle strokeWidth={1.75} aria-hidden />
              {t("home.pay.sendSs")}
            </a>
          </Button>
          <p className="text-muted-foreground text-xs">{t("home.pay.ssHelp")}</p>
          {canSubmit && (
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                void navigate({ to: "/app/subscription" });
              }}
              className="text-primary min-h-11 text-sm font-semibold"
            >
              {t("home.pay.fullPage")}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
