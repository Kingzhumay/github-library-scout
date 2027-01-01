import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingFunction } from "@/lib/db-errors";
import { normalisePhone } from "@/lib/rate-limit";

/**
 * Step 8.6b — booking spam limits + daily fake-attempt count (spec Step 8 "Spam limits" /
 * "Fake attempts"). Worker only (service key). Step 9.2 runs `checkBookingSpam` right before it
 * saves a booking request, in this order, so a spammer costs as little as possible:
 *   1. Cloudflare counters (free, no Supabase): RL_IP 30 / min, RL_PHONE 5 / min — scopes
 *      `booking-ip` / `booking-phone`, apart from the login counters (`bookingRateChecks`).
 *   2. At most 1 pending request per phone (one small count read, no write).
 *   3. At most N new requests per library per IST day (default 20, owner setting) — one RPC that
 *      adds +1 only while under the limit (`lp_take_booking_request`, one row per library per day).
 * Before the 8.6b SQL is run the RPCs are missing → allowed (`checked: false`), like 7.3.
 */

export const PENDING_PER_PHONE = 1;
export const BOOKING_REQUESTS_PER_DAY_DEFAULT = 20;
export const BOOKING_REQUESTS_PER_DAY_MIN = 1;
export const BOOKING_REQUESTS_PER_DAY_MAX = 200;

export const LP_BOOKING_PENDING = "LP_BOOKING_PENDING";
export const LP_BOOKING_DAY_FULL = "LP_BOOKING_DAY_FULL";

export function isBookingRequestsPerDay(n: unknown): n is number {
  return (
    typeof n === "number" &&
    Number.isInteger(n) &&
    n >= BOOKING_REQUESTS_PER_DAY_MIN &&
    n <= BOOKING_REQUESTS_PER_DAY_MAX
  );
}

/** Cloudflare counters for a booking request (IP first, then the normalised phone). */
export function bookingRateChecks(ip: string | null, phone: string) {
  return [
    { name: "RL_IP" as const, scope: "booking-ip", value: ip },
    { name: "RL_PHONE" as const, scope: "booking-phone", value: normalisePhone(phone) || null },
  ];
}

export type DayTake = { ok: boolean; used: number; limit: number; checked: boolean };

export type BookingSpamDecision =
  | { kind: "ok"; used: number | null; limit: number | null }
  | { kind: "pending" }
  | { kind: "dayFull"; limit: number };

/** 1 pending per phone is checked before the day counter is touched (no +1 wasted). */
export function decidePendingPerPhone(pendingForPhone: number): boolean {
  return pendingForPhone < PENDING_PER_PHONE;
}

export function decideBookingSpam(
  pendingForPhone: number,
  take: DayTake | null,
): BookingSpamDecision {
  if (!decidePendingPerPhone(pendingForPhone)) return { kind: "pending" };
  if (!take) return { kind: "ok", used: null, limit: null };
  if (take.checked && !take.ok) return { kind: "dayFull", limit: take.limit };
  return {
    kind: "ok",
    used: take.checked ? take.used : null,
    limit: take.checked ? take.limit : null,
  };
}

/** +1 today's new booking requests of this library, only while under its limit. */
export async function takeBookingRequest(
  admin: SupabaseClient,
  branchId: string,
): Promise<DayTake> {
  const { data, error } = await admin.rpc("lp_take_booking_request", { p_branch: branchId });
  if (error) {
    if (isMissingFunction(error)) return { ok: true, used: 0, limit: 0, checked: false };
    throw new Error("LP_FAILED");
  }
  const row = (Array.isArray(data) ? data[0] : data) as
    { ok?: unknown; used?: unknown; day_limit?: unknown } | null | undefined;
  return {
    ok: row?.ok === true,
    used: Number(row?.used ?? 0),
    limit: Number(row?.day_limit ?? 0),
    checked: true,
  };
}

/**
 * Step 9.2: call after the rate limits (`bookingRateChecks`), before inserting the request.
 * `countPending` = how many pending requests this phone already has (9.2 owns that table).
 * Throws LP_BOOKING_PENDING / LP_BOOKING_DAY_FULL; returns today's count when it was checked.
 */
export async function checkBookingSpam(
  admin: SupabaseClient,
  o: { branchId: string; countPending: () => Promise<number> },
): Promise<{ used: number | null; limit: number | null }> {
  const pending = await o.countPending();
  if (!decidePendingPerPhone(pending)) throw new Error(LP_BOOKING_PENDING);
  const d = decideBookingSpam(pending, await takeBookingRequest(admin, o.branchId));
  if (d.kind === "dayFull") throw new Error(`${LP_BOOKING_DAY_FULL}:${d.limit}`);
  if (d.kind === "pending") throw new Error(LP_BOOKING_PENDING);
  return { used: d.used, limit: d.limit };
}

/**
 * +1 today's fake / wrong attempts of this student (one row per student per IST day).
 * Best effort: never throws, never slows the answer down with a retry. Returns today's count,
 * or null when not saved (SQL not run yet, network, unknown student).
 */
export async function bumpStudentAttempt(
  admin: SupabaseClient,
  studentId: string,
): Promise<number | null> {
  try {
    const { data, error } = await admin.rpc("lp_bump_student_attempt", { p_student: studentId });
    if (error) return null;
    const n = Number(data);
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}
