import { describe, expect, it } from "vitest";
import {
  RATE_LIMITED,
  assertAllowed,
  checkRateLimits,
  hashKey,
  normalisePhone,
  studentLoginChecks,
  type RateLimitBinding,
  type RateLimitName,
} from "@/lib/rate-limit";
import { studentErrorCode } from "@/lib/student-pin-share";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

function counter(limits: Partial<Record<RateLimitName, number>>) {
  const counts = new Map<string, number>();
  const seen: Array<{ name: RateLimitName; key: string }> = [];
  const binding = (name: RateLimitName): RateLimitBinding => ({
    limit: async ({ key }) => {
      seen.push({ name, key });
      const n = (counts.get(`${name}:${key}`) ?? 0) + 1;
      counts.set(`${name}:${key}`, n);
      return { success: n <= (limits[name] ?? Infinity) };
    },
  });
  return { binding, seen };
}

describe("Step 8.6a student login rate limits", () => {
  it("checks IP first, then the normalised phone", () => {
    const c = studentLoginChecks("1.2.3.4", "+91 98765-43210");
    expect(c.map((x) => x.name)).toEqual(["RL_IP", "RL_PHONE"]);
    expect(c[1]!.value).toBe(normalisePhone("9876543210"));
  });

  it("6th try on one phone in a minute is refused, another phone still works", async () => {
    const { binding } = counter({ RL_PHONE: 5, RL_IP: 30 });
    for (let i = 0; i < 5; i++) {
      expect(
        (await checkRateLimits(studentLoginChecks("1.1.1.1", "9876543210"), { binding })).ok,
      ).toBe(true);
    }
    const sixth = await checkRateLimits(studentLoginChecks("1.1.1.1", "9876543210"), { binding });
    expect(sixth.ok).toBe(false);
    expect(() => assertAllowed(sixth)).toThrow(RATE_LIMITED);
    expect(
      (await checkRateLimits(studentLoginChecks("1.1.1.1", "9123456789"), { binding })).ok,
    ).toBe(true);
  });

  it("IP over its limit stops before the phone counter is touched", async () => {
    const { binding, seen } = counter({ RL_IP: 0 });
    const d = await checkRateLimits(studentLoginChecks("9.9.9.9", "9876543210"), { binding });
    expect(d.ok).toBe(false);
    expect(seen.map((s) => s.name)).toEqual(["RL_IP"]);
  });

  it("no IP (preview / local) skips only the IP counter; raw phone never reaches it", async () => {
    const { binding, seen } = counter({});
    await checkRateLimits(studentLoginChecks(null, "9876543210"), { binding });
    expect(seen.map((s) => s.name)).toEqual(["RL_PHONE"]);
    expect(seen[0]!.key).toBe(await hashKey("st-login-phone", "9876543210"));
    expect(seen[0]!.key).not.toContain("9876543210");
  });

  it("login scope does not share a counter with other scopes", async () => {
    expect(await hashKey("st-login-phone", "9876543210")).not.toBe(
      await hashKey("booking-phone", "9876543210"),
    );
  });

  it("screen maps the error and has text in all 3 languages", () => {
    expect(studentErrorCode(new Error(`${RATE_LIMITED}:60`))).toBe("LP_RATE_LIMITED");
    for (const l of [en, hi, hinglish] as unknown as Array<{
      x82: { err: Record<string, string> };
    }>) {
      expect(l.x82.err["LP_RATE_LIMITED"]).toBeTruthy();
    }
  });
});
