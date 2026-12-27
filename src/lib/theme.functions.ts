import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/server-env";
import type { PlatformTheme } from "@/lib/theme";

const KEYS = ["default_accent", "default_mode", "theme_reset_at"] as const;

/**
 * Public (no login): the Super Admin's theme, so the login and join pages show the same
 * colour and light / dark as the app. Only these three public keys are read.
 */
export const getPublicTheme = createServerFn({ method: "GET" }).handler(
  async (): Promise<PlatformTheme> => {
    const empty: PlatformTheme = { accent: null, mode: null, resetAt: null };
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return empty;
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin
      .from("platform_settings")
      .select("key, value")
      .in("key", [...KEYS])
      .eq("is_public", true);
    if (error || !data) return empty;
    const get = (k: string) => {
      const v = (data as { key: string; value: unknown }[]).find((r) => r.key === k)?.value;
      return typeof v === "string" && v.trim() ? v.trim() : null;
    };
    return {
      accent: get("default_accent"),
      mode: get("default_mode"),
      resetAt: get("theme_reset_at"),
    };
  },
);
