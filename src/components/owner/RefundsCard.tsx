import { Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatDate } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { refundTotals, useRefunds } from "@/lib/refund-queries";
import { HelpTip } from "./HelpTip";

/** Analytics → Refunds: money given back and wrong payments removed in the chosen range. */
export function RefundsCard({
  branchId,
  windowFrom,
  from,
  to,
}: {
  branchId: string;
  windowFrom: string;
  from: string;
  to: string;
}) {
  const { t, i18n } = useTranslation();
  const q = useRefunds(branchId, windowFrom);
  const r = refundTotals(q.data?.rows ?? [], from, to);

  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4">
      <div className="text-muted-foreground flex items-center gap-2 text-xs font-semibold">
        <Undo2 className="size-4" strokeWidth={1.75} aria-hidden />
        {t("analytics.refunds.title")}
        <HelpTip text={t("help.items.refundsReport.text")} className="ml-auto" />
      </div>
      {q.isLoading ? (
        <p className="text-muted-foreground mt-3 text-sm">{t("fees.loading")}</p>
      ) : q.isError ? (
        <p className="text-destructive mt-3 text-sm">{t("analytics.loadError")}</p>
      ) : q.data && !q.data.ready ? (
        <p className="text-muted-foreground mt-3 text-sm">{t("analytics.refunds.notReady")}</p>
      ) : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <p className="text-destructive text-2xl font-bold">{formatINR(r.refunded)}</p>
              <p className="text-muted-foreground text-xs">
                {t("analytics.refunds.refunded", { count: r.refundCount })}
              </p>
            </div>
            <div>
              <p className="text-2xl font-bold">{formatINR(r.corrected)}</p>
              <p className="text-muted-foreground text-xs">
                {t("analytics.refunds.corrected", { count: r.correctionCount })}
              </p>
            </div>
          </div>
          <p className="text-muted-foreground mt-2 text-xs">{t("analytics.refunds.note")}</p>
          {r.rows.length === 0 ? (
            <p className="text-muted-foreground mt-3 text-sm">{t("analytics.refunds.empty")}</p>
          ) : (
            <ul className="divide-border mt-3 divide-y text-sm">
              {r.rows.slice(0, 10).map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{x.student?.name ?? "—"}</p>
                    <p className="text-muted-foreground text-xs">
                      {t(`analytics.refunds.kind.${x.kind}`)} ·{" "}
                      {formatDate(x.refunded_on, i18n.language)}
                      {x.invoice_no ? ` · ${x.invoice_no}` : ""}
                      {x.note ? ` · ${x.note}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold">−{formatINR(Number(x.amount))}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
