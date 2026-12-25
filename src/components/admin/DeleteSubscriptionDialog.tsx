import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate } from "@/lib/admin-data";
import { formatINR, toAmount } from "@/lib/booking-helpers";
import { rollbackExpiry } from "@/lib/income-helpers";
import type { PlanHistoryRow } from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";

/** Super admin → Income → history row → Delete. A wrong entry is removed and income updates. */
export function DeleteSubscriptionDialog({
  row,
  onOpenChange,
}: {
  row: PlanHistoryRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [rollback, setRollback] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (row) {
      setRollback(true);
      setError(null);
    }
  }, [row]);

  const remove = async () => {
    if (!row) return;
    const supabase = getSupabase();
    if (!supabase) return setError(t("income.saveFailed"));
    setBusy(true);
    setError(null);
    try {
      const { error: delErr } = await supabase.from("plan_history").delete().eq("id", row.id);
      if (delErr) throw delErr;

      let newExpiry: string | null = null;
      if (rollback) {
        const [org, rest] = await Promise.all([
          supabase.from("organizations").select("plan_expiry").eq("id", row.org_id).maybeSingle(),
          supabase.from("plan_history").select("end_date").eq("org_id", row.org_id),
        ]);
        newExpiry = rollbackExpiry(
          (org.data?.plan_expiry as string | null) ?? null,
          row,
          (rest.data ?? []).map((r) => r.end_date as string),
        );
        if (newExpiry) {
          const { error: updErr } = await supabase
            .from("organizations")
            .update({ plan_expiry: newExpiry })
            .eq("id", row.org_id);
          if (updErr) throw updErr;
        }
      }

      const { data: me } = await supabase.auth.getUser();
      await supabase
        .from("audit_log")
        .insert({
          org_id: row.org_id,
          user_id: me.user?.id ?? null,
          action: "subscription_entry_deleted",
          entity: "plan_history",
          entity_id: row.id,
        })
        .then(
          () => {},
          () => {},
        );

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["income"] }),
        queryClient.invalidateQueries({ queryKey: ["libraries"] }),
      ]);
      toast.success(
        newExpiry
          ? t("income.del.doneExpiry", { date: formatDate(newExpiry, i18n.language) })
          : t("income.del.done"),
      );
      onOpenChange(false);
    } catch {
      setError(t("income.del.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!row} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("income.del.title")}</DialogTitle>
          <DialogDescription>{t("income.del.help")}</DialogDescription>
        </DialogHeader>
        {row && (
          <dl className="bg-muted grid grid-cols-2 gap-3 rounded-xl p-4 text-sm">
            <div className="col-span-2">
              <dt className="text-muted-foreground text-xs">{t("income.col.library")}</dt>
              <dd className="font-semibold">{row.org?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">{t("income.col.amount")}</dt>
              <dd className="font-semibold">{formatINR(toAmount(row.amount))}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">{t("income.col.type")}</dt>
              <dd>{t(`income.type.${row.type}`)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-muted-foreground text-xs">{t("income.col.validity")}</dt>
              <dd>
                {formatDate(row.start_date, i18n.language)} –{" "}
                {formatDate(row.end_date, i18n.language)}
              </dd>
            </div>
          </dl>
        )}
        <label className="flex items-start gap-3 text-sm">
          <Checkbox
            checked={rollback}
            onCheckedChange={(v) => setRollback(v === true)}
            className="mt-0.5"
          />
          {t("income.del.rollback")}
        </label>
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
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            className="min-h-11 rounded-full"
            onClick={() => void remove()}
          >
            {busy ? (
              <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
            ) : (
              <Trash2 strokeWidth={1.75} aria-hidden />
            )}
            {t("income.del.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
