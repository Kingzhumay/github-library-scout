import { useEffect, useState } from "react";
import { Loader2, RotateCcw, XCircle } from "lucide-react";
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
import { isMissingFunction } from "@/lib/db-errors";
import { ENTRY_QUERY_KEYS } from "@/lib/income-queries";
import type { PayReqRow } from "@/lib/payreq-helpers";
import { getSupabase } from "@/lib/supabase";

/**
 * A verified UPI request whose income entry is gone (removed by the old remove path) or
 * can't be matched. Super Admin picks: put the income entry back, or mark the request
 * Rejected (no money came). Both run in ONE database step (lp_fix_verified_request).
 */
export function MissingEntryDialog({
  req,
  onClose,
}: {
  req: PayReqRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"create" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!req) return;
    setReason("");
    setError(null);
  }, [req]);

  const run = async (action: "create" | "reject") => {
    const supabase = getSupabase();
    if (!req || !supabase) return;
    setBusy(action);
    setError(null);
    const { error: rpcErr } = await supabase.rpc("lp_fix_verified_request", {
      p_req: req.id,
      p_action: action,
      p_reason: reason.trim() || null,
    });
    setBusy(null);
    if (rpcErr) {
      setError(
        isMissingFunction(rpcErr)
          ? t("entry.missing.needsMigration")
          : rpcErr.message?.includes("LP_HAS_ENTRY")
            ? t("entry.missing.hasEntry")
            : t("income.saveFailed"),
      );
      return;
    }
    await Promise.all(
      ENTRY_QUERY_KEYS.map((k) => queryClient.invalidateQueries({ queryKey: [...k] })),
    );
    toast.success(t(action === "create" ? "entry.missing.created" : "entry.missing.rejected"));
    onClose();
  };

  return (
    <Dialog open={!!req} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("entry.missing.title")}</DialogTitle>
          <DialogDescription>
            {t("entry.missing.help", {
              amount: req ? formatINR(Number(req.amount_paid)) : "",
              utr: req?.utr ?? "",
            })}
          </DialogDescription>
        </DialogHeader>
        <Field id="missing-reason" label={t("entry.reason")}>
          <Input
            id="missing-reason"
            maxLength={300}
            placeholder={t("entry.reasonPlaceholder")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="min-h-11 rounded-xl"
          />
        </Field>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-col">
          <Button
            type="button"
            className="min-h-11 rounded-full"
            disabled={!!busy}
            onClick={() => void run("create")}
          >
            {busy === "create" ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <RotateCcw strokeWidth={1.75} aria-hidden />
            )}
            {t("entry.missing.create")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="text-destructive min-h-11 rounded-full"
            disabled={!!busy}
            onClick={() => void run("reject")}
          >
            {busy === "reject" ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <XCircle strokeWidth={1.75} aria-hidden />
            )}
            {t("entry.missing.reject")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
