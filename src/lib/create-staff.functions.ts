import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";
import { READ_URL_TTL, UPLOAD_URL_TTL, r2ObjectUrl } from "@/lib/photo-helpers";
import {
  STAFF_PERMS,
  STAFF_PERMS_SELECT,
  createStaffInput,
  generateStaffPassword,
  listStaffInput,
  mobileFromEmail,
  planAllowsStaff,
  removeStaffInput,
  staffEmail,
  staffPhotoInput,
  staffPhotoKeys,
  updateStaffInput,
  type StaffCredentials,
  type StaffMember,
  type StaffPerms,
} from "@/lib/staff-helpers";
import { serverEnv } from "@/lib/server-env";
import { rememberPassword } from "@/lib/login-passwords";

const todayIST = () => new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

type OwnerCtx = { admin: SupabaseClient; ownerId: string; orgId: string; branchIds: string[] };

/**
 * Caller must be a signed-in owner whose library is on a plan with staff, not suspended
 * and not expired. `needWritable=false` lets an expired owner still see the list.
 */
async function ownerContext(accessToken: string, needWritable = true): Promise<OwnerCtx> {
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
  const { data: profile } = await admin
    .from("profiles")
    .select("role, org_id")
    .eq("user_id", caller.user.id)
    .maybeSingle();
  if (profile?.role !== "owner" || !profile.org_id) throw new Error("LP_FORBIDDEN");
  const orgId = profile.org_id as string;

  const { data: org } = await admin
    .from("organizations")
    .select("suspended, plan_expiry, plan:plans(features)")
    .eq("id", orgId)
    .maybeSingle();
  const row = org as unknown as {
    suspended: boolean;
    plan_expiry: string | null;
    plan: { features: Record<string, unknown> | null } | null;
  } | null;
  if (!row) throw new Error("LP_FORBIDDEN");
  if (!planAllowsStaff(row.plan?.features)) throw new Error("LP_NO_STAFF_PLAN");
  if (needWritable && (row.suspended || !row.plan_expiry || row.plan_expiry < todayIST()))
    throw new Error("LP_LOCKED");

  const { data: branches } = await admin.from("branches").select("id").eq("org_id", orgId);
  return {
    admin,
    ownerId: caller.user.id,
    orgId,
    branchIds: (branches ?? []).map((b) => b.id as string),
  };
}

function checkBranches(ctx: OwnerCtx, ids: string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length === 0 || unique.some((id) => !ctx.branchIds.includes(id)))
    throw new Error("LP_BAD_BRANCH");
  return unique;
}

/** The target must be a staff profile inside the caller's own library. */
async function assertOwnStaff(ctx: OwnerCtx, userId: string) {
  const { data } = await ctx.admin
    .from("profiles")
    .select("role, org_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data || data.role !== "staff" || data.org_id !== ctx.orgId) throw new Error("LP_NOT_FOUND");
}

async function audit(ctx: OwnerCtx, action: string, entityId: string) {
  await ctx.admin.from("audit_log").insert({
    org_id: ctx.orgId,
    user_id: ctx.ownerId,
    action,
    entity: "staff_permissions",
    entity_id: entityId,
  });
}

type R2 = { r2: AwsClient; account: string; bucket: string };

/** Private R2 bucket (same secrets as student photos). null when not set up. */
async function r2Config(): Promise<R2 | null> {
  const [account, keyId, secret, bucket] = await Promise.all([
    serverEnv("R2_ACCOUNT_ID"),
    serverEnv("R2_ACCESS_KEY_ID"),
    serverEnv("R2_SECRET_ACCESS_KEY"),
    serverEnv("R2_BUCKET").then(async (v) => v ?? (await serverEnv("R2_BUCKET_NAME"))),
  ]);
  if (!account || !keyId || !secret || !bucket) return null;
  const r2 = new AwsClient({
    accessKeyId: keyId,
    secretAccessKey: secret,
    service: "s3",
    region: "auto",
  });
  return { r2, account, bucket };
}

async function presign(c: R2, key: string, method: "PUT" | "GET", ttl: number) {
  const url = new URL(r2ObjectUrl(c.account, c.bucket, key));
  url.searchParams.set("X-Amz-Expires", String(ttl));
  const signed = await c.r2.sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

/** Deletes a staff member's photo + thumbnail. 404 (never uploaded) is fine. */
async function deleteStaffPhoto(c: R2, orgId: string, userId: string): Promise<boolean> {
  const keys = staffPhotoKeys(orgId, userId);
  let ok = true;
  for (const key of [keys.photo, keys.thumb]) {
    const res = await c.r2.fetch(r2ObjectUrl(c.account, c.bucket, key), { method: "DELETE" });
    if (!res.ok && res.status !== 404) ok = false;
  }
  return ok;
}

/** Marks (or clears) the photo on the login's app_metadata, keeping every other key. */
async function setPhotoFlag(ctx: OwnerCtx, userId: string, on: boolean) {
  const { data: u } = await ctx.admin.auth.admin.getUserById(userId);
  const meta = { ...(u.user?.app_metadata ?? {}), photo_v: on ? Date.now() : null };
  const { error } = await ctx.admin.auth.admin.updateUserById(userId, { app_metadata: meta });
  if (error) throw new Error("LP_FAILED");
}

function pickPerms(p: StaffPerms): StaffPerms {
  const out = {} as StaffPerms;
  for (const k of STAFF_PERMS) out[k] = p[k] === true;
  return out;
}

export const createStaff = createServerFn({ method: "POST" })
  .validator((input: unknown) => createStaffInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true; credentials: StaffCredentials }> => {
    const ctx = await ownerContext(data.accessToken);
    const branchIds = checkBranches(ctx, data.branchIds);
    const password = generateStaffPassword();

    const { data: created, error: userError } = await ctx.admin.auth.admin.createUser({
      email: staffEmail(data.mobile),
      password,
      email_confirm: true,
      user_metadata: { mobile: data.mobile },
      app_metadata: { role: "staff" },
    });
    if (userError || !created.user) {
      const dup =
        userError?.code === "email_exists" ||
        /already|registered|exists/i.test(userError?.message ?? "");
      throw new Error(dup ? "LP_DUPLICATE_MOBILE" : "LP_FAILED");
    }
    const userId = created.user.id;

    try {
      const { error: profileError } = await ctx.admin.from("profiles").insert({
        user_id: userId,
        role: "staff",
        org_id: ctx.orgId,
        must_change_password: true,
      });
      if (profileError) throw profileError;
      const { error: permError } = await ctx.admin.from("staff_permissions").insert({
        user_id: userId,
        org_id: ctx.orgId,
        branch_ids: branchIds,
        ...pickPerms(data.perms),
      });
      if (permError) throw permError;
      await audit(ctx, "create_staff", userId);
      await rememberPassword(ctx.admin, userId, password, ctx.ownerId);
    } catch (err) {
      console.error("create-staff failed", err);
      await ctx.admin.auth.admin.deleteUser(userId); // cascades profile + permissions
      throw new Error("LP_FAILED");
    }
    return { success: true, credentials: { mobile: data.mobile, password } };
  });

export const updateStaff = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateStaffInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true }> => {
    const ctx = await ownerContext(data.accessToken);
    await assertOwnStaff(ctx, data.userId);
    const branchIds = checkBranches(ctx, data.branchIds);
    const { error } = await ctx.admin.from("staff_permissions").upsert({
      user_id: data.userId,
      org_id: ctx.orgId,
      branch_ids: branchIds,
      ...pickPerms(data.perms),
    });
    if (error) throw new Error("LP_FAILED");
    await audit(ctx, "update_staff", data.userId);
    return { success: true };
  });

export const removeStaff = createServerFn({ method: "POST" })
  .validator((input: unknown) => removeStaffInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true }> => {
    // Removing access must work even when the plan has expired.
    const ctx = await ownerContext(data.accessToken, false);
    await assertOwnStaff(ctx, data.userId);
    const r2 = await r2Config();
    if (r2) await deleteStaffPhoto(r2, ctx.orgId, data.userId); // best effort; never blocks removal
    await ctx.admin.from("staff_permissions").delete().eq("user_id", data.userId);
    await ctx.admin.from("profiles").delete().eq("user_id", data.userId);
    const { error } = await ctx.admin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error("LP_FAILED");
    await audit(ctx, "remove_staff", data.userId);
    return { success: true };
  });

export const listStaff = createServerFn({ method: "POST" })
  .validator((input: unknown) => listStaffInput.parse(input))
  .handler(async ({ data }): Promise<StaffMember[]> => {
    const ctx = await ownerContext(data.accessToken, false);
    const { data: profiles, error } = await ctx.admin
      .from("profiles")
      .select("user_id, must_change_password")
      .eq("org_id", ctx.orgId)
      .eq("role", "staff");
    if (error) throw new Error("LP_FAILED");
    const ids = (profiles ?? []).map((p) => p.user_id as string);
    if (ids.length === 0) return [];
    const { data: perms } = await ctx.admin
      .from("staff_permissions")
      .select(STAFF_PERMS_SELECT)
      .in("user_id", ids);
    const byId = new Map((perms ?? []).map((p) => [p.user_id as string, p]));
    const r2 = await r2Config();
    const members = await Promise.all(
      (profiles ?? []).map(async (p): Promise<StaffMember> => {
        const userId = p.user_id as string;
        const { data: u } = await ctx.admin.auth.admin.getUserById(userId);
        const row = (byId.get(userId) ?? {}) as Partial<StaffPerms> & { branch_ids?: string[] };
        const hasPhoto = typeof u.user?.app_metadata?.["photo_v"] === "number";
        const keys = staffPhotoKeys(ctx.orgId, userId);
        const [photoUrl, thumbUrl] =
          hasPhoto && r2
            ? await Promise.all([
                presign(r2, keys.photo, "GET", READ_URL_TTL),
                presign(r2, keys.thumb, "GET", READ_URL_TTL),
              ])
            : [null, null];
        return {
          userId,
          mobile: mobileFromEmail(u.user?.email),
          branchIds: row.branch_ids ?? [],
          perms: pickPerms(row as StaffPerms),
          mustChangePassword: p.must_change_password === true,
          photoUrl,
          thumbUrl,
        };
      }),
    );
    return members.sort((a, b) => a.mobile.localeCompare(b.mobile));
  });

/** Owner gives a staff member a fresh temporary password; they must change it on next login. */
export const resetStaffPassword = createServerFn({ method: "POST" })
  .validator((input: unknown) => removeStaffInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true; credentials: StaffCredentials }> => {
    const ctx = await ownerContext(data.accessToken);
    await assertOwnStaff(ctx, data.userId);
    const password = generateStaffPassword();
    const { data: updated, error } = await ctx.admin.auth.admin.updateUserById(data.userId, {
      password,
    });
    if (error || !updated.user) {
      console.error("reset-staff-password failed", error);
      throw new Error("LP_FAILED");
    }
    await ctx.admin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("user_id", data.userId);
    await audit(ctx, "reset_staff_password", data.userId);
    await rememberPassword(ctx.admin, data.userId, password, ctx.ownerId);
    return {
      success: true,
      credentials: { mobile: mobileFromEmail(updated.user.email), password },
    };
  });

/** Signed PUT URLs (10 min) for a staff photo + thumbnail, already compressed in the browser. */
export const prepareStaffPhotoUpload = createServerFn({ method: "POST" })
  .validator((input: unknown) => removeStaffInput.parse(input))
  .handler(async ({ data }) => {
    const ctx = await ownerContext(data.accessToken);
    await assertOwnStaff(ctx, data.userId);
    const r2 = await r2Config();
    if (!r2) throw new Error("LP_NOT_CONFIGURED");
    const keys = staffPhotoKeys(ctx.orgId, data.userId);
    const [photoUrl, thumbUrl] = await Promise.all([
      presign(r2, keys.photo, "PUT", UPLOAD_URL_TTL),
      presign(r2, keys.thumb, "PUT", UPLOAD_URL_TTL),
    ]);
    return { photoUrl, thumbUrl };
  });

/** After upload: has=true marks the photo; has=false deletes it from R2 and clears the mark. */
export const saveStaffPhoto = createServerFn({ method: "POST" })
  .validator((input: unknown) => staffPhotoInput.parse(input))
  .handler(async ({ data }): Promise<{ success: true }> => {
    const ctx = await ownerContext(data.accessToken);
    await assertOwnStaff(ctx, data.userId);
    if (!data.has) {
      const r2 = await r2Config();
      if (!r2) throw new Error("LP_NOT_CONFIGURED");
      if (!(await deleteStaffPhoto(r2, ctx.orgId, data.userId))) throw new Error("LP_FAILED");
    }
    await setPhotoFlag(ctx, data.userId, data.has);
    await audit(ctx, data.has ? "staff_photo_set" : "staff_photo_removed", data.userId);
    return { success: true };
  });
