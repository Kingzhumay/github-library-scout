import type { TFunction } from "i18next";
import { formatINR, type PaymentMode } from "@/lib/booking-helpers";

export type ReceiptInfo = {
  invoice: string | null;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
  period_from: string | null;
  period_to: string | null;
  student: { name: string; phone: string | null };
  seat?: string | null | undefined;
  shift?: string | null | undefined;
  plan?: string | null | undefined;
  lockerFee?: number | null | undefined;
  discount?: number | null | undefined;
  totalFee?: number | null | undefined;
  balanceDue?: number | null | undefined;
};

/**
 * WhatsApp-ready receipt text, one fact per line. *bold* works in WhatsApp.
 * Lines without data are left out.
 */
export function receiptMessage(
  t: TFunction,
  r: ReceiptInfo,
  p: { library: string; formatDate: (d: string) => string },
): string {
  const o = { interpolation: { escapeValue: false } };
  const lines: (string | false | null | undefined)[] = [
    t("receipt.msg.hello", { name: r.student.name, ...o }),
    t("receipt.msg.received", { library: p.library, ...o }),
    "",
    `🧾 ${t("receipt.msg.invoice")}: *${r.invoice ?? "—"}*`,
    `💰 ${t("receipt.msg.amount")}: *${formatINR(r.amount)}* (${r.mode === "upi" ? "UPI" : "Cash"})`,
    `📅 ${t("receipt.msg.date")}: ${p.formatDate(r.paid_on)}`,
    r.plan && `📦 ${t("receipt.msg.plan")}: ${r.plan}`,
    r.seat && `💺 ${t("receipt.msg.seat")}: ${r.seat}`,
    r.shift && `⏰ ${t("receipt.msg.shift")}: ${r.shift}`,
    r.period_from &&
      r.period_to &&
      `🗓️ ${t("receipt.msg.valid")}: ${p.formatDate(r.period_from)} – ${p.formatDate(r.period_to)}`,
    !!r.lockerFee && r.lockerFee > 0 && `🔐 ${t("receipt.msg.locker")}: ${formatINR(r.lockerFee)}`,
    !!r.discount && r.discount > 0 && `🎁 ${t("receipt.msg.discount")}: ${formatINR(r.discount)}`,
    r.balanceDue != null &&
      (r.balanceDue > 0
        ? `⚠️ ${t("receipt.msg.balance")}: *${formatINR(r.balanceDue)}*`
        : `✅ ${t("receipt.msg.fullPaid")}`),
    "",
    t("receipt.msg.thanks"),
  ];
  return lines.filter((l) => l !== false && l != null).join("\n");
}
