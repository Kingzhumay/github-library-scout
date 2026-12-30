import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { generateTempPassword } from "@/lib/owner-credentials";
import { rememberPassword } from "@/lib/login-passwords";
import { lastPasswordChange, newestSelfChange, type ChangedBy } from "@/lib/login-history";
import { serverEnv } from "@/lib/server-env";

export type LoginRow = {
  userId: string;
  role: "owner" | "staff";
  mobile: string;
  name: string | null;
  orgId: string | null;
  library: string | null;
  mustChange: boolean;
  /** Last password the Super Admin / owner gave; null after they set their own. */
  password: string | null;
  passwordSetAt: string | null;
  /** Last time this login's password changed (given or picked by themselves), and by whom. */
  lastChangeAt: string | null;
  lastChangeBy: ChangedBy | null;
  lastSeenAt: string | null;
};

async function superAdmin(accessToken: string): Promise<{ admin: SupabaseClient; me: string }> {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: caller, error } = await admin.auth.getUser(accessToken);
  if (error || !caller.user) throw new Error("LP_UNAUTHORIZED");
  const { data: p } = await admin
    .from("profiles")
    .select("role")
    .eq("user_id", caller.user.id)
    .maybeSingle();
  if (p?.role !== "super_admin") throw new Error("LP_FORBIDDEN");
  return { admin, me: caller.user.id };
}

const mobileOf = (email: string | undefined) => (email ?? "").split("@")[0] ?? "";

/** Every owner and staff login with its library and the last password given to it. */
export const listLogins = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<{ rows: LoginRow[]; passwordsReady: boolean }> => {
    const { admin } = await superAdmin(data.accessToken);
    const [profiles, orgs, pw, selfLog] = await Promise.all([
      admin
        .from("profiles")
        .select("user_id, role, org_id, must_change_password, last_seen_at")
        .in("role", ["owner", "staff"]),
      admin.from("organizations").select("id, name, owner_name"),
      admin.from("login_passwords").select("user_id, password, set_by, set_at"),
      admin
        .from("audit_log")
        .select("entity_id, created_at")
        .eq("action", "password_self_changed")
        .order("created_at", { ascending: false })
        .limit(5000),
    ]);
    if (profiles.error) throw new Error("LP_FAILED");
    const orgName = new Map<string, { name: string; owner: string | null }>();
    for (const o of (orgs.data ?? []) as { id: string; name: string; owner_name: string | null }[])
      orgName.set(o.id, { name: o.name, owner: o.owner_name });
    const pwBy = new Map<string, { password: string; set_by: string | null; set_at: string }>();
    for (const r of (pw.data ?? []) as {
      user_id: string;
      password: string;
      set_by: string | null;
      set_at: string;
    }[])
      pwBy.set(r.user_id, r);
    const selfAt = newestSelfChange(
      (selfLog.data ?? []) as { entity_id: string | null; created_at: string }[],
    );
    const ownerIds = new Set(
      ((profiles.data ?? []) as { user_id: string; role: string }[])
        .filter((p) => p.role === "owner")
        .map((p) => p.user_id),
    );

    // auth.users for mobile (email) + name; paged 1000 at a time.
    const users = new Map<string, { email: string | undefined; name: string | undefined }>();
    for (let page = 1; page <= 20; page++) {
      const { data: list, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) break;
      for (const u of list.users)
        users.set(u.id, {
          email: u.email,
          name: (u.user_metadata?.["full_name"] as string | undefined) ?? undefined,
        });
      if (list.users.length < 1000) break;
    }

    const rows: LoginRow[] = (
      (profiles.data ?? []) as {
        user_id: string;
        role: "owner" | "staff";
        org_id: string | null;
        must_change_password: boolean;
        last_seen_at: string | null;
      }[]
    ).map((p) => {
      const u = users.get(p.user_id);
      const o = p.org_id ? orgName.get(p.org_id) : undefined;
      const saved = pwBy.get(p.user_id);
      const last = lastPasswordChange(
        saved
          ? { setAt: saved.set_at, byOwner: !!saved.set_by && ownerIds.has(saved.set_by) }
          : null,
        selfAt.get(p.user_id) ?? null,
      );
      return {
        userId: p.user_id,
        role: p.role,
        mobile: mobileOf(u?.email),
        name: u?.name ?? (p.role === "owner" ? (o?.owner ?? null) : null),
        orgId: p.org_id,
        library: o?.name ?? null,
        mustChange: p.must_change_password,
        password: saved?.password ?? null,
        passwordSetAt: saved?.set_at ?? null,
        lastChangeAt: last?.at ?? null,
        lastChangeBy: last?.by ?? null,
        lastSeenAt: p.last_seen_at,
      };
    });
    rows.sort(
      (a, b) =>
        (a.library ?? "").localeCompare(b.library ?? "") ||
        (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1),
    );
    return { rows, passwordsReady: !pw.error };
  });

/** Super Admin sets a new password for any owner / staff login. */
export const setLoginPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: z.string().min(1),
        userId: z.uuid(),
        password: z.string().max(72).optional().default(""),
        mustChange: z.boolean().optional().default(true),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ password: string; saved: boolean }> => {
    const { admin, me } = await superAdmin(data.accessToken);
    const password = data.password.trim() || generateTempPassword();
    if (password.length < 8) throw new Error("LP_WEAK_PASSWORD");
    const { data: p } = await admin
      .from("profiles")
      .select("role, org_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    if (!p || (p.role !== "owner" && p.role !== "staff")) throw new Error("LP_NO_OWNER");
    const { error } = await admin.auth.admin.updateUserById(data.userId, { password });
    if (error) {
      console.error("set-login-password failed", error);
      throw new Error(
        /weak|short|password/i.test(error.message) ? "LP_WEAK_PASSWORD" : "LP_FAILED",
      );
    }
    await admin
      .from("profiles")
      .update({ must_change_password: data.mustChange })
      .eq("user_id", data.userId);
    await rememberPassword(admin, data.userId, password, me);
    const { error: chk } = await admin
      .from("login_passwords")
      .select("user_id")
      .eq("user_id", data.userId)
      .maybeSingle();
    await admin.from("audit_log").insert({
      org_id: p.org_id,
      user_id: me,
      action: "login_password_set",
      entity: "profiles",
      entity_id: data.userId,
    });
    return { password, saved: !chk };
  });
