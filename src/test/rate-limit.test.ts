import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  RATE_LIMITED,
  RATE_LIMITS,
  assertAllowed,
  checkRateLimit,
  checkRateLimits,
  clientIp,
  hashKey,
  normalisePhone,
  rateLimitBinding,
  tooManyRequests,
  type RateLimitBinding,
} from "@/lib/rate-limit";

/** Fake binding: allows `limit` calls per key, records the keys it saw. */
function fakeBinding(limit: number) {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  const binding: RateLimitBinding = {
    limit: async ({ key }) => {
      keys.push(key);
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { success: n <= limit };
    },
  };
  return { binding, keys };
}

describe("Step 7.3 rate-limit counters", () => {
  it("wrangler.jsonc ratelimits match RATE_LIMITS (name, namespace, limit, period 10/60)", () => {
    const raw = readFileSync("wrangler.jsonc", "utf8").replace(/^\s*\/\/.*$/gm, "");
    const cfg = JSON.parse(raw) as {
      ratelimits: Array<{
        name: string;
        namespace_id: string;
        simple: { limit: number; period: number };
      }>;
      observability?: { logs?: { enabled?: boolean } };
    };
    const fromFile = Object.fromEntries(
      cfg.ratelimits.map((r) => [
        r.name,
        { namespace_id: r.namespace_id, limit: r.simple.limit, period: r.simple.period },
      ]),
    );
    expect(fromFile).toEqual(RATE_LIMITS);
    const ns = cfg.ratelimits.map((r) => r.namespace_id);
    expect(new Set(ns).size).toBe(ns.length);
    for (const r of cfg.ratelimits) {
      expect([10, 60]).toContain(r.simple.period);
      expect(Number.isInteger(Number(r.namespace_id))).toBe(true);
    }
    expect(cfg.observability?.logs?.enabled).toBe(true);
  });

  it("normalises phone numbers to the last 10 digits", () => {
    expect(normalisePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalisePhone("09876543210")).toBe("9876543210");
    expect(normalisePhone("98765 43210")).toBe("9876543210");
  });

  it("hashes keys: no raw value, stable, different per scope", async () => {
    const a = await hashKey("pin", "9876543210");
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain("9876543210");
    expect(await hashKey("pin", "9876543210")).toBe(a);
    expect(await hashKey("booking", "9876543210")).not.toBe(a);
  });

  it("allows up to the limit, then says no with retryAfter = period", async () => {
    const { binding, keys } = fakeBinding(5);
    for (let i = 0; i < 5; i++) {
      expect(await checkRateLimit("RL_PHONE", "pin", "9876543210", { binding })).toEqual({
        ok: true,
        checked: true,
      });
    }
    expect(await checkRateLimit("RL_PHONE", "pin", "9876543210", { binding })).toEqual({
      ok: false,
      checked: true,
      retryAfter: 60,
    });
    expect(keys.every((k) => !k.includes("9876543210"))).toBe(true);
    // another phone has its own counter
    expect((await checkRateLimit("RL_PHONE", "pin", "9000000000", { binding })).ok).toBe(true);
  });

  it("fails open when there is no binding, the binding throws, or there is no key", async () => {
    expect(await checkRateLimit("RL_IP", "login", "1.2.3.4", { binding: null })).toEqual({
      ok: true,
      checked: false,
    });
    const broken: RateLimitBinding = {
      limit: async () => {
        throw new Error("down");
      },
    };
    expect(await checkRateLimit("RL_IP", "login", "1.2.3.4", { binding: broken })).toEqual({
      ok: true,
      checked: false,
    });
    const { binding, keys } = fakeBinding(0);
    expect((await checkRateLimit("RL_IP", "login", null, { binding })).ok).toBe(true);
    expect(keys).toHaveLength(0);
  });

  it("outside a Worker the binding is null (preview / tests)", async () => {
    expect(await rateLimitBinding("RL_USER")).toBeNull();
  });

  it("checkRateLimits stops at the first no and leaves later counters untouched", async () => {
    const ip = fakeBinding(0);
    const phone = fakeBinding(5);
    const d = await checkRateLimits(
      [
        { name: "RL_IP", scope: "booking", value: "1.2.3.4" },
        { name: "RL_PHONE", scope: "booking", value: "9876543210" },
      ],
      { binding: (n) => (n === "RL_IP" ? ip.binding : phone.binding) },
    );
    expect(d).toEqual({ ok: false, checked: true, retryAfter: 60 });
    expect(phone.keys).toHaveLength(0);
    const both = await checkRateLimits(
      [{ name: "RL_PHONE", scope: "booking", value: "9876543210" }],
      { binding: () => phone.binding },
    );
    expect(both).toEqual({ ok: true, checked: true });
  });

  it("429 response and server-function error carry the wait time", async () => {
    const r = tooManyRequests(60);
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("60");
    expect(await r.json()).toEqual({ error: "rate_limited", retryAfter: 60 });
    expect(() => assertAllowed({ ok: false, checked: true, retryAfter: 60 })).toThrow(
      `${RATE_LIMITED}:60`,
    );
    expect(() => assertAllowed({ ok: true, checked: true })).not.toThrow();
  });

  it("reads the caller IP from cf-connecting-ip", () => {
    expect(
      clientIp(new Request("https://x/", { headers: { "cf-connecting-ip": "1.2.3.4" } })),
    ).toBe("1.2.3.4");
    expect(clientIp(new Request("https://x/"))).toBeNull();
  });
});
