import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatINR } from "@/lib/booking-helpers";
import { parsePayReqFix } from "@/lib/payreq-fix";
import type { PayReqRow } from "@/lib/payreq-helpers";
import { getSupabase } from "@/lib/supabase";
import { showSaveError } from "@/lib/save-guard";

/**
 * Pending / rejected requests are NOT income yet (analytics reads plan_history, which is
 * written only on Verify). So fixing or removing them never changes analytics; after a
 * fixed request is verified, its corrected amount flows into income + analytics.
 * Verified requests are edited/removed through their income entry (same page).
 */
function useRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [["payment-requests"], ["libraries"], ["income"], ["analytics"]].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

export function EditPaymentRequestDialog({
  req,
  onClose,
}: {
  req: PayReqRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [utr, setUtr] = useState("");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!req) return;
    setUtr(req.utr);
    setAmount(String(Number(req.amount_paid)));
    setDays(String(req.days));
    setError(null);
  }, [req]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!req) return;
    const parsed = parsePayReqFix({ utr, amount, days });
    if (typeof parsed === "string") return setError(t(`payreqFix.err.${parsed}`));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      // Only while still pending: a request verified meanwhile is left alone.
      const { data, error: err } = await supabase
        .from("payment_requests")
        .update(parsed)
        .eq("id", req.id)
        .eq("status", "pending")
        .select("id");
      setBusy(false);
      if (err) {
        if (err.code === "23505") return setError(t("payreqFix.err.dupUtr"));
        return setError(t("payreqFix.err.failed"));
      }
      if (!data?.length) {
        void refresh();
        return setError(t("payreqFix.err.decided"));
      }
      await refresh();
      toast(t("payreqFix.saved"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void save(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("payreqFix.editTitle")}</DialogTitle>
          <DialogDescription>
            {req?.org?.name ?? "—"} · {t("payreqFix.editHelp")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void save(e)} className="grid gap-4">
          <Field id="prf-utr" label="UTR">
            <Input
              id="prf-utr"
              inputMode="numeric"
              maxLength={14}
              value={utr}
              onChange={(e) => setUtr(e.target.value)}
              className="min-h-11 rounded-xl font-mono"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="prf-amount" label={t("payreqFix.amount")}>
              <Input
                id="prf-amount"
                type="number"
                inputMode="decimal"
                min={1}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="prf-days" label={t("payreqFix.days")}>
              <Input
                id="prf-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={1100}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t("payreqFix.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RemovePaymentRequestDialog({
  req,
  onClose,
}: {
  req: PayReqRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setError(null), [req]);

  const remove = async () => {
    if (!req) return;
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      // Never a verified one: that is income and goes through "Remove" on its entry.
      const { data, error: err } = await supabase
        .from("payment_requests")
        .delete()
        .eq("id", req.id)
        .neq("status", "verified")
        .select("id");
      setBusy(false);
      if (err) return setError(t("payreqFix.err.failed"));
      if (!data?.length) {
        void refresh();
        return setError(t("payreqFix.err.decided"));
      }
      await refresh();
      toast(t("payreqFix.removed"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void remove());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("payreqFix.removeTitle")}</DialogTitle>
          <DialogDescription>
            {req
              ? t("payreqFix.removeHelp", {
                  name: req.org?.name ?? "—",
                  amount: formatINR(Number(req.amount_paid)),
                  utr: req.utr,
                })
              : ""}
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            disabled={busy}
            onClick={onClose}
          >
            {t("payreqFix.cancel")}
          </Button>
          <Button
            variant="destructive"
            className="min-h-11 rounded-full"
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {t("payreqFix.remove")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
