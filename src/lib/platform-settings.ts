import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { getSupabase } from "@/lib/supabase";
import { applyPlatformTheme } from "@/lib/theme";
import { parseExpiringDays } from "@/lib/library-insights";

/** Keys the Super Admin edits on the Settings page. */
export const PLATFORM_KEYS = {
  defaultAccent: { key: "default_accent", public: true },
  defaultMode: { key: "default_mode", public: true },
  themeResetAt: { key: "theme_reset_at", public: true },
  contact: { key: "admin_contact_number", public: true },
  appUrl: { key: "public_app_url", public: true },
  /** Step 4.1: days before plan end a library shows as "ending soon". Super Admin only. */
  expiringDays: { key: "expiring_days", public: false },
} as const;

export function usePlatformSetting(key: string) {
  return useQuery({
    queryKey: ["platform-setting", key],
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<string | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", key)
        .maybeSingle();
      if (error) return null;
      return (data as { value: string | null } | null)?.value ?? null;
    },
  });
}

/** Super Admin only (RLS). Inserts the key when it doesn't exist yet. */
export function useSavePlatformSetting() {
  const qc = useQueryClient();
  return async (key: string, value: string | null, isPublic: boolean): Promise<boolean> => {
    const supabase = getSupabase();
    if (!supabase) return false;
    const { error } = await supabase
      .from("platform_settings")
      .upsert({ key, value, is_public: isPublic }, { onConflict: "key" });
    if (error) return false;
    await qc.invalidateQueries({ queryKey: ["platform-setting", key] });
    if (key === PLATFORM_KEYS.contact.key)
      await qc.invalidateQueries({ queryKey: ["admin-contact"] });
    return true;
  };
}

/** Follows the Super Admin's default colour and light / dark on every signed-in phone. */
export function usePlatformAccent(enabled = true) {
  const accent = usePlatformSetting(PLATFORM_KEYS.defaultAccent.key);
  const mode = usePlatformSetting(PLATFORM_KEYS.defaultMode.key);
  const reset = usePlatformSetting(PLATFORM_KEYS.themeResetAt.key);
  const ready = accent.isFetched && mode.isFetched && reset.isFetched;
  useEffect(() => {
    if (enabled && ready)
      applyPlatformTheme({
        accent: accent.data ?? null,
        mode: mode.data ?? null,
        resetAt: reset.data ?? null,
      });
  }, [enabled, ready, accent.data, mode.data, reset.data]);
}

/**
 * Step 4.1: Super Admin's renewal reminder window. Same cached settings read as the
 * other keys (10 min), so no extra call per screen. Missing row → 7.
 */
export function useExpiringDays(): { days: number; ready: boolean } {
  const q = usePlatformSetting(PLATFORM_KEYS.expiringDays.key);
  return { days: parseExpiringDays(q.data), ready: q.isFetched };
}
