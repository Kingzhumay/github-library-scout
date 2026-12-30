import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save } from "lucide-react";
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
import { formatDate } from "@/lib/admin-data";
import { toAmount } from "@/lib/booking-helpers";
import { PLAN_HISTORY_MODES, editEntryPreview, type PlanHistoryMode } from "@/lib/income-helpers";
import { ENTRY_QUERY_KEYS, type PlanHistoryRow } from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/db-errors";
import { showSaveError } from "@/lib/save-guard";

/**
 * Super admin → Income history / Payments → Edit. Fixes a wrong amount, mode,
 * days or start date in ONE database step (lp_edit_subscription_entry): the
 * library's expiry and later entries move with it, and income totals follow.
 */
export function EditSubscriptionDialog({
  row,
  onOpenChange,
}: {
  row: PlanHistoryRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<PlanHistoryMode>("upi");
  const [days, setDays] = useState("");
  const [start, setStart] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    setAmount(String(toAmount(row.amount)));
    setMode(row.mode);
    setDays(String(row.days));
    setStart(row.start_date);
    setNote(row.note ?? "");
    setError(null);
  }, [row]);

  const trial = row?.type === "free_trial";
  const preview = row ? editEntryPreview(row.end_date, start, Number(days)) : null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!row) return;
    if (!preview) return setError(t("income.errDays"));
    const n = trial || mode === "free" ? Number(amount || 0) : Number(amount);
    if (!trial && (!Number.isFinite(n) || n < 0 || (mode !== "free" && n <= 0)))
      return setError(t("income.errAmount"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("income.saveFailed"));
    setBusy(true);
    try {
      setError(null);
      const { data, error: rpcErr } = await supabase.rpc("lp_edit_subscription_entry", {
        p_id: row.id,
        p_amount: trial ? 0 : n,
        p_mode: trial ? "free" : mode,
        p_days: Number(days),
        p_start: start,
        p_note: note.trim() || null,
      });
      setBusy(false);
      if (rpcErr) {
        setError(isMissingFunction(rpcErr) ? t("entry.needsMigration") : t("income.saveFailed"));
        return;
      }
      await Promise.all(
        ENTRY_QUERY_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [...k] })),
      );
      toast.success(
        t("entry.edited", { date: formatDate((data as string | null) ?? null, i18n.language) }),
      );
      onOpenChange(false);
    } catch (err) {
      showSaveError(err, () => void save(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!row} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("entry.editTitle")}</DialogTitle>
          <DialogDescription>
            {row?.org?.name ?? "—"} · {t("entry.editHelp")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void save(e)} className="grid gap-4">
          {!trial && (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">{t("income.col.mode")}</p>
              <div className="flex gap-2" role="radiogroup" aria-label={t("income.col.mode")}>
                {PLAN_HISTORY_MODES.map((m) => (
                  <Button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    variant={mode === m ? "default" : "outline"}
                    className="min-h-11 flex-1 rounded-full"
                    onClick={() => {
                      setMode(m);
                      if (m === "free") setAmount("0");
                    }}
                  >
                    {t(`income.mode.${m}`)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field id="edit-amount" label={t("income.amount")}>
              <Input
                id="edit-amount"
                inputMode="decimal"
                type="number"
                min={0}
                step="0.01"
                disabled={trial || mode === "free"}
                value={trial ? "0" : amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="edit-days" label={t("income.days")}>
              <Input
                id="edit-days"
                inputMode="numeric"
                type="number"
                min={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          <Field id="edit-start" label={t("income.start")}>
            <Input
              id="edit-start"
              type="date"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </Field>
          <Field id="edit-note" label={t("income.note")}>
            <Input
              id="edit-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("income.notePlaceholder")}
              className="min-h-11 rounded-xl"
            />
          </Field>
          {preview && (
            <p className="bg-muted rounded-xl px-3 py-2 text-sm">
              {t("entry.newEnd", { date: formatDate(preview.end, i18n.language) })}
              {preview.shift !== 0 && (
                <>
                  {" "}
                  {t("entry.shift", {
                    count: Math.abs(preview.shift),
                    sign: preview.shift > 0 ? "+" : "−",
                  })}
                </>
              )}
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
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy ? (
                <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
              ) : (
                <Save strokeWidth={1.75} aria-hidden />
              )}
              {t("income.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
