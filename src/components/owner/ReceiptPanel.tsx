import { useState } from "react";
import { CheckCircle2, Copy, FileDown, Loader2, MessageCircle, Send } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDate } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import {
  buildInvoicePdf,
  downloadInvoicePdf,
  invoiceFileName,
  type InvoiceData,
} from "@/lib/invoice-pdf";
import { receiptMessage, type ReceiptInfo } from "@/lib/receipt-message";

/**
 * Shown right after money is saved. The PDF is made on this phone (no server, no
 * upload, no link to host), then shared with the message, downloaded, or both.
 */
export function ReceiptPanel({
  receipt,
  library,
  branch,
  onDone,
  title,
}: {
  receipt: ReceiptInfo;
  library: string;
  branch: { name: string; address: string | null };
  onDone: () => void;
  title?: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<"send" | "pdf" | null>(null);
  const message = receiptMessage(t, receipt, {
    library,
    formatDate: (d) => formatDate(d, i18n.language),
  });
  const pdfData: InvoiceData = {
    discount: receipt.discount ?? null,
    invoiceNo: receipt.invoice,
    library,
    branch: branch.name,
    branchAddress: branch.address,
    studentName: receipt.student.name,
    studentPhone: receipt.student.phone,
    amount: receipt.amount,
    mode: receipt.mode,
    paidOn: receipt.paid_on,
    periodFrom: receipt.period_from,
    periodTo: receipt.period_to,
    seat: receipt.seat,
    shift: receipt.shift,
    plan: receipt.plan,
    lockerFee: receipt.lockerFee,
    totalFee: receipt.totalFee,
    balanceDue: receipt.balanceDue,
  };
  const wa = whatsappUrl(receipt.student.phone, message);
  const [msgSent, setMsgSent] = useState(false);

  // WhatsApp drops the text when a file is shared with it, so sending is two taps:
  // 1) the message opens straight in the student's chat, 2) the PDF goes through
  // the share sheet. The message is also copied, to paste as a PDF caption.
  const sendPdf = async () => {
    setBusy("send");
    try {
      try {
        await navigator.clipboard.writeText(message);
      } catch {
        // copying is only a bonus
      }
      const blob = await buildInvoicePdf(pdfData);
      const file = new File([blob], invoiceFileName(pdfData), { type: "application/pdf" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        try {
          await nav.share({ files: [file], title: file.name });
          return;
        } catch (err) {
          if ((err as Error)?.name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast(t("receipt.attachHint"));
    } catch {
      toast.error(t("fees.pdfFailed"));
    } finally {
      setBusy(null);
    }
  };

  const pdfOnly = async () => {
    setBusy("pdf");
    try {
      await downloadInvoicePdf(pdfData);
    } catch {
      toast.error(t("fees.pdfFailed"));
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast.success(t("receipt.copied"));
    } catch {
      toast.error(t("receipt.copyFailed"));
    }
  };

  return (
    <div className="space-y-4">
      <div className="text-center">
        <CheckCircle2 className="text-primary mx-auto size-12" strokeWidth={1.75} aria-hidden />
        <DialogHeader className="mt-2 text-center">
          <DialogTitle className="text-center">{title ?? t("fees.paidTitle")}</DialogTitle>
          <DialogDescription className="text-center">
            {t("fees.paidHelp", { amount: formatINR(receipt.amount), name: receipt.student.name })}
          </DialogDescription>
        </DialogHeader>
      </div>
      <p className="bg-muted rounded-xl px-4 py-3 text-center text-lg font-bold tracking-wide">
        {t("fees.invoice")}: {receipt.invoice ?? "—"}
      </p>
      <pre className="bg-muted/60 max-h-48 overflow-y-auto rounded-xl px-4 py-3 text-left font-sans text-xs leading-relaxed whitespace-pre-wrap">
        {message}
      </pre>
      <div className="grid gap-2">
        <Button asChild className="min-h-12 w-full rounded-full text-base">
          <a href={wa} target="_blank" rel="noreferrer" onClick={() => setMsgSent(true)}>
            <MessageCircle strokeWidth={1.75} aria-hidden />
            {t("receipt.step1")}
            {msgSent && <CheckCircle2 className="size-4" aria-hidden />}
          </a>
        </Button>
        <Button
          type="button"
          variant={msgSent ? "default" : "outline"}
          className="min-h-12 w-full rounded-full text-base"
          disabled={!!busy}
          onClick={sendPdf}
        >
          {busy === "send" ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <Send strokeWidth={1.75} aria-hidden />
          )}
          {t("receipt.step2")}
        </Button>
        <p className="text-muted-foreground text-center text-xs">{t("receipt.twoStepHelp")}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-full px-2 text-xs"
          disabled={!!busy}
          onClick={pdfOnly}
        >
          {busy === "pdf" ? (
            <Loader2 className="animate-spin" aria-hidden />
          ) : (
            <FileDown strokeWidth={1.75} aria-hidden />
          )}
          {t("receipt.download")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-full px-2 text-xs"
          onClick={copy}
        >
          <Copy strokeWidth={1.75} aria-hidden />
          {t("receipt.copy")}
        </Button>
      </div>
      <p className="text-muted-foreground text-center text-xs">{t("receipt.noServer")}</p>
      <Button
        type="button"
        variant="ghost"
        className="min-h-11 w-full rounded-full"
        onClick={onDone}
      >
        {t("fees.done")}
      </Button>
    </div>
  );
}
