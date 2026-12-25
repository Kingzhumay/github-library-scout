import { createContext, useState, type FormEvent } from "react";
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

export const LibraryFormContext = createContext<() => void>(() => {});

type Plan = { id: string; name: string; price: number };
const empty = { libraryName: "", ownerName: "", mobile: "", city: "", planId: "", planExpiry: "" };
const fields = [
  ["libraryName", "name", "text"],
  ["ownerName", "owner", "text"],
  ["mobile", "phone", "tel"],
  ["city", "city", "text"],
] as const;
const selectClass =
  "lp-select border-input bg-transparent min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none";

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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<OwnerCredentials | null>(null);
  const [copied, setCopied] = useState(false);

  const plans = useQuery({
    queryKey: ["plans", "active"],
    enabled: open,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Plan[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, price")
        .eq("active", true)
        .order("price");
      if (error) throw error;
      return (data ?? []) as Plan[];
    },
  });

  const close = (next: boolean) => {
    if (busy) return;
    if (!next) {
      setCreds(null);
      setError(null);
      setCopied(false);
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
    if (!form.planId) return setError(t("libraries.errPlan"));
    if (!form.planExpiry) return setError(t("libraries.errExpiry"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setError(null);
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return setError(t("libraries.err.LP_UNAUTHORIZED"));
      const result = await callCreateOwner({ data: { ...form, accessToken } });
      setCreds(result);
      setForm(empty);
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
        className="bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill"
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
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("actions.addLibrary")}</DialogTitle>
              <DialogDescription className="leading-relaxed">
                {t("libraries.formHelp")}
              </DialogDescription>
            </DialogHeader>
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
                      [key]: type === "tel" ? e.target.value.replace(/\D/g, "") : e.target.value,
                    }))
                  }
                  className="min-h-11 rounded-xl"
                />
              </div>
            ))}
            <div className="grid gap-2">
              <label htmlFor="library-plan" className="text-sm font-medium">
                {t("libraries.plan")}
              </label>
              <select
                id="library-plan"
                className={selectClass}
                value={form.planId}
                disabled={plans.isLoading}
                onChange={(e) => setForm((f) => ({ ...f, planId: e.target.value }))}
              >
                <option value="">
                  {plans.isLoading ? t("auth.loading") : t("libraries.choosePlan")}
                </option>
                {(plans.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.price}
                  </option>
                ))}
              </select>
              {plans.isError && (
                <p className="text-destructive text-sm">{t("libraries.plansError")}</p>
              )}
            </div>
            <div className="grid gap-2">
              <label htmlFor="library-expiry" className="text-sm font-medium">
                {t("libraries.expiry")}
              </label>
              <Input
                id="library-expiry"
                type="date"
                value={form.planExpiry}
                onChange={(e) => setForm((f) => ({ ...f, planExpiry: e.target.value }))}
                className="min-h-11 rounded-xl"
              />
            </div>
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
