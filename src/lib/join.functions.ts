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

const MOBILE = /^[6-9]\d{9}$/;
/** New libraries one referral link may open per day, so a leaked link can't be abused. */
export const JOIN_PER_CODE_PER_DAY = 5;

export const joinSignupInput = z.object({
  libraryName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  mobile: z.string().regex(MOBILE),
  city: z.string().trim().max(80).optional().default(""),
  ref: z.string().max(20),
  password: z.string().min(8).max(72),
  /** Hidden field; people never fill it, bots do. */
  website: z.string().max(200).optional().default(""),
});
export type JoinSignupInput = z.input<typeof joinSignupInput>;

export const JOIN_ERRORS = [
  "LP_NOT_CONFIGURED",
  "LP_REFERRAL_INVALID",
  "LP_REFERRAL_SELF",
  "LP_DUPLICATE_MOBILE",
  "LP_TOO_MANY",
  "LP_FAILED",
] as const;

/**
 * Public (no login): a library invited by a referral link makes its own account.
 * The library is created NOT active (no plan expiry): the owner can sign in and look
 * around, but adding/changing anything stays locked (org_writable) until the first
 * subscription payment is verified by the Super Admin, which sets the expiry.
 */
export const joinSignup = createServerFn({ method: "POST" })
  .validator((input: unknown) => joinSignupInput.parse(input))
  .handler(async ({ data }): Promise<{ mobile: string; libraryName: string }> => {
    if (data.website) throw new Error("LP_FAILED");
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Referral link must belong to a live library with another phone.
    const code = normalizeRefCode(data.ref);
    if (!REF_CODE_RE.test(code)) throw new Error("LP_REFERRAL_INVALID");
    const { data: ref } = await admin
      .from("organizations")
      .select("id, phone, deleted_at")
      .eq("referral_code", code)
      .maybeSingle();
    if (!ref || ref.deleted_at) throw new Error("LP_REFERRAL_INVALID");
    const last10 = (p: string | null) => (p ?? "").replace(/\D/g, "").slice(-10);
    if (last10(ref.phone as string | null) === data.mobile) throw new Error("LP_REFERRAL_SELF");

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("organizations")
      .select("id", { count: "exact", head: true })
      .eq("referred_by", ref.id)
      .gte("created_at", since);
    if ((count ?? 0) >= JOIN_PER_CODE_PER_DAY) throw new Error("LP_TOO_MANY");

    // 2. Plan limits to show while not active: the cheapest active plan.
    const { data: plan } = await admin
      .from("plans")
      .select("id")
      .eq("active", true)
      .order("price", { ascending: true })
      .limit(1)
      .maybeSingle();

    // 3. Login with the password they chose.
    const { data: created, error: userError } = await admin.auth.admin.createUser({
      email: `${data.mobile}@librarypro.app`,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.ownerName, mobile: data.mobile },
      app_metadata: { role: "owner" },
    });
    if (userError || !created.user) {
      const dup =
        userError?.code === "email_exists" ||
        /already|registered|exists/i.test(userError?.message ?? "");
      throw new Error(dup ? "LP_DUPLICATE_MOBILE" : "LP_FAILED");
    }
    const userId = created.user.id;

    let orgId: string | null = null;
    try {
      const { data: org, error: orgError } = await admin
        .from("organizations")
        .insert({
          name: data.libraryName,
          owner_name: data.ownerName,
          phone: data.mobile,
          city: data.city || null,
          plan_id: (plan?.id as string | undefined) ?? null,
          plan_expiry: null, // not active until the first subscription
          suspended: false,
          referred_by: ref.id,
        })
        .select("id")
        .single();
      if (orgError || !org) throw orgError ?? new Error("org");
      orgId = org.id as string;

      const { error: profileError } = await admin.from("profiles").insert({
        user_id: userId,
        role: "owner",
        org_id: orgId,
        must_change_password: false, // they chose it themselves
      });
      if (profileError) throw profileError;

      const { error: branchError } = await admin
        .from("branches")
        .insert({ org_id: orgId, name: "Main Branch", address: data.city || null });
      if (branchError) throw branchError;

      await admin.from("audit_log").insert({
        org_id: orgId,
        user_id: userId,
        action: "join_signup",
        entity: "organizations",
        entity_id: orgId,
      });
    } catch (err) {
      console.error("join-signup failed", err);
      if (orgId) await admin.from("organizations").delete().eq("id", orgId);
      await admin.auth.admin.deleteUser(userId);
      throw new Error("LP_FAILED");
    }
    return { mobile: data.mobile, libraryName: data.libraryName };
  });
