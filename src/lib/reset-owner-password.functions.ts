import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import {
  generateTempPassword,
  resetOwnerPasswordInput,
  type OwnerCredentials,
} from "@/lib/owner-credentials";
import { serverEnv } from "@/lib/server-env";
import { rememberPassword } from "@/lib/login-passwords";

/**
 * Super admin sets a new password for a library owner who forgot theirs.
 * Passwords are stored hashed, so the old one can never be read back; the
 * new one is returned once so the admin can share it.
 */
export const resetOwnerPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) => resetOwnerPasswordInput.parse(input))
  .handler(async ({ data }): Promise<OwnerCredentials> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");

    const password = data.password.trim() || generateTempPassword();
    if (password.length < 8) throw new Error("LP_WEAK_PASSWORD");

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

    // 2. The library and its owner login.
    const { data: org } = await admin
      .from("organizations")
      .select("id, name, phone")
      .eq("id", data.orgId)
      .maybeSingle();
    if (!org) throw new Error("LP_NO_OWNER");
    const { data: owner } = await admin
      .from("profiles")
      .select("user_id")
      .eq("org_id", data.orgId)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle();
    if (!owner) throw new Error("LP_NO_OWNER");

    // 3. New password, and optionally force a change on next sign-in.
    const { data: updated, error: updateError } = await admin.auth.admin.updateUserById(
      owner.user_id as string,
      { password },
    );
    if (updateError || !updated.user) {
      console.error("reset-owner-password failed", updateError);
      throw new Error(
        /weak|short|password/i.test(updateError?.message ?? "") ? "LP_WEAK_PASSWORD" : "LP_FAILED",
      );
    }
    await admin
      .from("profiles")
      .update({ must_change_password: data.mustChange })
      .eq("user_id", owner.user_id as string);

    await rememberPassword(admin, owner.user_id as string, password, caller.user.id);
    await admin.from("audit_log").insert({
      org_id: data.orgId,
      user_id: caller.user.id,
      action: "owner_password_reset",
      entity: "profiles",
      entity_id: owner.user_id as string,
    });

    const email = updated.user.email ?? "";
    const mobile = email.endsWith("@librarypro.app") ? email.split("@")[0]! : (org.phone as string);
    return { mobile, password, libraryName: org.name as string, orgId: data.orgId };
  });
