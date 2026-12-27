import { Download } from "lucide-react";
import { useState } from "react";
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
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { todayIST } from "@/lib/admin-data";
import { downloadText, monthRange } from "@/lib/library-insights";
import { getSupabase } from "@/lib/supabase";
import {
  exportFileName,
  expensesCsv,
  fetchAllPages,
  paymentsCsv,
  studentsCsv,
  validRange,
  type ExportExpense,
  type ExportKind,
  type ExportPayment,
  type ExportStudent,
} from "@/lib/owner-export";

type Props = {
  kind: ExportKind;
  branchId: string;
  /** Students only: which tab to export. */
  studentStatus?: "active" | "left";
};

/** "Export" button + small dialog. Data is read only when Download is tapped. */
export function ExportCsvButton({ kind, branchId, studentStatus = "active" }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const month = monthRange();
  const [from, setFrom] = useState(month.start);
  const [to, setTo] = useState(todayIST());
  const dated = kind !== "students";

  const run = async () => {
    const supabase = getSupabase();
    if (!supabase) {
      toast.error(t("auth.notConfigured"));
      return;
    }
    if (dated && !validRange(from, to)) {
      toast.error(t("exportCsv.badRange"));
      return;
    }
    const tr = (k: string) => t(k);
    setBusy(true);
    try {
      let csv = "";
      let count = 0;
      if (kind === "students") {
        const rows = await fetchAllPages<ExportStudent>((a, b) =>
          supabase
            .from("students")
            .select("name, phone, address, target_exam, joined_on, status")
            .eq("branch_id", branchId)
            .eq("status", studentStatus)
            .is("deleted_at", null)
            .order("name")
            .order("id")
            .range(a, b),
        );
        count = rows.length;
        csv = studentsCsv(rows, tr);
      } else if (kind === "payments") {
        const rows = await fetchAllPages<ExportPayment>(
          (a, b) =>
            supabase
              .from("payments")
              .select(
                "paid_on, invoice_no, amount, mode, period_from, period_to, student:students(name, phone)",
              )
              .eq("branch_id", branchId)
              .gte("paid_on", from)
              .lte("paid_on", to)
              .order("paid_on")
              .order("id")
              .range(a, b) as unknown as PromiseLike<{
              data: ExportPayment[] | null;
              error: unknown;
            }>,
        );
        count = rows.length;
        csv = paymentsCsv(rows, tr);
      } else {
        const rows = await fetchAllPages<ExportExpense>((a, b) =>
          supabase
            .from("expenses")
            .select("spent_on, category, amount, mode, note")
            .eq("branch_id", branchId)
            .gte("spent_on", from)
            .lte("spent_on", to)
            .order("spent_on")
            .order("id")
            .range(a, b),
        );
        count = rows.length;
        csv = expensesCsv(rows, tr);
      }
      if (count === 0) {
        toast(t("exportCsv.empty"));
        return;
      }
      downloadText(exportFileName(kind, dated ? from : undefined, dated ? to : undefined), csv);
      toast.success(t("exportCsv.done", { count }));
      setOpen(false);
    } catch {
      toast.error(t("exportCsv.error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        className="min-h-11 rounded-full"
        onClick={() => setOpen(true)}
        aria-label={t("exportCsv.button")}
      >
        <Download strokeWidth={1.75} aria-hidden />
        <span className="hidden sm:inline">{t("exportCsv.button")}</span>
      </Button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle>{t(`exportCsv.title.${kind}`)}</DialogTitle>
            <DialogDescription>{t("exportCsv.help")}</DialogDescription>
          </DialogHeader>
          {dated ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor={`exp-from-${kind}`} className="text-sm font-medium">
                  {t("exportCsv.from")}
                </label>
                <Input
                  id={`exp-from-${kind}`}
                  type="date"
                  value={from}
                  max={to}
                  onChange={(e) => setFrom(e.target.value)}
                  className="min-h-11"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`exp-to-${kind}`} className="text-sm font-medium">
                  {t("exportCsv.to")}
                </label>
                <Input
                  id={`exp-to-${kind}`}
                  type="date"
                  value={to}
                  min={from}
                  onChange={(e) => setTo(e.target.value)}
                  className="min-h-11"
                />
              </div>
            </div>
          ) : (
            <p className="bg-muted rounded-xl px-4 py-3 text-sm">
              {t("exportCsv.studentsScope", { tab: t(`students.tab.${studentStatus}`) })}
            </p>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              {t("exportCsv.cancel")}
            </Button>
            <Button className="min-h-11 rounded-full" disabled={busy} onClick={run}>
              <Download strokeWidth={1.75} aria-hidden />
              {busy ? t("exportCsv.working") : t("exportCsv.download")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
