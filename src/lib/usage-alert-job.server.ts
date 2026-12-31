import { createClient } from "@supabase/supabase-js";
import type { ChunkTarget } from "@/lib/cron";
import { serverEnv } from "@/lib/server-env";
import { createUsageAlertJob, type UsageAlertInput } from "@/lib/usage-alert-push";
import { cloudflareUsage, supabaseUsage } from "@/lib/usage-meters.server";

/** Step 7.5 — Worker wiring for the usage-alert cron job (service key, server only). */

async function admin() {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const key = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("LP_NOT_CONFIGURED");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** PostgREST "function not found" (SQL not run yet / schema cache not reloaded). */
export function isMissingFunction(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST202" ||
    err.code === "42883" ||
    /could not find the function/i.test(err.message ?? "")
  );
}

export function parseUsageAlertInput(raw: unknown): UsageAlertInput {
  const r = (raw ?? {}) as { db_bytes?: unknown; targets?: unknown };
  const n = Number(r.db_bytes);
  const targets = (Array.isArray(r.targets) ? r.targets : []).filter(
    (t): t is ChunkTarget =>
      !!t &&
      typeof (t as ChunkTarget).id === "string" &&
      typeof (t as ChunkTarget).endpoint === "string" &&
      typeof (t as ChunkTarget).p256dh === "string" &&
      typeof (t as ChunkTarget).auth === "string",
  );
  return { dbBytes: Number.isFinite(n) && n > 0 ? n : null, targets };
}

export const usageAlertJob = createUsageAlertJob({
  loadInput: async () => {
    const db = await admin();
    const { data, error } = await db.rpc("lp_usage_alert_input");
    if (isMissingFunction(error)) return "missing";
    if (error) throw new Error(`LP_USAGE_INPUT (${error.code ?? "?"})`);
    return parseUsageAlertInput(data);
  },
  loadMeters: async () => {
    const now = new Date();
    const [supabase, cloudflare] = await Promise.all([supabaseUsage(now), cloudflareUsage(now)]);
    return { supabase, cloudflare, checkedAt: now.toISOString() };
  },
  deleteGone: async (ids) => {
    const db = await admin();
    await db.from("push_subscriptions").delete().in("id", ids);
  },
});
