import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import {
  createOwnerInput,
  generateTempPassword,
  type OwnerCredentials,
} from "@/lib/owner-credentials";
import { serverEnv } from "@/lib/server-env";
import { rememberPassword } from "@/lib/login-passwords";
import { welcomeAnnouncement } from "@/lib/welcome-message";
import { historyPeriod } from "@/lib/income-helpers";

/** Super admin creates a library (organization), its owner login and first branch. */
export const createOwner = createServerFn({ method: "POST" })
  .validator((input: unknown) => createOwnerInput.parse(input))
  .handler(async ({ data }): Promise<OwnerCredentials> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Caller must be a signed-in super_admin.
    const { data: caller, error: callerError } = await admin.auth.getUser(data.accessToken);
    if (callerError || !caller.user) throw new Error("LP_UNAUTHORIZED");
    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role")
      .eq("user_id", caller.user.id)
      .maybeSingle();
    if (callerProfile?.role !== "super_admin") throw new Error("LP_FORBIDDEN");

    // 2. Plan must exist and be active.
    const { data: plan } = await admin
      .from("plans")
      .select("id")
      .eq("id", data.planId)
      .eq("active", true)
      .maybeSingle();
    if (!plan) throw new Error("LP_INVALID_PLAN");

    // 2b. Referral code (Step 13E-2): must belong to a live library with another phone.
    // The DB trigger lp_guard_referral checks the same rules again on insert.
    let referredBy: string | null = null;
    if (data.referralCode) {
      const { data: ref, error: refError } = await admin
        .from("organizations")
        .select("id, phone, deleted_at")
        .eq("referral_code", data.referralCode)
        .maybeSingle();
      if (refError || !ref || ref.deleted_at) throw new Error("LP_REFERRAL_INVALID");
      const last10 = (p: string | null) => (p ?? "").replace(/\D/g, "").slice(-10);
      if (last10(ref.phone as string | null) === data.mobile) throw new Error("LP_REFERRAL_SELF");
      referredBy = ref.id as string;
    }

    // 3. Auth user for the owner.
    const password = generateTempPassword();
    const { data: created, error: userError } = await admin.auth.admin.createUser({
      email: `${data.mobile}@librarypro.app`,
      password,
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

    // 4. Organization → profile → first branch, undoing earlier steps on failure.
    let orgId: string | null = null;
    try {
      const { data: org, error: orgError } = await admin
        .from("organizations")
        .insert({
          name: data.libraryName,
          owner_name: data.ownerName,
          phone: data.mobile,
          city: data.city || null,
          plan_id: data.planId,
          plan_expiry: data.planExpiry,
          suspended: false,
          ...(referredBy ? { referred_by: referredBy } : {}),
        })
        .select("id")
        .single();
      if (orgError || !org) throw orgError ?? new Error("org");
      orgId = org.id as string;

      const { error: profileError } = await admin.from("profiles").insert({
        user_id: userId,
        role: "owner",
        org_id: orgId,
        must_change_password: true,
      });
      if (profileError) throw profileError;

      const { error: branchError } = await admin
        .from("branches")
        .insert({ org_id: orgId, name: "Main Branch", address: data.city || null });
      if (branchError) throw branchError;

      // Same entry the Income page would add, so it isn't typed twice.
      const period = data.payment ? historyPeriod(null, data.planExpiry) : null;
      if (data.payment && period) {
        const free = data.payment.type === "free_trial";
        const { error: histError } = await admin.from("plan_history").insert({
          org_id: orgId,
          type: data.payment.type,
          mode: free ? "free" : data.payment.mode,
          amount: free ? 0 : data.payment.amount,
          days: period.days,
          start_date: period.start,
          end_date: period.end,
          note: "Added with new library",
        });
        if (histError) throw histError;
      }

      await admin.from("audit_log").insert({
        org_id: orgId,
        user_id: caller.user.id,
        action: "create_owner",
        entity: "organizations",
        entity_id: orgId,
      });
    } catch (err) {
      console.error("create-owner failed", err);
      if (orgId) await admin.from("organizations").delete().eq("id", orgId); // cascades profile + branch
      await admin.auth.admin.deleteUser(userId);
      throw new Error("LP_FAILED");
    }

    await rememberPassword(admin, userId, password, caller.user.id);
    // Best effort: a missing welcome note must never undo a new library.
    try {
      const { error: wErr } = await admin
        .from("announcements")
        .insert(welcomeAnnouncement(orgId as string, data.ownerName, data.libraryName));
      if (wErr) console.warn("welcome announcement not saved", wErr.message);
    } catch (err) {
      console.warn("welcome announcement not saved", err);
    }
    return { mobile: data.mobile, password, libraryName: data.libraryName, orgId: orgId as string };
  });
