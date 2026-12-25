import { z } from "zod";
import type { Offer } from "@/lib/subscription-pricing";

/**
 * Step 13D-2b: Super Admin Offers page. Pure helpers only; the `offers` table
 * (migration 20261225170000_offers_payment_requests.sql) is the source of truth.
 */

export type OfferStatus = "running" | "scheduled" | "ended" | "usedUp" | "off";

/** Columns the Offers page reads (no `select *`). */
export const OFFER_FIELDS =
  "id, name, kind, value, plan_ids, start_date, end_date, max_uses, used_count, active, created_at";

export type OfferRow = Offer & { created_at: string };

/**
 * One status per offer. Off wins, then Ended, then Used up, then Scheduled.
 * "running" is exactly the rule owners see through RLS (`offers_read_active`).
 */
export function offerStatus(
  offer: Pick<Offer, "active" | "start_date" | "end_date" | "max_uses" | "used_count">,
  today: string,
): OfferStatus {
  if (!offer.active) return "off";
  if (today > offer.end_date) return "ended";
  if (offer.max_uses != null && offer.used_count >= offer.max_uses) return "usedUp";
  if (today < offer.start_date) return "scheduled";
  return "running";
}

const STATUS_ORDER: Record<OfferStatus, number> = {
  running: 0,
  scheduled: 1,
  usedUp: 2,
  ended: 3,
  off: 4,
};

/** Running first, then scheduled, used up, ended, off; newest start date first inside a group. */
export function sortOffers<T extends OfferRow>(offers: T[], today: string): T[] {
  return [...offers].sort(
    (a, b) =>
      STATUS_ORDER[offerStatus(a, today)] - STATUS_ORDER[offerStatus(b, today)] ||
      b.start_date.localeCompare(a.start_date) ||
      b.created_at.localeCompare(a.created_at),
  );
}

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Form → row. Mirrors the table's checks so the DB never has to reject a save. */
export const offerInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(["percent", "flat"]),
    value: z.coerce.number().positive().max(99_999_999),
    plan_ids: z.array(z.string().min(1)).default([]),
    start_date: date,
    end_date: date,
    max_uses: z
      .union([z.literal(""), z.coerce.number().int().positive().max(1_000_000)])
      .transform((v) => (v === "" ? null : v)),
    active: z.boolean(),
  })
  .refine((o) => o.end_date >= o.start_date, { path: ["end_date"], message: "end_before_start" })
  .refine((o) => o.kind !== "percent" || o.value <= 100, {
    path: ["value"],
    message: "percent_over_100",
  })
  .transform((o) => ({ ...o, value: Math.round(o.value * 100) / 100 }));

export type OfferInput = z.output<typeof offerInput>;

/** The offers table is missing (or not in the API cache yet) until the 13D-1 migration runs. */
export function isMissingOffers(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err &&
    (err.code === "42P01" ||
      err.code === "PGRST205" ||
      /relation .*offers.* does not exist|'public\.offers'/.test(err.message ?? ""))
  );
}

/** Max uses can't go below what has already been used. */
export function maxUsesTooLow(maxUses: number | null, usedCount: number): boolean {
  return maxUses != null && maxUses < usedCount;
}
