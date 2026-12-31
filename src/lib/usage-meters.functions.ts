import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import type { UsageMeters } from "@/lib/usage-meters";
import { cloudflareUsage, supabaseUsage } from "@/lib/usage-meters.server";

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

export const getUsageMeters = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<UsageMeters> => {
    await requireSuperAdmin(data.accessToken);
    const now = new Date();
    const [supabase, cloudflare] = await Promise.all([supabaseUsage(now), cloudflareUsage(now)]);
    return { supabase, cloudflare, checkedAt: now.toISOString() };
  });
