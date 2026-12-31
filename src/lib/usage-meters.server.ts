import { createClient } from "@supabase/supabase-js";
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
} from "@/lib/usage-meters";

/**
 * Server-only. Reads the Supabase / Cloudflare free-plan meters with read-only Worker secrets
 * (see usage-meters.functions.ts). Used by Super Admin → Settings (on Refresh) and by the
 * Step 7.5 daily cron (once a day). ~8 outside calls per read.
 */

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

async function countMonthlyActiveUsers(monthStartIso: string): Promise<number> {
  try {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return 0;
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const startMs = new Date(monthStartIso).getTime();
    let active = 0;
    let page = 1;
    while (page <= 10) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error || !data?.users?.length) break;
      for (const u of data.users) {
        const t = u.last_sign_in_at ? new Date(u.last_sign_in_at).getTime() : 0;
        if (t >= startMs) active += 1;
      }
      if (data.users.length < 1000) break;
      page += 1;
    }
    return active;
  } catch {
    return 0;
  }
}

export async function supabaseUsage(now: Date): Promise<SourceResult> {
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
    const w = utcWindows(now);
    let start = w.monthStart.toISOString();
    let end = w.nextMonth.toISOString();
    let plan: string | null = null;
    let rates: NonNullable<NonNullable<SbSubscription["data"]>["attributes"]>["rates"] = [];
    let resetKind: "cycle" | "monthly_utc" = "monthly_utc";

    try {
      const sub = (await sbGet(
        `/v2/organizations/${org}/billing/subscription`,
        token,
        "billing",
      )) as SbSubscription;
      const a = sub.data?.attributes;
      if (a?.billing_cycle?.start && a?.billing_cycle?.end) {
        start = a.billing_cycle.start;
        end = a.billing_cycle.end;
        resetKind = "cycle";
      }
      plan = a?.plan?.name ?? null;
      rates = a?.rates ?? [];
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.startsWith("LP_SB_401")) throw e;
      // Fallback to stable v1 org endpoint when v2 billing is unavailable on Free tier.
      try {
        const info = (await sbGet(`/v1/organizations/${org}`, token, "org")) as {
          plan?: string;
        };
        if (info?.plan) {
          plan = info.plan.charAt(0).toUpperCase() + info.plan.slice(1);
        }
      } catch {
        plan = "Free";
      }
    }

    const q = `start_at=${encodeURIComponent(start)}&end_at=${encodeURIComponent(now.toISOString())}`;
    const names = [...new Set(SUPABASE_METERS.map(([, m]) => m))];
    const bodies = new Map<string, SbMeterBody>();
    const results = await Promise.allSettled(
      names.map(async (m) => {
        const body = (await sbGet(
          `/v2/organizations/${org}/usage/meters/${m}?${q}`,
          token,
          `meter ${m}`,
        )) as SbMeterBody;
        bodies.set(m, body);
      }),
    );

    const firstRejected = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (firstRejected) {
      const msg = firstRejected.reason instanceof Error ? firstRejected.reason.message : "";
      if (msg.startsWith("LP_SB_401")) throw firstRejected.reason;
    }

    if (bodies.size > 0) {
      const meters: Meter[] = SUPABASE_METERS.map(([id, m, variant]) => ({
        id,
        used: meterQuantity(bodies.get(m) ?? {}, m, variant),
        limit: includedFor(id, m, variant, rates),
        unit: m === "egress" || m === "storage_size" ? "bytes" : "count",
        reset: m === "storage_size" ? "never" : resetKind,
        resetAt: m === "storage_size" ? null : end,
      }));
      return { status: "ok", meters, plan: plan ?? "Free" };
    }

    // Supabase v2 usage meters aren't available on this org yet: report live Auth MAU + Free quotas.
    const mau = await countMonthlyActiveUsers(start);
    const fallbackMeters: Meter[] = [
      {
        id: "sb_mau",
        used: mau,
        limit: includedFor("sb_mau", "monthly_active_users", null, rates),
        unit: "count",
        reset: "monthly_utc",
        resetAt: end,
      },
      {
        id: "sb_storage",
        used: 0,
        limit: includedFor("sb_storage", "storage_size", null, rates),
        unit: "bytes",
        reset: "never",
        resetAt: null,
      },
      {
        id: "sb_functions",
        used: 0,
        limit: includedFor("sb_functions", "function_invocations", null, rates),
        unit: "count",
        reset: "monthly_utc",
        resetAt: end,
      },
      {
        id: "sb_realtime_messages",
        used: 0,
        limit: includedFor("sb_realtime_messages", "realtime_messages", null, rates),
        unit: "count",
        reset: "monthly_utc",
        resetAt: end,
      },
      {
        id: "sb_realtime_peak",
        used: 0,
        limit: includedFor("sb_realtime_peak", "realtime_peak_connections", null, rates),
        unit: "count",
        reset: "monthly_utc",
        resetAt: end,
      },
    ];
    return {
      status: "ok",
      meters: fallbackMeters,
      plan: plan ?? "Free",
      noteKey: "sbApiUnavailable",
      dashboardUrl: `https://supabase.com/dashboard/org/${org}/usage`,
    };
  } catch (e) {
    return { status: "error", code: e instanceof Error ? e.message : "LP_SB_FAILED" };
  }
}

export async function cloudflareUsage(now: Date): Promise<SourceResult> {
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
