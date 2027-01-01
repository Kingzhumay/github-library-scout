/**
 * Step 7.3 — rate-limit counters on the Worker (server-only).
 *
 * Uses Cloudflare's Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc):
 * - free to call, no extra request / storage bill, no KV write, no Supabase row per try;
 * - counts live in each Cloudflare location and are approximate (good for spam bursts);
 * - window is only 10 s or 60 s.
 *
 * Long or strict counters (PIN lock that grows 5 min → 1 h, 20 booking requests per library
 * per day, 1 pending request per phone) are NOT done here: they need an exact count that
 * survives, so Step 8 keeps them in one Supabase row per student / library per day.
 *
 * Keys are hashed before they reach the counter, so no raw phone number or IP is stored.
 */

export type RateLimitBinding = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
};

/** Must match `ratelimits` in wrangler.jsonc (a test checks this). */
export const RATE_LIMITS = {
  /** Public actions from one IP (student login, booking request). Generous: mobile networks share IPs. */
  RL_IP: { namespace_id: "7301", limit: 30, period: 60 },
  /** Tries for one phone number (PIN, booking request). Backup to the strict PIN lock of Step 8. */
  RL_PHONE: { namespace_id: "7302", limit: 5, period: 60 },
  /** Actions of one logged-in user (test push now; check-in / check-out later). */
  RL_USER: { namespace_id: "7303", limit: 10, period: 60 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export type RateDecision =
  { ok: true; checked: boolean } | { ok: false; checked: true; retryAfter: number };

export const RATE_LIMITED = "LP_RATE_LIMITED";

/** Phone → last 10 digits (Indian mobile), so "+91 98765-43210" and "9876543210" count together. */
export function normalisePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Caller IP as Cloudflare sees it; null outside Cloudflare. */
export function clientIp(request: Request): string | null {
  return request.headers.get("cf-connecting-ip");
}

/** `scope:value` → short SHA-256 hex. Different scopes never share a counter. */
export async function hashKey(scope: string, value: string): Promise<string> {
  const data = new TextEncoder().encode(`lp:${scope}:${value}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  let hex = "";
  for (let i = 0; i < 16; i++) hex += digest[i]!.toString(16).padStart(2, "0");
  return hex;
}

/** Reads a rate-limit binding from the Worker env; null in preview / tests / local Node. */
export async function rateLimitBinding(name: RateLimitName): Promise<RateLimitBinding | null> {
  try {
    const mod = "cloudflare:workers";
    const cf = (await import(/* @vite-ignore */ mod)) as { env?: Record<string, unknown> };
    const b = cf.env?.[name] as Partial<RateLimitBinding> | undefined;
    return b && typeof b.limit === "function" ? (b as RateLimitBinding) : null;
  } catch {
    return null;
  }
}

/**
 * One check. No binding (preview, tests) or a binding error → allowed (`checked: false`):
 * a broken counter must never lock real users out; strict limits live in Supabase (Step 8).
 */
export async function checkRateLimit(
  name: RateLimitName,
  scope: string,
  value: string | null | undefined,
  deps: { binding?: RateLimitBinding | null } = {},
): Promise<RateDecision> {
  if (!value) return { ok: true, checked: false };
  const binding = deps.binding === undefined ? await rateLimitBinding(name) : deps.binding;
  if (!binding) return { ok: true, checked: false };
  try {
    const { success } = await binding.limit({ key: await hashKey(scope, value) });
    return success
      ? { ok: true, checked: true }
      : { ok: false, checked: true, retryAfter: RATE_LIMITS[name].period };
  } catch {
    return { ok: true, checked: false };
  }
}

/** Several checks in order; stops at the first one that says no (later counters stay untouched). */
export async function checkRateLimits(
  checks: Array<{ name: RateLimitName; scope: string; value: string | null | undefined }>,
  deps: { binding?: (name: RateLimitName) => RateLimitBinding | null } = {},
): Promise<RateDecision> {
  let checked = false;
  for (const c of checks) {
    const d = await checkRateLimit(
      c.name,
      c.scope,
      c.value,
      deps.binding ? { binding: deps.binding(c.name) } : {},
    );
    if (!d.ok) return d;
    checked ||= d.checked;
  }
  return { ok: true, checked };
}

/** Caller IP inside a server function (TanStack Start on the Worker); null outside a request. */
export async function requestIp(): Promise<string | null> {
  try {
    const { getRequestHeader } = await import("@tanstack/react-start/server");
    return getRequestHeader("cf-connecting-ip") ?? null;
  } catch {
    return null;
  }
}

/**
 * Step 8.6a — checks for the public student login, before Supabase is touched:
 * IP first (30 / min, generous: mobile networks share IPs), then the phone number (5 / min).
 * Keys are hashed; scopes keep login counters apart from booking counters (Step 9).
 */
export function studentLoginChecks(ip: string | null, phone: string) {
  return [
    { name: "RL_IP" as const, scope: "st-login-ip", value: ip },
    { name: "RL_PHONE" as const, scope: "st-login-phone", value: normalisePhone(phone) || null },
  ];
}

/** Plain endpoints: 429 with Retry-After. */
export function tooManyRequests(retryAfter: number): Response {
  return new Response(JSON.stringify({ error: "rate_limited", retryAfter }), {
    status: 429,
    headers: { "content-type": "application/json", "retry-after": String(retryAfter) },
  });
}

/** Server functions: throw this; the screen shows "Too many tries, wait a minute". */
export function assertAllowed(d: RateDecision): void {
  if (!d.ok) throw new Error(`${RATE_LIMITED}:${d.retryAfter}`);
}
