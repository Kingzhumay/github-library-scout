import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Owner's own Supabase project (never Lovable Cloud). Public values only:
// VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are set as Cloudflare build variables.
const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;

export const isSupabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

/** Browser-only client. The session lives in the browser, so it is never created during SSR. */
export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured || typeof window === "undefined") return null;
  client ??= createClient(url!, key!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

/** Mobile numbers sign in as <mobile>@librarypro.app (see handoff/spec). */
export const mobileToEmail = (mobile: string) => `${mobile}@librarypro.app`;
