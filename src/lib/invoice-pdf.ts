import type { PaymentMode } from "@/lib/booking-helpers";

export type InvoiceData = {
  invoiceNo: string | null;
  library: string;
  branch: string;
  branchAddress?: string | null | undefined;
  studentName: string;
  studentPhone?: string | null | undefined;
  amount: number;
  mode: PaymentMode;
  paidOn: string; // YYYY-MM-DD
  periodFrom?: string | null | undefined;
  periodTo?: string | null | undefined;
  /** Optional booking details printed on the receipt. */
  seat?: string | null | undefined;
  shift?: string | null | undefined;
  plan?: string | null | undefined;
  lockerFee?: number | null | undefined;
  discount?: number | null | undefined;
  totalFee?: number | null | undefined;
  balanceDue?: number | null | undefined;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-25" → "25 Dec 2026" (no time zone shifts: the date is already IST). */
export function invoiceDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** PDF fonts have no ₹ glyph, so amounts use "Rs." with Indian digit grouping. */
export function invoiceAmount(n: number): string {
  const v = Math.round(Number(n) * 100) / 100;
  const [whole, frac] = v.toFixed(2).split(".");
  const last3 = whole!.slice(-3);
  const rest = whole!.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `Rs. ${rest ? `${rest},${last3}` : last3}${frac === "00" ? "" : `.${frac}`}`;
}

export function invoiceFileName(d: Pick<InvoiceData, "invoiceNo" | "paidOn">): string {
  const id = (d.invoiceNo ?? `receipt-${d.paidOn}`).replace(/[^A-Za-z0-9_-]+/g, "-");
  return `Invoice-${id}.pdf`;
}

/** Builds an A5 invoice PDF in the browser. Loaded on demand so it never runs on the server. */
export async function buildInvoicePdf(d: InvoiceData): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a5" });
  const W = doc.internal.pageSize.getWidth();
  const M = 12;

  // Header band
  doc.setFillColor(234, 88, 12);
  doc.rect(0, 0, W, 30, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(doc.splitTextToSize(d.library || d.branch, W - 2 * M - 30)[0] ?? "", M, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(d.branch, M, 19);
  if (d.branchAddress)
    doc.text(doc.splitTextToSize(d.branchAddress, W - 2 * M - 30)[0] ?? "", M, 24);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("FEE RECEIPT", W - M, 13, { align: "right" });

  // Invoice meta
  doc.setTextColor(30, 30, 30);
  let y = 42;
  const row = (label: string, value: string) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(110, 110, 110);
    doc.text(label, M, y);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(30, 30, 30);
    const lines = doc.splitTextToSize(value, W - 2 * M - 40);
    doc.text(lines, W - M, y, { align: "right" });
    y += 7 * Math.max(1, lines.length);
  };
  row("Invoice no.", d.invoiceNo ?? "—");
  row("Payment date", invoiceDate(d.paidOn));
  doc.setDrawColor(225, 225, 225);
  doc.line(M, y - 3, W - M, y - 3);
  y += 4;
  row("Student", d.studentName || "—");
  if (d.studentPhone) row("Mobile", d.studentPhone);
  if (d.periodFrom && d.periodTo)
    row("Fee for", `${invoiceDate(d.periodFrom)} to ${invoiceDate(d.periodTo)}`);
  if (d.plan) row("Plan", d.plan);
  if (d.seat) row("Seat", d.seat);
  if (d.shift) row("Shift", d.shift);
  if (d.lockerFee && d.lockerFee > 0) row("Locker", invoiceAmount(d.lockerFee));
  if (d.discount && d.discount > 0) row("Discount", `- ${invoiceAmount(d.discount)}`);
  if (d.totalFee != null && d.totalFee > 0) row("Total fee", invoiceAmount(d.totalFee));
  row("Paid by", d.mode === "upi" ? "UPI" : "Cash");

  // Amount box
  y += 4;
  doc.setFillColor(248, 245, 242);
  doc.roundedRect(M, y, W - 2 * M, 22, 3, 3, "F");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(110, 110, 110);
  doc.text("Amount received", M + 5, y + 9);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(30, 30, 30);
  doc.text(invoiceAmount(d.amount), W - M - 5, y + 14, { align: "right" });
  y += 34;

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(60, 140, 60);
  doc.text("PAID — Thank you!", M, y);
  if (d.balanceDue != null && d.balanceDue > 0) {
    doc.setTextColor(200, 90, 20);
    doc.text(`Balance due: ${invoiceAmount(d.balanceDue)}`, W - M, y, { align: "right" });
  }

  // Footer
  const H = doc.internal.pageSize.getHeight();
  doc.setTextColor(150, 150, 150);
  doc.setFontSize(7.5);
  doc.text("This is a computer-generated receipt and does not need a signature.", W / 2, H - 12, {
    align: "center",
  });
  doc.text("Made with LibraryPro", W / 2, H - 8, { align: "center" });

  return doc.output("blob");
}

/**
 * Makes the invoice PDF and hands it to the phone's share sheet (WhatsApp etc.) when the
 * browser supports sharing files; otherwise downloads it.
 */
export async function downloadInvoicePdf(d: InvoiceData, opts: { share?: boolean } = {}) {
  const blob = await buildInvoicePdf(d);
  const name = invoiceFileName(d);
  const file = new File([blob], name, { type: "application/pdf" });
  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  if (opts.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: name });
      return "shared" as const;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return "cancelled" as const;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded" as const;
}
