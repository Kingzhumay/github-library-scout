import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BOOKING_REQUESTS_PER_DAY_DEFAULT,
  LP_BOOKING_DAY_FULL,
  LP_BOOKING_PENDING,
  bookingRateChecks,
  bumpStudentAttempt,
  checkBookingSpam,
  decideBookingSpam,
  isBookingRequestsPerDay,
  takeBookingRequest,
} from "@/lib/booking-guard";
import {
  checkRateLimits,
  normalisePhone,
  studentLoginChecks,
  type RateLimitBinding,
} from "@/lib/rate-limit";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: unknown }>;
const fakeAdmin = (rpc: Rpc) =>
  ({ rpc: vi.fn(rpc) }) as unknown as SupabaseClient & { rpc: ReturnType<typeof vi.fn> };

/** Mimics lp_take_booking_request: +1 only while under the limit. */
function dayCounter(limit: number) {
  let count = 0;
  return fakeAdmin(async () => {
    if (count >= limit)
      return { data: [{ ok: false, used: count, day_limit: limit }], error: null };
    count += 1;
    return { data: [{ ok: true, used: count, day_limit: limit }], error: null };
  });
}

describe("Step 8.6b booking spam limits", () => {
  it("setting range 1–200, default 20", () => {
    expect(BOOKING_REQUESTS_PER_DAY_DEFAULT).toBe(20);
    expect([1, 20, 200].every(isBookingRequestsPerDay)).toBe(true);
    expect([0, 201, 2.5, Number.NaN, "20"].some(isBookingRequestsPerDay)).toBe(false);
  });

  it("booking counters use their own scopes, apart from login", async () => {
    const c = bookingRateChecks("1.2.3.4", "+91 98765-43210");
    expect(c.map((x) => `${x.name}:${x.scope}`)).toEqual([
      "RL_IP:booking-ip",
      "RL_PHONE:booking-phone",
    ]);
    expect(c[1]!.value).toBe(normalisePhone("9876543210"));
    // 5 logins on a phone don't use up its booking tries
    const counts = new Map<string, number>();
    const binding = (): RateLimitBinding => ({
      limit: async ({ key }) => {
        const n = (counts.get(key) ?? 0) + 1;
        counts.set(key, n);
        return { success: n <= 5 };
      },
    });
    for (let i = 0; i < 5; i++)
      await checkRateLimits(studentLoginChecks(null, "9876543210"), { binding });
    expect((await checkRateLimits(studentLoginChecks(null, "9876543210"), { binding })).ok).toBe(
      false,
    );
    expect((await checkRateLimits(bookingRateChecks(null, "9876543210"), { binding })).ok).toBe(
      true,
    );
  });

  it("decision: pending first, then the day limit", () => {
    const take = { ok: true, used: 3, limit: 20, checked: true };
    expect(decideBookingSpam(0, take)).toEqual({ kind: "ok", used: 3, limit: 20 });
    expect(decideBookingSpam(1, take)).toEqual({ kind: "pending" });
    expect(decideBookingSpam(0, { ok: false, used: 20, limit: 20, checked: true })).toEqual({
      kind: "dayFull",
      limit: 20,
    });
    expect(decideBookingSpam(0, { ok: true, used: 0, limit: 0, checked: false })).toEqual({
      kind: "ok",
      used: null,
      limit: null,
    });
  });

  it("20 requests a day ok, 21st refused; a pending phone never uses up a place", async () => {
    const admin = dayCounter(20);
    const none = async () => 0;
    for (let i = 1; i <= 20; i++) {
      expect(await checkBookingSpam(admin, { branchId: "b", countPending: none })).toEqual({
        used: i,
        limit: 20,
      });
    }
    await expect(checkBookingSpam(admin, { branchId: "b", countPending: none })).rejects.toThrow(
      `${LP_BOOKING_DAY_FULL}:20`,
    );

    const fresh = dayCounter(20);
    await expect(
      checkBookingSpam(fresh, { branchId: "b", countPending: async () => 1 }),
    ).rejects.toThrow(LP_BOOKING_PENDING);
    expect(fresh.rpc).not.toHaveBeenCalled();
  });

  it("SQL not run yet (RPC missing) → allowed, not checked; other DB error → LP_FAILED", async () => {
    const missing = fakeAdmin(async () => ({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    }));
    expect(await takeBookingRequest(missing, "b")).toEqual({
      ok: true,
      used: 0,
      limit: 0,
      checked: false,
    });
    expect(await checkBookingSpam(missing, { branchId: "b", countPending: async () => 0 })).toEqual(
      { used: null, limit: null },
    );
    const broken = fakeAdmin(async () => ({
      data: null,
      error: { code: "XX000", message: "boom" },
    }));
    await expect(takeBookingRequest(broken, "b")).rejects.toThrow("LP_FAILED");
  });

  it("fake-attempt count is best effort: never throws", async () => {
    const ok = fakeAdmin(async () => ({ data: 3, error: null }));
    expect(await bumpStudentAttempt(ok, "s")).toBe(3);
    expect(ok.rpc).toHaveBeenCalledWith("lp_bump_student_attempt", { p_student: "s" });
    const missing = fakeAdmin(async () => ({ data: null, error: { code: "PGRST202" } }));
    expect(await bumpStudentAttempt(missing, "s")).toBeNull();
    const unknown = fakeAdmin(async () => ({ data: 0, error: null }));
    expect(await bumpStudentAttempt(unknown, "s")).toBeNull();
    const throws = fakeAdmin(async () => {
      throw new Error("network");
    });
    expect(await bumpStudentAttempt(throws, "s")).toBeNull();
  });

  it("texts in en / hi / hinglish have the same keys", () => {
    const keys = (o: object): string[] =>
      Object.entries(o)
        .flatMap(([k, v]) => (typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k]))
        .sort();
    expect(keys(hi.x86b)).toEqual(keys(en.x86b));
    expect(keys(hinglish.x86b)).toEqual(keys(en.x86b));
    expect(Object.keys(en.x86b.err).sort()).toEqual(
      [LP_BOOKING_DAY_FULL, LP_BOOKING_PENDING].sort(),
    );
  });
});
