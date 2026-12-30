import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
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
import { Field, ModeToggle, selectClass } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { todayIST } from "@/lib/admin-data";
import { toAmount } from "@/lib/booking-helpers";
import { showSaveError } from "@/lib/save-guard";

export type ExpenseValues = {
  category: string;
  amount: number;
  mode: "cash" | "upi";
  spent_on: string;
  note: string | null;
};

/** Add or edit one expense. `onSave` returns an error message, or null when saved. */
export function ExpenseFormDialog({
  open,
  onOpenChange,
  title,
  categories,
  labelFor,
  initial,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  categories: readonly string[];
  labelFor: (c: string) => string;
  initial?: Partial<ExpenseValues> | null;
  onSave: (v: ExpenseValues) => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"cash" | "upi">("cash");
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCategory(initial?.category ?? "");
    setAmount(initial?.amount != null ? String(initial.amount) : "");
    setMode(initial?.mode ?? "cash");
    setDate(initial?.spent_on ?? todayIST());
    setNote(initial?.note ?? "");
    setError(null);
  }, [open, initial]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!category) return setError(t("expenses.invalid.category"));
    const value = toAmount(amount);
    if (value <= 0) return setError(t("expenses.invalid.amount"));
    if (!date) return setError(t("fees.invalid.dates"));
    setBusy(true);
    try {
      setError(null);
      const err = await onSave({
        category,
        amount: value,
        mode,
        spent_on: date,
        note: note.trim() || null,
      });
      setBusy(false);
      if (err) return setError(err);
      onOpenChange(false);
    } catch (err) {
      showSaveError(err, () => void submit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t("expenses.addHelp")}</DialogDescription>
          </DialogHeader>
          <Field id="xf-category" label={t("expenses.category")}>
            <select
              id="xf-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={selectClass}
            >
              <option value="">{t("expenses.pickCategory")}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {labelFor(c)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="xf-amount" label={t("fees.amount")}>
            <Input
              id="xf-amount"
              type="number"
              inputMode="decimal"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="min-h-11"
            />
          </Field>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">{t("fees.mode")}</span>
            <ModeToggle value={mode} onChange={setMode} />
          </div>
          <Field id="xf-date" label={t("expenses.date")}>
            <Input
              id="xf-date"
              type="date"
              value={date}
              max={todayIST()}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-11"
            />
          </Field>
          <Field id="xf-note" label={t("expenses.note")}>
            <Input
              id="xf-note"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-11"
            />
          </Field>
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
              onClick={() => onOpenChange(false)}
            >
              {t("students.cancel")}
            </Button>
            <Button type="submit" className="min-h-11 rounded-full" disabled={busy}>
              {t("expenses.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
