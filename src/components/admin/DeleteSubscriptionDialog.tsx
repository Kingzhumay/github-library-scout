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
import { rollbackExpiry, utrFromNote } from "@/lib/income-helpers";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/owner/BookingDialogs";
import { isMissingFunction } from "@/lib/db-errors";
import { ENTRY_QUERY_KEYS, type PlanHistoryRow } from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";

/** Super admin → Income history / Payments → Remove. A wrong entry is removed and income updates. */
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
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (row) {
      setRollback(true);
      setReason("");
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
      // One database step (lp_delete_subscription_entry): delete + expiry rollback +
      // undo of the UPI request it came from + audit. Falls back to the old steps
      // until migration 20261227200000 is run.
      let newExpiry: string | null = null;
      const rpc = await supabase.rpc("lp_delete_subscription_entry", {
        p_id: row.id,
        p_rollback: rollback,
        p_reason: reason.trim() || null,
      });
      if (!rpc.error) {
        const after = (rpc.data as string | null) ?? null;
        newExpiry = rollback && after && after !== row.end_date ? after : null;
      } else if (isMissingFunction(rpc.error)) {
        newExpiry = await legacyRemove(supabase, row, rollback);
      } else {
        throw rpc.error;
      }

      await Promise.all(
        ENTRY_QUERY_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [...k] })),
      );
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
        <Field id="del-reason" label={t("entry.reason")}>
          <Input
            id="del-reason"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("entry.reasonPlaceholder")}
            className="min-h-11 rounded-xl"
          />
        </Field>
        {utrFromNote(row?.note) && (
          <p className="bg-muted rounded-xl px-3 py-2 text-sm">{t("entry.fromUpi")}</p>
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

type Db = NonNullable<ReturnType<typeof getSupabase>>;

/** Pre-migration path: separate delete, expiry rollback and audit calls. */
async function legacyRemove(
  supabase: Db,
  row: PlanHistoryRow,
  rollback: boolean,
): Promise<string | null> {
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
  return newExpiry;
}
