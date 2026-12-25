import { createContext, useEffect, useState, type FormEvent } from "react";
import { PaymentFields } from "@/components/admin/PaymentFields";
import { DEFAULT_PAYMENT, normalizePayment, type PaymentDraft } from "@/lib/income-helpers";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, KeyRound, Loader2, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { MOBILE_RE, ownerErrorCode, type OwnerCredentials } from "@/lib/owner-credentials";
import { createOwner } from "@/lib/create-owner.functions";
import { getSupabase } from "@/lib/supabase";
import { extendFrom, todayIST } from "@/lib/admin-data";
import { useSaveOrgLogo } from "@/lib/org-logo";
import { OrgLogoPicker } from "@/components/admin/OrgLogoPicker";
import { PlanFeatures, type PlanWithFeatures } from "@/components/admin/PlanFeatures";
import { cn } from "@/lib/utils";
import {
  JOIN_PARAMS,
  isValidRefCode,
  normalizeRefCode,
  readJoinPrefill,
} from "@/lib/referral-helpers";

export const LibraryFormContext = createContext<() => void>(() => {});

type Plan = PlanWithFeatures & { id: string; name: string; price: number };
const empty = {
  libraryName: "",
  ownerName: "",
  mobile: "",
  city: "",
  planId: "",
  planExpiry: "",
  referralCode: "",
};
const fields = [
  ["libraryName", "name", "text"],
  ["ownerName", "owner", "text"],
  ["mobile", "phone", "tel"],
  ["city", "city", "text"],
] as const;

export function LibraryDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const callCreateOwner = useServerFn(createOwner);
  const queryClient = useQueryClient();
  const [form, setForm] = useState(empty);
  const [payment, setPayment] = useState<PaymentDraft>(DEFAULT_PAYMENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<OwnerCredentials | null>(null);
  const [copied, setCopied] = useState(false);
  const [logo, setLogo] = useState<string | null>(null);
  const saveLogo = useSaveOrgLogo();

  const plans = useQuery({
    queryKey: ["plans", "active"],
    enabled: open,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Plan[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, price, max_seats, max_branches, max_shifts, features")
        .eq("active", true)
        .order("price");
      if (error) throw error;
      return (data ?? []) as Plan[];
    },
  });

  // Opened from a referral WhatsApp link (/admin?join=1&ref=...): fill the form once,
  // then drop the details from the address bar.
  useEffect(() => {
    if (!open) return;
    const pre = readJoinPrefill(window.location.search);
    if (!pre) return;
    setCreds(null);
    setForm((f) => ({
      ...f,
      libraryName: pre.libraryName || f.libraryName,
      ownerName: pre.ownerName || f.ownerName,
      mobile: pre.mobile || f.mobile,
      city: pre.city || f.city,
      referralCode: pre.ref || f.referralCode,
    }));
    const url = new URL(window.location.href);
    JOIN_PARAMS.forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [open]);

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setCreds(null);
      setError(null);
      setCopied(false);
      setLogo(null);
    }
    onOpenChange(next);
  };

  const message = creds
    ? t("libraries.credsMessage", {
        library: creds.libraryName,
        mobile: creds.mobile,
        password: creds.password,
        url: typeof window === "undefined" ? "" : window.location.origin,
      })
    : "";

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.libraryName.trim().length < 2) return setError(t("libraries.errName"));
    if (form.ownerName.trim().length < 2) return setError(t("libraries.errOwner"));
    if (!MOBILE_RE.test(form.mobile)) return setError(t("login.invalidMobile"));
    if (form.referralCode && !isValidRefCode(form.referralCode))
      return setError(t("libraries.err.LP_REFERRAL_INVALID"));
    if (!form.planId) return setError(t("libraries.errPlan"));
    if (!form.planExpiry) return setError(t("libraries.errExpiry"));
    const pay = normalizePayment(payment);
    if (!pay) return setError(t("income.errAmount"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setError(null);
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return setError(t("libraries.err.LP_UNAUTHORIZED"));
      const result = await callCreateOwner({ data: { ...form, accessToken, payment: pay } });
      if (logo && result.orgId) {
        try {
          await saveLogo(result.orgId, logo);
        } catch (err) {
          toast.error(
            t(
              err instanceof Error && err.message === "LP_LOGO_PENDING"
                ? "orgLogo.pending"
                : "orgLogo.failed",
            ),
          );
        }
      }
      setCreds(result);
      setForm(empty);
      setPayment(DEFAULT_PAYMENT);
      setLogo(null);
      void queryClient.invalidateQueries({ queryKey: ["income"] });
      void queryClient.invalidateQueries({ queryKey: ["libraries"] });
      toast(t("libraries.created"));
    } catch (err) {
      setError(t(`libraries.err.${ownerErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast(t("libraries.copied"));
    } catch {
      toast(t("libraries.copyFailed"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        closeLabel={t("libraries.close")}
        className={cn(
          "bg-card shadow-pill z-[70] overflow-y-auto border-0",
          creds
            ? "max-h-[90dvh] w-[calc(100%-2rem)] rounded-lg"
            : "h-[100dvh] max-h-[100dvh] w-full max-w-none rounded-none p-0 sm:h-auto sm:max-h-[92dvh] sm:max-w-2xl sm:rounded-lg",
        )}
      >
        {creds ? (
          <>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("libraries.credsTitle")}</DialogTitle>
              <DialogDescription className="leading-relaxed">
                {t("libraries.credsHelp")}
              </DialogDescription>
            </DialogHeader>
            <dl className="bg-muted grid gap-3 rounded-xl p-4">
              {(
                [
                  ["libraries.name", creds.libraryName],
                  ["login.mobile", creds.mobile],
                  ["libraries.tempPassword", creds.password],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground text-xs">{t(label)}</dt>
                  <dd className="font-mono text-lg font-semibold break-all">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-muted-foreground flex gap-2 text-sm">
              <KeyRound className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
              {t("libraries.credsOnce")}
            </p>
            <DialogFooter className="gap-2">
              <Button variant="outline" className="min-h-11 rounded-full" onClick={copy}>
                {copied ? (
                  <Check strokeWidth={1.75} aria-hidden />
                ) : (
                  <Copy strokeWidth={1.75} aria-hidden />
                )}
                {t("libraries.copy")}
              </Button>
              <Button asChild className="min-h-11 rounded-full">
                <a
                  href={`https://wa.me/91${creds.mobile}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle strokeWidth={1.75} aria-hidden />
                  {t("libraries.whatsapp")}
                </a>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} className="flex min-h-full flex-col" noValidate>
            <DialogHeader className="px-5 pt-6 pr-12 text-left">
              <DialogTitle className="text-xl">{t("actions.addLibrary")}</DialogTitle>
              <DialogDescription className="leading-relaxed">
                {t("libraries.formHelp")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid flex-1 gap-6 px-5 py-5">
              <section className="grid gap-3" aria-labelledby="library-logo-title">
                <h3 id="library-logo-title" className="text-sm font-semibold">
                  {t("orgLogo.title")}
                </h3>
                <OrgLogoPicker
                  value={logo}
                  onChange={setLogo}
                  name={form.libraryName || "Library"}
                />
                <p className="text-muted-foreground text-xs">{t("orgLogo.help")}</p>
              </section>
              <section className="grid gap-4" aria-labelledby="library-details-title">
                <h3 id="library-details-title" className="text-sm font-semibold">
                  {t("libraries.detailsTitle")}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  {fields.map(([key, label, type]) => (
                    <div key={key} className="grid gap-2">
                      <label htmlFor={`library-${key}`} className="text-sm font-medium">
                        {t(`libraries.${label}`)}
                      </label>
                      <Input
                        id={`library-${key}`}
                        name={key}
                        type={type}
                        inputMode={type === "tel" ? "numeric" : undefined}
                        maxLength={type === "tel" ? 10 : 120}
                        autoComplete="off"
                        value={form[key]}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            [key]:
                              type === "tel" ? e.target.value.replace(/\D/g, "") : e.target.value,
                          }))
                        }
                        className="min-h-11 rounded-xl"
                      />
                    </div>
                  ))}
                </div>
                <div className="grid gap-2 sm:max-w-xs">
                  <label htmlFor="library-referralCode" className="text-sm font-medium">
                    {t("libraries.referralCode")}
                  </label>
                  <Input
                    id="library-referralCode"
                    name="referralCode"
                    maxLength={6}
                    autoComplete="off"
                    autoCapitalize="characters"
                    value={form.referralCode}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, referralCode: normalizeRefCode(e.target.value) }))
                    }
                    className="min-h-11 rounded-xl font-mono tracking-widest uppercase"
                  />
                  <p className="text-muted-foreground text-xs">{t("libraries.referralHelp")}</p>
                </div>
              </section>
              <section className="grid gap-3" aria-labelledby="library-plan-title">
                <h3 id="library-plan-title" className="text-sm font-semibold">
                  {t("libraries.choosePlanTitle")}
                </h3>
                {plans.isLoading ? (
                  <p className="text-muted-foreground text-sm">{t("auth.loading")}</p>
                ) : plans.isError ? (
                  <p className="text-destructive text-sm">{t("libraries.plansError")}</p>
                ) : (
                  <div role="radiogroup" className="grid gap-3 sm:grid-cols-3">
                    {(plans.data ?? []).map((p) => {
                      const on = form.planId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => {
                            setForm((f) => ({
                              ...f,
                              planId: p.id,
                              planExpiry: f.planExpiry || extendFrom(todayIST(), 30),
                            }));
                            setPayment((x) => ({ ...x, amount: String(p.price) }));
                          }}
                          className={cn(
                            "focus-visible:ring-ring grid gap-3 rounded-2xl border-2 p-4 text-left transition-colors outline-hidden focus-visible:ring-3",
                            on
                              ? "border-primary bg-primary/5"
                              : "border-border bg-card hover:bg-muted/50",
                          )}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-semibold">{p.name}</span>
                            {on && (
                              <Check
                                className="text-primary size-5 shrink-0"
                                strokeWidth={2}
                                aria-hidden
                              />
                            )}
                          </span>
                          <span>
                            <span className="text-2xl font-bold">
                              ₹{Number(p.price).toLocaleString("en-IN")}
                            </span>
                            <span className="text-muted-foreground text-xs">
                              {" "}
                              {t("plans.perMonth")}
                            </span>
                          </span>
                          <PlanFeatures plan={p} compact />
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
              <section className="grid gap-3" aria-labelledby="library-expiry-title">
                <h3 id="library-expiry-title" className="text-sm font-semibold">
                  {t("libraries.expiry")}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {[30, 90, 180, 365].map((days) => (
                    <Button
                      key={days}
                      type="button"
                      variant="outline"
                      className="min-h-11 rounded-full"
                      onClick={() =>
                        setForm((f) => ({ ...f, planExpiry: extendFrom(todayIST(), days) }))
                      }
                    >
                      {t("libraries.plusDays", { days })}
                    </Button>
                  ))}
                </div>
                <Input
                  id="library-expiry"
                  type="date"
                  aria-label={t("libraries.expiry")}
                  value={form.planExpiry}
                  onChange={(e) => setForm((f) => ({ ...f, planExpiry: e.target.value }))}
                  className="min-h-11 rounded-xl"
                />
              </section>
              <PaymentFields idPrefix="library" value={payment} onChange={setPayment} />
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter className="bg-card sticky bottom-0 gap-2 border-t px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() => close(false)}
              >
                {t("libraries.cancel")}
              </Button>
              <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
                {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                {busy ? t("libraries.creating") : t("libraries.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
