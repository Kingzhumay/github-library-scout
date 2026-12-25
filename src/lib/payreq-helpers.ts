import type { TFunction } from "i18next";
import { z } from "zod";
import { formatINR } from "@/lib/booking-helpers";
import { normalizeUtr, type PaymentRequestStatus } from "@/lib/subscription-pricing";

export const PAYREQ_PAGE_SIZE = 30;

/** Columns from Step 13D-1 (work before the 13E-1 referrals migration runs). */
export const PAYREQ_FIELDS_BASE =
  "id, org_id, plan_id, days, offer_id, list_amount, discount, amount_paid, utr, status, reject_reason, created_at, decided_at, org:organizations(name, owner_name, phone, city, plan_expiry), plan:plans(name), offer:offers(name)";

/** With the 13E-1 referral discount column. */
export const PAYREQ_FIELDS = `${PAYREQ_FIELDS_BASE}, referral_discount`;

export type PayReqRow = {
  id: string;
  org_id: string;
  plan_id: string;
  days: number;
  offer_id: string | null;
  list_amount: number;
  discount: number;
  /** Step 13E-1; missing (undefined) before that migration runs. */
  referral_discount?: number | string | null;
  amount_paid: number;
  utr: string;
  status: PaymentRequestStatus;
  reject_reason: string | null;
  created_at: string;
  decided_at: string | null;
  org: {
    name: string;
    owner_name: string;
    phone: string;
    city: string | null;
    plan_expiry: string | null;
  } | null;
  plan: { name: string } | null;
  offer: { name: string } | null;
};

/** Reject reason: required, 3–200 characters after trimming. */
export const rejectInput = z.object({
  reason: z.string().trim().min(3).max(200),
});

/** Translation key for an error from lp_verify_payment_request or a reject update. */
export function payreqErrorKey(err: { message?: string } | null): string {
  const m = err?.message ?? "";
  if (/LP_ALREADY_DECIDED/.test(m)) return "payreq.errDecided";
  if (/LP_NOT_FOUND/.test(m)) return "payreq.errNotFound";
  if (/LP_NOT_ALLOWED/.test(m)) return "payreq.errNotAllowed";
  return "payreq.errSave";
}

/** Pending requests oldest first (nobody waits long); decided ones newest first. */
export function payreqOrder(status: PaymentRequestStatus): { column: string; ascending: boolean } {
  return status === "pending"
    ? { column: "created_at", ascending: true }
    : { column: "decided_at", ascending: false };
}

/** Badge text for the Payments tab: hidden at 0, "99+" above 99. */
export function pendingBadge(n: number | null | undefined): number {
  if (!n || n < 0) return 0;
  return Math.min(n, 99);
}

/** WhatsApp text the Super Admin sends the owner after verifying or rejecting. */
export function ownerDecisionMessage(
  t: TFunction,
  p:
    | { status: "verified"; library: string; amount: number; utr: string; expiry: string }
    | { status: "rejected"; library: string; amount: number; utr: string; reason: string },
): string {
  const o = { interpolation: { escapeValue: false } };
  const head = [
    t("payreq.wa.hello", o),
    "",
    `🏫 ${t("subscription.wa.library")}: *${p.library}*`,
    `💰 ${t("subscription.wa.amount")}: *${formatINR(p.amount)}*`,
    `🔢 UTR: *${normalizeUtr(p.utr)}*`,
    "",
  ];
  return [
    ...head,
    p.status === "verified"
      ? t("payreq.wa.verified", { date: p.expiry, ...o })
      : t("payreq.wa.rejected", { reason: p.reason, ...o }),
  ].join("\n");
}
