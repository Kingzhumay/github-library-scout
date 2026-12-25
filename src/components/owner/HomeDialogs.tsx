import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AdminQr } from "./AdminQr";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Copy, Lock, MessageCircle } from "lucide-react";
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
import { todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useTodayIST } from "@/lib/expiry-timer";
import { bookingErrorCode, toAmount, whatsappUrl, type PaymentMode } from "@/lib/booking-helpers";
import {
  ADMIN_UPI,
  EXPENSE_CATEGORIES,
  planWarning,
  type ExpenseCategory,
} from "@/lib/home-helpers";
import { useAdminContact } from "@/lib/home-queries";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { Field, ModeToggle, selectClass } from "./BookingDialogs";
import { dialogClass } from "./BranchSettingsDialog";

/** Super Admin UPI details with copy + WhatsApp. */
export function AdminPayDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const contact = useAdminContact();
  const copy = () => {
    void navigator.clipboard?.writeText(ADMIN_UPI.upi).then(
      () => toast.success(t("home.pay.copied")),
      () => {},
    );
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("home.pay.title")}</DialogTitle>
          <DialogDescription>{t("home.pay.help")}</DialogDescription>
        </DialogHeader>
        <AdminQr />
        <div className="bg-muted space-y-3 rounded-[20px] p-4">
          <div>
            <p className="text-muted-foreground text-xs">{t("home.pay.name")}</p>
            <p className="font-semibold">{ADMIN_UPI.name}</p>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-muted-foreground text-xs">{t("home.pay.upi")}</p>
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
        </div>
        <DialogFooter className="gap-2">
          <Button asChild variant="outline" className="min-h-11 rounded-full">
            <a
              href={`upi://pay?pa=${encodeURIComponent(ADMIN_UPI.upi)}&pn=${encodeURIComponent(ADMIN_UPI.name)}&cu=INR`}
            >
              {t("home.pay.openUpi")}
            </a>
          </Button>
          <Button asChild className="min-h-11 rounded-full">
            <a
              href={whatsappUrl(contact.data, t("home.pay.waText"))}
              target="_blank"
              rel="noreferrer"
            >
              <MessageCircle strokeWidth={1.75} aria-hidden />
              {t("home.pay.whatsapp")}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Amber (expiring) / red (expired) plan banner. Renders nothing when the plan is fine. */
export function PlanBanner({ only }: { only?: "soon" | "expired" } = {}) {
  const { t } = useTranslation();
  const { limits, limitsReady, isLoading, branch, isOwner, viewAs } = useBranch();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const today = useTodayIST();
  // Owners renew on the Subscription page (Step 13D-2c); staff / view mode see the UPI details.
  const renew = () =>
    isOwner && !viewAs ? void navigate({ to: "/app/subscription" }) : setOpen(true);
  if (isLoading || !limitsReady || !branch) return null;
  const state = planWarning(limits.plan_expiry, today);
  if (!state || (only && state !== only)) return null;
  return (
    <>
      <div
        role="alert"
        className={cn(
          "flex flex-col gap-3 rounded-[20px] p-4 sm:flex-row sm:items-center",
          state === "expired"
            ? "bg-destructive/10 text-destructive"
            : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
        )}
      >
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden />
          <p className="text-sm font-semibold">
            {state === "expired" ? t("home.plan.expired") : t("home.plan.soon")}
          </p>
        </div>
        <Button className="min-h-11 shrink-0 rounded-full" onClick={renew}>
          {state === "expired" ? t("home.plan.renew") : t("home.plan.pay")}
        </Button>
      </div>
      <AdminPayDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Shown on the Expenses screen when the plan has no expenses feature. */
export function UpgradeCard({ title, help }: { title?: string; help?: string } = {}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { isOwner, viewAs } = useBranch();
  const navigate = useNavigate();
  const upgrade = () =>
    isOwner && !viewAs ? void navigate({ to: "/app/subscription" }) : setOpen(true);
  return (
    <section className="bg-card shadow-soft rounded-[20px] px-6 py-10 text-center">
      <Lock className="text-primary mx-auto size-10" strokeWidth={1.75} aria-hidden />
      <h2 className="mt-3 text-lg font-bold">{title ?? t("expenses.upgradeTitle")}</h2>
      <p className="text-muted-foreground mt-2 text-sm">{help ?? t("expenses.upgradeHelp")}</p>
      <Button className="mt-5 min-h-11 rounded-full" onClick={upgrade}>
        {t("home.plan.pay")}
      </Button>
      <AdminPayDialog open={open} onOpenChange={setOpen} />
    </section>
  );
}

export function ExpenseDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { branch, limits } = useBranch();
  const [category, setCategory] = useState<ExpenseCategory | "">("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCategory("");
    setAmount("");
    setMode("cash");
    setDate(todayIST());
    setNote("");
    setError(null);
  }, [open]);

  if (!branch) return null;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!limits.writable) return setError(t("fees.err.LOCKED"));
    if (!category) return setError(t("expenses.invalid.category"));
    const value = toAmount(amount);
    if (value <= 0) return setError(t("expenses.invalid.amount"));
    if (!date) return setError(t("fees.invalid.dates"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.from("expenses").insert({
      branch_id: branch.id,
      category,
      amount: value,
      mode,
      spent_on: date,
      note: note.trim() || null,
    });
    setBusy(false);
    if (err) return setError(t(`fees.err.${bookingErrorCode(err)}`));
    toast.success(t("expenses.saved"));
    await qc.invalidateQueries({ queryKey: ["expenses", branch.id] });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("expenses.add")}</DialogTitle>
            <DialogDescription>{t("expenses.addHelp")}</DialogDescription>
          </DialogHeader>
          <Field id="exp-category" label={t("expenses.category")}>
            <select
              id="exp-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className={selectClass}
            >
              <option value="">{t("expenses.pickCategory")}</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`expenses.cat.${c}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="exp-amount" label={t("fees.amount")}>
            <Input
              id="exp-amount"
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
          <Field id="exp-date" label={t("expenses.date")}>
            <Input
              id="exp-date"
              type="date"
              value={date}
              max={todayIST()}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-11"
            />
          </Field>
          <Field id="exp-note" label={t("expenses.note")}>
            <Input
              id="exp-note"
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
              {busy ? t("fees.loading") : t("expenses.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
