import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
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
import { Field, selectClass } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import {
  DURATION_PRESETS,
  PLAN_HISTORY_MODES,
  PLAN_HISTORY_TYPES,
  backfillStart,
  subscriptionEnd,
  subscriptionStart,
  type PlanHistoryMode,
  type PlanHistoryType,
} from "@/lib/income-helpers";
import { useSubscriptionOptions } from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/db-errors";

export function RecordSubscriptionDialog({
  open,
  onOpenChange,
  backfillOrgId = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Record money for this library's plan that is already running (no extension). */
  backfillOrgId?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const options = useSubscriptionOptions(open);
  const orgs = options.data?.orgs ?? [];
  const plans = options.data?.plans ?? [];

  const [orgId, setOrgId] = useState("");
  const [planId, setPlanId] = useState("");
  const [type, setType] = useState<PlanHistoryType>("paid");
  const [mode, setMode] = useState<PlanHistoryMode>("upi");
  const [amount, setAmount] = useState("");
  const [days, setDays] = useState("30");
  const [start, setStart] = useState(todayIST());
  const [end, setEnd] = useState(subscriptionEnd(todayIST(), 30));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setOrgId("");
    setPlanId("");
    setType("paid");
    setMode("upi");
    setAmount("");
    setDays("30");
    setStart(todayIST());
    setEnd(subscriptionEnd(todayIST(), 30));
    setNote("");
    setError(null);
  }, [open]);

  const backfill = !!backfillOrgId;
  const [prefilled, setPrefilled] = useState(false);
  useEffect(() => {
    if (!open) return setPrefilled(false);
    if (!backfillOrgId || prefilled || options.isLoading) return;
    const orgs = options.data?.orgs ?? [];
    const plans = options.data?.plans ?? [];
    const o = orgs.find((x) => x.id === backfillOrgId);
    if (!o?.plan_expiry) return;
    setPrefilled(true);
    setOrgId(o.id);
    if (o.plan_id) setPlanId(o.plan_id);
    const p = plans.find((x) => x.id === o.plan_id);
    setAmount(p ? String(p.price) : "");
    setDays("30");
    setStart(backfillStart(o.plan_expiry, 30));
    setEnd(o.plan_expiry);
  }, [open, backfillOrgId, prefilled, options.isLoading, options.data]);

  const org = orgs.find((o) => o.id === orgId);

  const pickOrg = (id: string) => {
    setOrgId(id);
    const o = orgs.find((x) => x.id === id);
    if (!o) return;
    if (o.plan_id) setPlanId(o.plan_id);
    const s = subscriptionStart(o.plan_expiry);
    setStart(s);
    setEnd(subscriptionEnd(s, Number(days) || 30));
    const p = plans.find((x) => x.id === o.plan_id);
    if (p && mode !== "free" && !amount) setAmount(String(p.price));
  };
  const pickPlan = (id: string) => {
    setPlanId(id);
    const p = plans.find((x) => x.id === id);
    if (p && mode !== "free") setAmount(String(p.price));
  };
  const pickDays = (v: string) => {
    setDays(v);
    const n = Number(v);
    // Backfill keeps the plan's end date and moves the start back instead.
    if (n > 0 && backfill && end) setStart(backfillStart(end, n));
    else if (n > 0 && start) setEnd(subscriptionEnd(start, n));
  };
  const pickStart = (v: string) => {
    setStart(v);
    const n = Number(days);
    if (v && n > 0) setEnd(subscriptionEnd(v, n));
  };
  const pickMode = (m: PlanHistoryMode) => {
    setMode(m);
    if (m === "free") setAmount("0");
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const n = Math.round(Number(days));
    const amt = mode === "free" ? 0 : Number(amount);
    if (!orgId) return setError(t("income.errOrg"));
    if (!planId) return setError(t("income.errPlan"));
    if (!(n > 0)) return setError(t("income.errDays"));
    if (!start || !end || end < start) return setError(t("income.errDates"));
    if (!Number.isFinite(amt) || amt < 0 || (mode !== "free" && amt <= 0))
      return setError(t("income.errAmount"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("income.saveFailed"));
    setBusy(true);
    setError(null);
    try {
      // One transaction on the server: Income row + new expiry together, or nothing.
      const rpc = await supabase.rpc("lp_record_subscription", {
        p_org: orgId,
        p_plan: planId,
        p_type: type,
        p_mode: mode,
        p_amount: amt,
        p_days: n,
        p_start: start,
        p_end: end,
        p_note: note.trim() || null,
        p_backfill: backfill,
      });
      let newExpiry: string;
      if (!rpc.error) {
        newExpiry = String(rpc.data);
      } else if (isMissingFunction(rpc.error)) {
        // 27 Dec migration not run yet: two saves, and undo the first if the second fails.
        const { data: ins, error: insErr } = await supabase
          .from("plan_history")
          .insert({
            org_id: orgId,
            type,
            mode,
            amount: amt,
            days: n,
            start_date: start,
            end_date: end,
            note: note.trim() || null,
            // Backfill: count the money in the month the plan started, not today.
            ...(backfill && start < todayIST() ? { created_at: `${start}T06:30:00Z` } : {}),
          })
          .select("id")
          .single();
        if (insErr) throw insErr;
        // Backfill never shortens a running plan.
        newExpiry = backfill && org?.plan_expiry && org.plan_expiry > end ? org.plan_expiry : end;
        const { error: updErr } = await supabase
          .from("organizations")
          .update({ plan_expiry: newExpiry, plan_id: planId })
          .eq("id", orgId);
        if (updErr) {
          await supabase
            .from("plan_history")
            .delete()
            .eq("id", (ins as { id: string }).id);
          throw updErr;
        }
      } else {
        throw rpc.error;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["income"] }),
        queryClient.invalidateQueries({ queryKey: ["libraries"] }),
      ]);
      toast.success(
        t("income.saved", { name: org?.name ?? "", date: formatDate(newExpiry, i18n.language) }),
      );
      onOpenChange(false);
    } catch {
      setError(t("income.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>
            {backfill ? t("aIncome.recordPayment") : t("income.recordTitle")}
          </DialogTitle>
          <DialogDescription>
            {backfill
              ? t("aIncome.backfillHelp", { name: org?.name ?? "" })
              : org
                ? t("libraries.currentExpiry", {
                    name: org.name,
                    date: formatDate(org.plan_expiry, i18n.language),
                  })
                : t("income.recordHelp")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <Field id="sub-org" label={t("income.library")}>
            <select
              id="sub-org"
              className={selectClass}
              value={orgId}
              disabled={backfill}
              onChange={(e) => pickOrg(e.target.value)}
            >
              <option value="">
                {options.isLoading ? t("auth.loading") : t("income.pickLibrary")}
              </option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {o.owner_name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-plan" label={t("libraries.plan")}>
              <select
                id="sub-plan"
                className={selectClass}
                value={planId}
                onChange={(e) => pickPlan(e.target.value)}
              >
                <option value="">{t("income.pickPlan")}</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · ₹{p.price}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="sub-type" label={t("income.planType")}>
              <select
                id="sub-type"
                className={selectClass}
                value={type}
                onChange={(e) => setType(e.target.value as PlanHistoryType)}
              >
                {PLAN_HISTORY_TYPES.map((x) => (
                  <option key={x} value={x}>
                    {t(`income.type.${x}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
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
                  onClick={() => pickMode(m)}
                >
                  {t(`income.mode.${m}`)}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-amount" label={t("income.amount")}>
              <Input
                id="sub-amount"
                inputMode="decimal"
                type="number"
                min={0}
                step="0.01"
                disabled={mode === "free"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="sub-days" label={t("income.days")}>
              <Input
                id="sub-days"
                inputMode="numeric"
                type="number"
                min={1}
                value={days}
                onChange={(e) => pickDays(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            {DURATION_PRESETS.map((d) => (
              <Button
                key={d}
                type="button"
                variant={Number(days) === d ? "default" : "outline"}
                className="min-h-11 rounded-full"
                onClick={() => pickDays(String(d))}
              >
                {t("income.daysCount", { count: d })}
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="sub-start" label={t("income.start")}>
              <Input
                id="sub-start"
                type="date"
                value={start}
                onChange={(e) => pickStart(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <Field id="sub-end" label={t("income.end")}>
              <Input
                id="sub-end"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
          </div>
          <Field id="sub-note" label={t("income.note")}>
            <Input
              id="sub-note"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("income.notePlaceholder")}
              className="min-h-11 rounded-xl"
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
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("income.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
