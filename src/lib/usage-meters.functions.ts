import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import {
  CLOUDFLARE_QUERY,
  SUPABASE_METERS,
  includedFor,
  meterQuantity,
  parseCloudflare,
  utcWindows,
  type Meter,
  type SbMeterBody,
  type SbSubscription,
  type SourceResult,
  type UsageMeters,
} from "@/lib/usage-meters";

/**
 * Super Admin → Settings usage meters. Reads usage with read-only tokens kept as
 * Cloudflare Worker secrets (never Git/browser):
 *   SUPABASE_ACCESS_TOKEN  Supabase scoped access token (billing read + usage read)
 *   SUPABASE_ORG_SLUG      Supabase organisation slug
 *   CLOUDFLARE_API_TOKEN   Cloudflare API token with "Account Analytics: Read"
 *   CLOUDFLARE_ACCOUNT_ID  Cloudflare account id (falls back to R2_ACCOUNT_ID)
 * A missing pair only hides its own section; the database meter works without them.
 */

async function requireSuperAdmin(accessToken: string) {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const anon =
    (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_PUBLISHABLE_KEY"));
  if (!url || !anon) throw new Error("LP_NOT_CONFIGURED");
  const db = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await db.rpc("is_super_admin");
  if (error) throw new Error("LP_UNAUTHORIZED");
  if (data !== true) throw new Error("LP_FORBIDDEN");
}

const SB_API = "https://api.supabase.com";

async function sbGet(path: string, token: string, step: string): Promise<unknown> {
  const res = await fetch(`${SB_API}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "User-Agent": "LibraryPro-UsageMeter/1.0",
    },
  });
  if (!res.ok) {
    // Short provider reason so the Super Admin can see which call failed and why.
    let reason = "";
    try {
      const text = await res.text();
      try {
        const j = JSON.parse(text) as {
          message?: string;
          error?: { code?: string; message?: string; description?: string } | string;
        };
        const e = j.error;
        reason =
          typeof e === "string"
            ? e
            : [e?.code, e?.description ?? e?.message ?? j.message].filter(Boolean).join(": ");
      } catch {
        reason = text
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      }
    } catch {
      /* ignore */
    }
    reason = reason.replace(/sbp_[A-Za-z0-9]+/g, "sbp_***").slice(0, 140);
    throw new Error(`LP_SB_${res.status} (${step}${reason ? `: ${reason}` : ""})`);
  }
  return res.json();
}

async function supabaseUsage(now: Date): Promise<SourceResult> {
  const [token, slug] = await Promise.all([
    serverEnv("SUPABASE_ACCESS_TOKEN"),
    serverEnv("SUPABASE_ORG_SLUG"),
  ]);
  const missing = [!token && "SUPABASE_ACCESS_TOKEN", !slug && "SUPABASE_ORG_SLUG"].filter(
    Boolean,
  ) as string[];
  if (!token || !slug) return { status: "not_configured", missing };
  try {
    const org = encodeURIComponent(slug);
    const sub = (await sbGet(
      `/v2/organizations/${org}/billing/subscription`,
      token,
      "billing",
    )) as SbSubscription;
    const a = sub.data?.attributes;
    const start = a?.billing_cycle?.start;
    const end = a?.billing_cycle?.end;
    if (!start || !end) return { status: "error", code: "LP_SB_NO_CYCLE" };
    const q = `start_at=${encodeURIComponent(start)}&end_at=${encodeURIComponent(now.toISOString())}`;
    const names = [...new Set(SUPABASE_METERS.map(([, m]) => m))];
    const bodies = new Map<string, SbMeterBody>();
    await Promise.all(
      names.map(async (m) => {
        bodies.set(
          m,
          (await sbGet(
            `/v2/organizations/${org}/usage/meters/${m}?${q}`,
            token,
            `meter ${m}`,
          )) as SbMeterBody,
        );
      }),
    );
    const meters: Meter[] = SUPABASE_METERS.map(([id, m, variant]) => ({
      id,
      used: meterQuantity(bodies.get(m) ?? {}, m, variant),
      limit: includedFor(id, m, variant, a?.rates),
      unit: m === "egress" || m === "storage_size" ? "bytes" : "count",
      reset: m === "storage_size" ? "never" : "cycle",
      resetAt: m === "storage_size" ? null : end,
    }));
    return { status: "ok", meters, plan: a?.plan?.name ?? null };
  } catch (e) {
    return { status: "error", code: e instanceof Error ? e.message : "LP_SB_FAILED" };
  }
}

async function cloudflareUsage(now: Date): Promise<SourceResult> {
  const [token, account] = await Promise.all([
    serverEnv("CLOUDFLARE_API_TOKEN"),
    serverEnv("CLOUDFLARE_ACCOUNT_ID").then(async (v) => v ?? (await serverEnv("R2_ACCOUNT_ID"))),
  ]);
  const missing = [!token && "CLOUDFLARE_API_TOKEN", !account && "CLOUDFLARE_ACCOUNT_ID"].filter(
    Boolean,
  ) as string[];
  if (!token || !account) return { status: "not_configured", missing };
  try {
    const w = utcWindows(now);
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: CLOUDFLARE_QUERY,
        variables: {
          acc: account,
          dayStart: w.dayStart.toISOString(),
          monthStart: w.monthStart.toISOString(),
          now: now.toISOString(),
        },
      }),
    });
    if (!res.ok) return { status: "error", code: `LP_CF_${res.status}` };
    return { status: "ok", meters: parseCloudflare(await res.json(), now) };
  } catch (e) {
    return { status: "error", code: e instanceof Error ? e.message : "LP_CF_FAILED" };
  }
}

export const getUsageMeters = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<UsageMeters> => {
    await requireSuperAdmin(data.accessToken);
    const now = new Date();
    const [supabase, cloudflare] = await Promise.all([supabaseUsage(now), cloudflareUsage(now)]);
    return { supabase, cloudflare, checkedAt: now.toISOString() };
  });
