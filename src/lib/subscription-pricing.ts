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
  p: { library: string; plan: string; amount: number; utr: string },
): string {
  const o = { interpolation: { escapeValue: false } };
  return [
    t("subscription.wa.hello"),
    t("subscription.wa.paid"),
    "",
    `🏫 ${t("subscription.wa.library")}: *${p.library}*`,
    `📦 ${t("subscription.wa.plan")}: ${p.plan}`,
    `💰 ${t("subscription.wa.amount")}: *${formatINR(p.amount)}*`,
    `🔢 UTR: *${normalizeUtr(p.utr)}*`,
    "",
    t("subscription.wa.verify", o),
  ].join("\n");
}
