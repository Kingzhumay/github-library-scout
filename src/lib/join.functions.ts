import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import { normalizeRefCode, REF_CODE_RE } from "@/lib/referral-helpers";

export type JoinInfo = {
  /** Super Admin's WhatsApp number (platform_settings.admin_contact_number), if set. */
  contact: string | null;
  /** Name of the library whose link this is; null when the code is unknown. */
  referrer: string | null;
};

/**
 * Public (no login): what the /join page needs. Returns only the Super Admin's public
 * contact number and the referring library's name — never phone numbers or ids.
 */
export const getJoinInfo = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ ref: z.string().max(20).optional() }).parse(input))
  .handler(async ({ data }): Promise<JoinInfo> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return { contact: null, referrer: null };
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const ref = normalizeRefCode(data.ref);
    const [setting, org] = await Promise.all([
      admin
        .from("platform_settings")
        .select("value")
        .eq("key", "admin_contact_number")
        .eq("is_public", true)
        .maybeSingle(),
      REF_CODE_RE.test(ref)
        ? admin
            .from("organizations")
            .select("name, deleted_at")
            .eq("referral_code", ref)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    const value = setting.data?.value as unknown;
    const contact = typeof value === "string" && value.trim() ? value.trim() : null;
    const o = org.data as { name: string; deleted_at: string | null } | null;
    return { contact, referrer: o && !o.deleted_at && !org.error ? o.name : null };
  });
