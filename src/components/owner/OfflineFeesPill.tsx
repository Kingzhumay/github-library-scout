import { CloudOff, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { dropFee, flushOutbox, useOutbox } from "@/lib/offline-fees";
import { showSaveError } from "@/lib/save-guard";

/** 27 Dec: "2 fees saved offline" strip; tap to see them, retry, or remove a stuck one. */
export function OfflineFeesPill({ branchId }: { branchId: string | undefined }) {
  const { t, i18n } = useTranslation();
  const items = useOutbox(branchId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!items.length) return null;
  const failed = items.filter((i) => i.failed).length;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-11 w-full items-center gap-2 rounded-2xl bg-amber-500/15 px-4 py-2 text-left text-sm font-semibold text-amber-800 dark:text-amber-300"
      >
        <CloudOff className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">
          {failed
            ? t("sa27.offline.pillFailed", { count: failed })
            : t("sa27.offline.pill", { count: items.length })}
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.offline.title")}</DialogTitle>
            <DialogDescription>{t("sa27.offline.help")}</DialogDescription>
          </DialogHeader>
          <ul className="divide-border divide-y">
            {items.map((i) => (
              <li key={i.row.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {i.student} · {formatINR(i.row.amount)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {formatDate(i.row.paid_on, i18n.language)} · {i.row.mode.toUpperCase()}
                  </p>
                  {i.failed && (
                    <p className="text-destructive text-xs">{t("sa27.offline.rowFailed")}</p>
                  )}
                </div>
                {i.failed && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive size-11 rounded-full"
                    aria-label={t("sa27.offline.remove")}
                    onClick={() => dropFee(i.row.id)}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <Button
            className="min-h-11 rounded-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await flushOutbox();
              } catch (err) {
                showSaveError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} aria-hidden />
            {t("sa27.offline.retry")}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
