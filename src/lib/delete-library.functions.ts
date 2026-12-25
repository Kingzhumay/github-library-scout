import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";

/**
 * Step 13C-3: Super admin removes a library from the recycle bin for good.
 * Only works on a library that is already soft-deleted (deleted_at set).
 * Order: R2 photos → bookings (seat FK is RESTRICT) → organization (cascades
 * branches, students, payments, plan history, profiles…) → owner/staff logins.
 */
export const deleteLibraryForever = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ accessToken: z.string().min(1), orgId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<{ ok: true; loginsLeft: number }> => {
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

    // 2. Library must be in the recycle bin.
    const { data: org, error: orgError } = await admin
      .from("organizations")
      .select("id, deleted_at")
      .eq("id", data.orgId)
      .maybeSingle();
    if (orgError) throw new Error("LP_FAILED");
    if (!org) throw new Error("LP_NOT_FOUND");
    if (!org.deleted_at) throw new Error("LP_NOT_DELETED");

    const { data: branches, error: branchError } = await admin
      .from("branches")
      .select("id")
      .eq("org_id", data.orgId);
    if (branchError) throw new Error("LP_FAILED");
    const branchIds = (branches ?? []).map((b) => b.id as string);

    // 3. Student photos in R2 (everything under "<org_id>/").
    let hasPhotos = false;
    if (branchIds.length) {
      const { count, error } = await admin
        .from("students")
        .select("id", { count: "exact", head: true })
        .in("branch_id", branchIds)
        .or("photo_path.not.is.null,thumb_path.not.is.null");
      if (error) throw new Error("LP_FAILED");
      hasPhotos = (count ?? 0) > 0;
    }
    const [account, keyId, secret, bucket] = await Promise.all([
      serverEnv("R2_ACCOUNT_ID"),
      serverEnv("R2_ACCESS_KEY_ID"),
      serverEnv("R2_SECRET_ACCESS_KEY"),
      serverEnv("R2_BUCKET").then(async (v) => v ?? (await serverEnv("R2_BUCKET_NAME"))),
    ]);
    if (account && keyId && secret && bucket) {
      const r2 = new AwsClient({
        accessKeyId: keyId,
        secretAccessKey: secret,
        service: "s3",
        region: "auto",
      });
      const base = `https://${account}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}`;
      let token: string | null = null;
      do {
        const list = new URL(base);
        list.searchParams.set("list-type", "2");
        list.searchParams.set("prefix", `${data.orgId}/`);
        if (token) list.searchParams.set("continuation-token", token);
        const res = await r2.fetch(list.toString());
        if (!res.ok) throw new Error("LP_FAILED");
        const xml = await res.text();
        const keys = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => decodeXml(m[1]!));
        for (const key of keys) {
          if (!key.startsWith(`${data.orgId}/`)) continue;
          const path = key.split("/").map(encodeURIComponent).join("/");
          const del = await r2.fetch(`${base}/${path}`, { method: "DELETE" });
          if (!del.ok && del.status !== 404) throw new Error("LP_FAILED");
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml)
          ? decodeXml(
              /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "",
            )
          : null;
      } while (token);
    } else if (hasPhotos) {
      // Photos exist but R2 isn't set up here: keep everything so nothing is orphaned.
      throw new Error("LP_PHOTOS_PENDING");
    }

    // 4. Logins that belong to this library (owner + staff).
    const [{ data: profiles }, { data: staff }] = await Promise.all([
      admin.from("profiles").select("user_id, role").eq("org_id", data.orgId),
      admin.from("staff_permissions").select("user_id").eq("org_id", data.orgId),
    ]);
    const userIds = new Set<string>();
    for (const p of profiles ?? []) if (p.role !== "super_admin") userIds.add(p.user_id as string);
    for (const s of staff ?? []) userIds.add(s.user_id as string);
    userIds.delete(caller.user.id);

    // 5. Data. Bookings first: bookings.seat_id is ON DELETE RESTRICT.
    if (branchIds.length) {
      const { error } = await admin.from("bookings").delete().in("branch_id", branchIds);
      if (error) {
        console.error("delete-library bookings failed", error);
        throw new Error("LP_FAILED");
      }
    }
    const { error: delError } = await admin.from("organizations").delete().eq("id", data.orgId);
    if (delError) {
      console.error("delete-library org failed", delError);
      throw new Error("LP_FAILED");
    }

    // 6. Logins. The library is already gone, so a failure here only leaves an unusable login.
    let loginsLeft = 0;
    for (const id of userIds) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) {
        loginsLeft += 1;
        console.error("delete-library login failed", id, error);
      }
    }

    await admin.from("audit_log").insert({
      org_id: null,
      user_id: caller.user.id,
      action: "library_deleted_forever",
      entity: "organization",
      entity_id: data.orgId,
    });
    return { ok: true, loginsLeft };
  });

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
