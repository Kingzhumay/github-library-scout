import type { TFunction } from "i18next";
import { formatINR } from "@/lib/booking-helpers";

/**
 * Step 13D: pricing for the owner's Subscription page and the Super Admin
 * payment requests. Pure helpers only; the DB (`offers`, `payment_requests`,
 * `lp_verify_payment_request`) stays the source of truth.
 */

/** Row shape of public.offers (numeric columns arrive as numbers or strings). */
export type Offer = {
  id: string;
  name: string;
  kind: "percent" | "flat";
  value: number | string;
  /** Empty = the offer applies to every plan. */
  plan_ids: string[] | null;
  start_date: string;
  end_date: string;
  /** null = unlimited uses. */
  max_uses: number | null;
  used_count: number;
  active: boolean;
};

/** One plan purchase = 30 days (same as the first Add library / Extend preset). */
export const PLAN_DAYS = 30;

/** Days for a subscription purchase. Only positive whole days are accepted. */
export function planDays(days?: number | null): number {
  return days && Number.isInteger(days) && days > 0 ? days : PLAN_DAYS;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: number | string | null | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Same rule as the owners' RLS on `offers`: active, today (IST, YYYY-MM-DD)
 * within start..end, uses left, and the plan is listed (or the list is empty).
 */
export function offerApplies(offer: Offer, planId: string, today: string): boolean {
  if (!offer.active) return false;
  if (today < offer.start_date || today > offer.end_date) return false;
  if (offer.max_uses != null && offer.used_count >= offer.max_uses) return false;
  const plans = offer.plan_ids ?? [];
  return plans.length === 0 || plans.includes(planId);
}

/** ₹ off for this amount. Percent is rounded to 2 decimals; never more than the amount. */
export function offerDiscount(offer: Pick<Offer, "kind" | "value">, listAmount: number): number {
  const amount = Math.max(0, num(listAmount));
  const value = Math.max(0, num(offer.value));
  const off = offer.kind === "percent" ? round2((amount * Math.min(value, 100)) / 100) : value;
  return round2(Math.min(off, amount));
}

/** The applicable offer with the biggest ₹ discount, or null. Ties keep the first one. */
export function bestOffer(
  offers: Offer[],
  planId: string,
  amount: number,
  today: string,
): { offer: Offer; discount: number } | null {
  let best: { offer: Offer; discount: number } | null = null;
  for (const offer of offers) {
    if (!offerApplies(offer, planId, today)) continue;
    const discount = offerDiscount(offer, amount);
    if (discount > 0 && (!best || discount > best.discount)) best = { offer, discount };
  }
  return best;
}

/** Amount to pay after all discounts; never below ₹0. */
export function finalAmount(list: number, discount: number): number {
  return round2(Math.max(0, num(list) - Math.max(0, num(discount))));
}

/** A UPI UTR is exactly 12 digits (spaces are ignored), matching the DB check. */
export function normalizeUtr(s: string): string {
  return s.replace(/\s+/g, "");
}

export function isValidUtr(s: string): boolean {
  return /^[0-9]{12}$/.test(normalizeUtr(s));
}

/** WhatsApp text the owner sends to the Super Admin after paying. */
export function adminWhatsAppMessage(
  t: TFunction,
  p: { library: string; plan: string; amount: number; utr: string; referral?: number },
): string {
  const o = { interpolation: { escapeValue: false } };
  return [
    t("subscription.wa.hello"),
    t("subscription.wa.paid"),
    "",
    `🏫 ${t("subscription.wa.library")}: *${p.library}*`,
    `📦 ${t("subscription.wa.plan")}: ${p.plan}`,
    ...(p.referral && p.referral > 0
      ? [`🎁 ${t("subscription.wa.referral")}: − ${formatINR(p.referral)}`]
      : []),
    `💰 ${t("subscription.wa.amount")}: *${formatINR(p.amount)}*`,
    `🔢 UTR: *${normalizeUtr(p.utr)}*`,
    "",
    t("subscription.wa.verify", o),
  ].join("\n");
}

/**
 * Expiry after the Super Admin verifies a purchase of `days` days. Same rule as
 * public.lp_verify_payment_request: a running plan (expiry >= today, IST) continues
 * from the day after it ends, otherwise the new period starts today; end is inclusive.
 */
export function expiryAfterPurchase(expiry: string | null, days: number, today: string): string {
  const add = (date: string, n: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  return expiry && expiry >= today ? add(expiry, days) : add(today, days - 1);
}

/** UPI deep link that opens the payer's UPI app with the amount filled in. */
export function upiPayUrl(p: { upi: string; name: string; amount: number; note?: string }): string {
  const q = new URLSearchParams({ pa: p.upi, pn: p.name, cu: "INR" });
  if (p.amount > 0) q.set("am", p.amount.toFixed(2));
  if (p.note) q.set("tn", p.note);
  return `upi://pay?${q.toString().replace(/\+/g, "%20")}`;
}

export type PaymentRequestStatus = "pending" | "verified" | "rejected";

/** Supabase error for a UTR that was already submitted (unique constraint). */
export function isDuplicateUtr(err: { code?: string; message?: string } | null): boolean {
  return !!err && (err.code === "23505" || /payment_requests_utr_key/.test(err.message ?? ""));
}

/** payment_requests / offers missing until the 13D-1 migration runs. */
export function isMissingPaymentTables(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err &&
    (err.code === "42P01" ||
      err.code === "PGRST205" ||
      /payment_requests|'public\.offers'/.test(err.message ?? ""))
  );
}

/**
 * Step 13E-3: the smallest amount a payment request may carry. The DB requires
 * payment_requests.amount_paid > 0, so a referral never brings the total to ₹0.
 */
export const MIN_PAY = 1;

/**
 * ₹ of the owner's earned referral reward to use on this purchase: everything
 * available, but never more than what is left after the offer minus MIN_PAY
 * (so offer + referral <= list price, as the DB check requires).
 */
export function referralUse(
  available: number | string | null | undefined,
  list: number,
  offerOff: number,
): number {
  const left = round2(num(list) - Math.max(0, num(offerOff)) - MIN_PAY);
  if (left <= 0) return 0;
  return round2(Math.max(0, Math.min(num(available), left)));
}

/** lp_referral_available / payment_requests.referral_discount missing until the 13E-1 migration runs. */
export function isMissingReferral(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = err.message ?? "";
  return (
    err.code === "PGRST202" ||
    err.code === "42883" ||
    ((err.code === "42703" || err.code === "PGRST204") && msg.includes("referral_discount")) ||
    /lp_referral_available/.test(msg)
  );
}

/** The DB refused the referral amount (reward used elsewhere or changed meanwhile). */
export function isReferralRefused(err: { message?: string } | null | undefined): boolean {
  return (
    !!err && /LP_REFERRAL_DISCOUNT|payment_requests_referral_discount_check/.test(err.message ?? "")
  );
}
