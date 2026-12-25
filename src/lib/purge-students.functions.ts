import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";
import { z } from "zod";
import { isOwnPhotoKey, photoKeys, r2ObjectUrl } from "@/lib/photo-helpers";
import { PURGE_BATCH, purgeCutoff } from "@/lib/purge-helpers";
import { serverEnv } from "@/lib/server-env";

type Due = {
  id: string;
  branch_id: string;
  photo_path: string | null;
  thumb_path: string | null;
  branches: { org_id: string } | null;
};

/**
 * Step 14B: students in the recycle bin for 30+ days are deleted for good, with their
 * R2 photo + thumbnail (bookings and payments go with them by cascade).
 * Called by the app itself (once a day per phone): an owner or staff login purges its
 * own library, the Super Admin purges every library. Libraries in the recycle bin are
 * skipped — "Delete library forever" removes them whole. A student whose photo can't be
 * removed (R2 not set up or an R2 error) is kept, so no photo is left behind.
 */
export const purgeDueStudents = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<{ purged: number; kept: number }> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: caller, error: callerError } = await admin.auth.getUser(data.accessToken);
    if (callerError || !caller.user) throw new Error("LP_UNAUTHORIZED");
    const uid = caller.user.id;
    const { data: profile } = await admin
      .from("profiles")
      .select("role, org_id")
      .eq("user_id", uid)
      .maybeSingle();
    let orgId: string | null = null;
    if (profile?.role !== "super_admin") {
      orgId = (profile?.org_id as string | null) ?? null;
      if (!orgId) {
        const { data: staff } = await admin
          .from("staff_permissions")
          .select("org_id")
          .eq("user_id", uid)
          .maybeSingle();
        orgId = (staff?.org_id as string | null) ?? null;
      }
      if (!orgId) throw new Error("LP_FORBIDDEN");
    }

    let q = admin
      .from("students")
      .select("id, branch_id, photo_path, thumb_path, branches!inner(org_id)")
      .not("deleted_at", "is", null)
      .lt("deleted_at", purgeCutoff())
      .order("deleted_at", { ascending: true })
      .limit(PURGE_BATCH);
    if (orgId) q = q.eq("branches.org_id", orgId);
    const { data: rows, error } = await q;
    if (error) {
      console.error("purge: list failed", error);
      throw new Error("LP_FAILED");
    }
    const due = (rows ?? []) as unknown as Due[];
    if (due.length === 0) return { purged: 0, kept: 0 };

    // Skip libraries that are themselves in the recycle bin.
    const orgIds = [...new Set(due.map((s) => s.branches?.org_id).filter(Boolean))] as string[];
    const { data: orgs, error: orgError } = await admin
      .from("organizations")
      .select("id, deleted_at")
      .in("id", orgIds);
    if (orgError) throw new Error("LP_FAILED");
    const live = new Set((orgs ?? []).filter((o) => !o.deleted_at).map((o) => o.id as string));

    const [account, keyId, secret, bucket] = await Promise.all([
      serverEnv("R2_ACCOUNT_ID"),
      serverEnv("R2_ACCESS_KEY_ID"),
      serverEnv("R2_SECRET_ACCESS_KEY"),
      serverEnv("R2_BUCKET").then(async (v) => v ?? (await serverEnv("R2_BUCKET_NAME"))),
    ]);
    const r2 =
      account && keyId && secret && bucket
        ? new AwsClient({
            accessKeyId: keyId,
            secretAccessKey: secret,
            service: "s3",
            region: "auto",
          })
        : null;

    const ok: Due[] = [];
    let kept = 0;
    for (const s of due) {
      const org = s.branches?.org_id;
      if (!org || !live.has(org)) continue;
      if (!r2) {
        // No photo storage here: only students without a photo can go.
        if (s.photo_path || s.thumb_path) kept += 1;
        else ok.push(s);
        continue;
      }
      const keys = photoKeys(org, s.branch_id, s.id);
      const targets = new Set([keys.photo, keys.thumb]);
      for (const k of [s.photo_path, s.thumb_path])
        if (k && isOwnPhotoKey(k, org, s.branch_id, s.id)) targets.add(k);
      let removed = true;
      for (const key of targets) {
        const res = await r2.fetch(r2ObjectUrl(account!, bucket!, key), { method: "DELETE" });
        if (!res.ok && res.status !== 404) {
          console.error("purge: R2 delete failed", key, res.status);
          removed = false;
          break;
        }
      }
      if (removed) ok.push(s);
      else kept += 1;
    }
    if (ok.length === 0) return { purged: 0, kept };

    const { data: gone, error: delError } = await admin
      .from("students")
      .delete()
      .in(
        "id",
        ok.map((s) => s.id),
      )
      .not("deleted_at", "is", null)
      .lt("deleted_at", purgeCutoff())
      .select("id, branch_id");
    if (delError) {
      console.error("purge: delete failed", delError);
      throw new Error("LP_FAILED");
    }

    const goneIds = new Set((gone ?? []).map((g) => g.id as string));
    const perOrg = new Map<string, number>();
    for (const s of ok)
      if (goneIds.has(s.id)) {
        const org = s.branches!.org_id;
        perOrg.set(org, (perOrg.get(org) ?? 0) + 1);
      }
    if (perOrg.size)
      await admin.from("audit_log").insert(
        [...perOrg.keys()].map((org) => ({
          org_id: org,
          user_id: uid,
          action: "students.auto_purge",
          entity: "student",
          entity_id: null,
        })),
      );
    return { purged: goneIds.size, kept };
  });
