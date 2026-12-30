import { withFreshLoads } from "@/lib/version-cache";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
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
import { formatDate } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { formatINR, toAmount, type PaymentMode } from "@/lib/booking-helpers";
import { fixPayment, type RefundKind } from "@/lib/credit-actions";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { dialogClass } from "./BranchSettingsDialog";
import { showSaveError } from "@/lib/save-guard";

export type FixPaymentTarget = {
  id: string;
  student_id: string;
  booking_id: string | null;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
  invoice_no: string | null;
  name: string;
};

function Choice({
  checked,
  onSelect,
  title,
  help,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  help: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        "rounded-xl border p-3 text-left text-sm",
        checked ? "border-primary bg-primary/10" : "border-border",
      )}
    >
      <span className="block font-semibold">{title}</span>
      <span className="text-muted-foreground block text-xs">{help}</span>
    </button>
  );
}

/**
 * Owner: fix one payment.
 * - Refund → money given back (full or part). Collected goes down, Refunds goes up.
 * - Remove → payment was saved by mistake. It disappears from Collected and Analytics.
 */
export function PaymentFixDialog({
  target,
  onClose,
}: {
  target: FixPaymentTarget | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { branch, limits } = useBranch();
  const qc = useQueryClient();
  const [kind, setKind] = useState<RefundKind>("refund");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = Number(target?.amount ?? 0);

  useEffect(() => {
    if (!target) return;
    setKind("refund");
    setAmount(String(Number(target.amount)));
    setMode(target.mode);
    setNote("");
    setError(null);
  }, [target]);

  const onConfirm = async () => {
    if (!target || !branch) return;
    if (!limits.writable) return setError(t("fees.err.LOCKED"));
    const value = kind === "correction" ? full : toAmount(amount);
    if (!(value > 0) || value > full)
      return setError(t("fees.fix.invalid", { max: formatINR(full) }));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      try {
        const res = await fixPayment(
          supabase,
          { ...target, branch_id: branch.id },
          { kind, amount: value, mode, note },
        );
        toast.success(
          t(kind === "refund" ? "fees.fix.refunded" : "fees.fix.removed", {
            amount: formatINR(res.amount),
          }),
        );
        if (!res.logged) toast.message(t("fees.fix.notLogged"));
        await Promise.all(
          ["payments", "dues", "analytics", "home", "refunds"].map((k) =>
            // Step 6.7: analytics is a daily report; a correction builds it again.
            k === "analytics"
              ? withFreshLoads(() => qc.invalidateQueries({ queryKey: [k] }))
              : qc.invalidateQueries({ queryKey: [k] }),
          ),
        );
        onClose();
      } catch {
        setError(t("fees.err.FAILED"));
      }
      setBusy(false);
    } catch (err) {
      showSaveError(err, () => void onConfirm());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <div className="space-y-4">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("fees.fix.title")}</DialogTitle>
            <DialogDescription>
              {target
                ? t("fees.fix.line", {
                    name: target.name,
                    amount: formatINR(full),
                    invoice: target.invoice_no ?? "—",
                    date: formatDate(target.paid_on, i18n.language),
                  })
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2" role="radiogroup" aria-label={t("fees.fix.title")}>
            <Choice
              checked={kind === "refund"}
              onSelect={() => setKind("refund")}
              title={t("fees.fix.refund")}
              help={t("fees.fix.refundHelp")}
            />
            <Choice
              checked={kind === "correction"}
              onSelect={() => setKind("correction")}
              title={t("fees.fix.remove")}
              help={t("fees.fix.removeHelp")}
            />
          </div>
          {kind === "refund" && (
            <div className="grid gap-3">
              <label className="grid gap-1.5 text-sm font-medium" htmlFor="fx-amount">
                {t("fees.fix.amount")}
                <Input
                  id="fx-amount"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={full}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="min-h-11"
                />
              </label>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t("fees.mode")}>
                {(["cash", "upi"] as const).map((m) => (
                  <Button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    variant={mode === m ? "default" : "outline"}
                    className="min-h-11 rounded-full"
                    onClick={() => setMode(m)}
                  >
                    {t(`fees.${m}`)}
                  </Button>
                ))}
              </div>
              <label className="grid gap-1.5 text-sm font-medium" htmlFor="fx-note">
                {t("fees.reason")}
                <Input
                  id="fx-note"
                  value={note}
                  maxLength={120}
                  onChange={(e) => setNote(e.target.value)}
                  className="min-h-11"
                />
              </label>
            </div>
          )}
          {kind === "correction" && (
            <p className="bg-destructive/10 rounded-xl px-4 py-3 text-sm font-semibold">
              {t("fees.fix.removeWarn", { amount: formatINR(full) })}
            </p>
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
              variant="destructive"
              className="min-h-11 rounded-full"
              disabled={busy || !target}
              onClick={onConfirm}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t(kind === "refund" ? "fees.fix.confirmRefund" : "fees.fix.confirmRemove")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
