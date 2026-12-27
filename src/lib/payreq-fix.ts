/** Super Admin fixes to a NOT-yet-verified payment request (pending / rejected). */

export type PayReqFixInput = { utr: string; amount: string; days: string };
export type PayReqFix = { utr: string; amount_paid: number; days: number };

/** Same rules as the payment_requests table: 12-digit UTR, amount > 0, 1–1100 days. */
export function parsePayReqFix(v: PayReqFixInput): PayReqFix | "utr" | "amount" | "days" {
  const utr = v.utr.replace(/\s+/g, "");
  if (!/^[0-9]{12}$/.test(utr)) return "utr";
  const amount = Number(v.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "amount";
  const days = Number(v.days);
  if (!Number.isInteger(days) || days < 1 || days > 1100) return "days";
  return { utr, amount_paid: Math.round(amount * 100) / 100, days };
}
