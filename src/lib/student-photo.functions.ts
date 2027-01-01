import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";
import { z } from "zod";
import {
  READ_URL_TTL,
  UPLOAD_URL_TTL,
  isOwnPhotoKey,
  photoKeys,
  r2ObjectUrl,
} from "@/lib/photo-helpers";
import { serverEnv } from "@/lib/server-env";
import { isMissingFunction } from "@/lib/db-errors";

/**
 * Student photos in a PRIVATE Cloudflare R2 bucket.
 * Secrets (Cloudflare Worker secrets only, never Git/browser):
 *   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (or R2_BUCKET_NAME)
 * Every call uses the caller's own Supabase session, so RLS decides which students
 * they can see; plan lock + staff flag are checked with the same DB functions RLS uses.
 */

type Ctx = { db: SupabaseClient; r2: AwsClient; account: string; bucket: string };

async function context(accessToken: string): Promise<Ctx> {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const anon =
    (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_PUBLISHABLE_KEY"));
  const [account, keyId, secret, bucket] = await Promise.all([
    serverEnv("R2_ACCOUNT_ID"),
    serverEnv("R2_ACCESS_KEY_ID"),
    serverEnv("R2_SECRET_ACCESS_KEY"),
    serverEnv("R2_BUCKET").then(async (v) => v ?? (await serverEnv("R2_BUCKET_NAME"))),
  ]);
  if (!url || !anon || !account || !keyId || !secret || !bucket)
    throw new Error("LP_NOT_CONFIGURED");

  const db = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data, error } = await db.auth.getUser(accessToken);
  if (error || !data.user) throw new Error("LP_UNAUTHORIZED");

  const r2 = new AwsClient({
    accessKeyId: keyId,
    secretAccessKey: secret,
    service: "s3",
    region: "auto",
  });
  return { db, r2, account, bucket };
}

type StudentAccess = {
  id: string;
  branch_id: string;
  org_id: string;
  photo_path: string | null;
  thumb_path: string | null;
  deleted_at: string | null;
};

/** Students the caller can read (RLS), with their org. Missing ids are simply absent. */
async function readStudents(db: SupabaseClient, ids: string[]): Promise<StudentAccess[]> {
  const { data, error } = await db
    .from("students")
    .select("id, branch_id, photo_path, thumb_path, deleted_at, branch:branches(org_id)")
    .in("id", ids);
  if (error) throw new Error("LP_FAILED");
  return (data ?? []).map((r) => {
    const row = r as unknown as Omit<StudentAccess, "org_id"> & {
      branch: { org_id: string } | null;
    };
    return { ...row, org_id: row.branch?.org_id ?? "" };
  });
}

/**
 * Students service usable for this branch (same function RLS uses): plan active and not
 * suspended, or suspended with "Students" kept on by Super Admin (8.8a). Before the 8.8a SQL
 * runs → the old branch_writable().
 */
async function branchWritable(db: SupabaseClient, branchId: string): Promise<boolean> {
  let { data, error } = await db.rpc("branch_service_on", { b: branchId, svc: "students" });
  if (error && isMissingFunction(error))
    ({ data, error } = await db.rpc("branch_writable", { b: branchId }));
  if (error) throw new Error("LP_FAILED");
  return data === true;
}

async function canEditStudents(db: SupabaseClient): Promise<boolean> {
  const { data, error } = await db.rpc("has_flag", { flag: "can_add_students" });
  if (error) throw new Error("LP_FAILED");
  return data === true;
}

async function presign(ctx: Ctx, key: string, method: "PUT" | "GET", ttl: number) {
  const url = new URL(r2ObjectUrl(ctx.account, ctx.bucket, key));
  url.searchParams.set("X-Amz-Expires", String(ttl));
  const signed = await ctx.r2.sign(new Request(url, { method }), { aws: { signQuery: true } });
  return signed.url;
}

const token = z.string().min(1);
const uuid = z.string().uuid();

/** Signed PUT URLs for one student's photo + thumbnail. The browser saves the paths after upload. */
export const prepareStudentPhotoUpload = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: token, studentId: uuid }).parse(input))
  .handler(async ({ data }) => {
    const ctx = await context(data.accessToken);
    const [student] = await readStudents(ctx.db, [data.studentId]);
    if (!student || !student.org_id) throw new Error("LP_NOT_FOUND");
    if (student.deleted_at) throw new Error("LP_FORBIDDEN");
    if (!(await canEditStudents(ctx.db))) throw new Error("LP_FORBIDDEN");
    if (!(await branchWritable(ctx.db, student.branch_id))) throw new Error("LP_LOCKED");
    const keys = photoKeys(student.org_id, student.branch_id, student.id);
    const [photoUrl, thumbUrl] = await Promise.all([
      presign(ctx, keys.photo, "PUT", UPLOAD_URL_TTL),
      presign(ctx, keys.thumb, "PUT", UPLOAD_URL_TTL),
    ]);
    return { photoPath: keys.photo, thumbPath: keys.thumb, photoUrl, thumbUrl };
  });

/** Signed GET URLs (1 hour) for students the caller can see, while the plan is active. */
export const getStudentPhotoUrls = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: token,
        studentIds: z.array(uuid).min(1).max(50),
        size: z.enum(["thumb", "full"]),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<Record<string, string>> => {
    const ctx = await context(data.accessToken);
    const students = await readStudents(ctx.db, data.studentIds);
    const open = new Map<string, boolean>();
    for (const b of new Set(students.map((s) => s.branch_id)))
      open.set(b, await branchWritable(ctx.db, b));
    const out: Record<string, string> = {};
    await Promise.all(
      students.map(async (s) => {
        const key = data.size === "thumb" ? s.thumb_path : s.photo_path;
        if (!open.get(s.branch_id) || !key || !isOwnPhotoKey(key, s.org_id, s.branch_id, s.id))
          return;
        out[s.id] = await presign(ctx, key, "GET", READ_URL_TTL);
      }),
    );
    return out;
  });

/** Recycle bin → delete forever: R2 photo + thumb first, then the student row. */
export const deleteStudentForever = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ accessToken: token, studentId: uuid }).parse(input))
  .handler(async ({ data }) => {
    const ctx = await context(data.accessToken);
    const [student] = await readStudents(ctx.db, [data.studentId]);
    if (!student || !student.org_id) throw new Error("LP_NOT_FOUND");
    if (!student.deleted_at) throw new Error("LP_FORBIDDEN");
    if (!(await canEditStudents(ctx.db))) throw new Error("LP_FORBIDDEN");
    if (!(await branchWritable(ctx.db, student.branch_id))) throw new Error("LP_LOCKED");

    // Always clear the student's own two keys, plus any stored path inside their folder.
    const keys = photoKeys(student.org_id, student.branch_id, student.id);
    const targets = new Set([keys.photo, keys.thumb]);
    for (const k of [student.photo_path, student.thumb_path])
      if (k && isOwnPhotoKey(k, student.org_id, student.branch_id, student.id)) targets.add(k);
    for (const key of targets) {
      const res = await ctx.r2.fetch(r2ObjectUrl(ctx.account, ctx.bucket, key), {
        method: "DELETE",
      });
      // 204 deleted, 404 never existed — both fine. Anything else: keep the row so nothing is orphaned.
      if (!res.ok && res.status !== 404) throw new Error("LP_FAILED");
    }

    const { data: gone, error } = await ctx.db
      .from("students")
      .delete()
      .eq("id", student.id)
      .select("id");
    if (error || !gone?.length) throw new Error("LP_FAILED");
    return { ok: true as const };
  });
