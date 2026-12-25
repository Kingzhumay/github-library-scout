/** Shared (browser + server) rules for student photos in the private R2 bucket. */

export const PHOTO_MAX_PX = 480;
export const PHOTO_MAX_BYTES = 40 * 1024;
export const THUMB_MAX_PX = 128;
export const THUMB_MAX_BYTES = 8 * 1024;
/** Signed URL lifetimes (seconds). */
export const UPLOAD_URL_TTL = 10 * 60;
export const READ_URL_TTL = 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** `<org_id>/<branch_id>/<student_id>.webp` and `..._thumb.webp`. */
export function photoKeys(orgId: string, branchId: string, studentId: string) {
  const base = `${orgId}/${branchId}/${studentId}`;
  return { photo: `${base}.webp`, thumb: `${base}_thumb.webp` };
}

/** A stored path is only trusted when it sits under the student's own org/branch folder. */
export function isOwnPhotoKey(
  key: string | null,
  orgId: string,
  branchId: string,
  studentId: string,
) {
  if (!key) return false;
  const k = photoKeys(orgId, branchId, studentId);
  return key === k.photo || key === k.thumb;
}

/** Path-style R2 S3 endpoint for one object. Key segments are URL-encoded. */
export function r2ObjectUrl(accountId: string, bucket: string, key: string): string {
  const path = key.split("/").map(encodeURIComponent).join("/");
  return `https://${accountId}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}/${path}`;
}

/** Error codes thrown by the photo server functions, mapped to translations. */
export const PHOTO_ERRORS = [
  "LP_NOT_CONFIGURED",
  "LP_UNAUTHORIZED",
  "LP_FORBIDDEN",
  "LP_LOCKED",
  "LP_NOT_FOUND",
  "LP_FAILED",
] as const;
export type PhotoError = (typeof PHOTO_ERRORS)[number];

export function photoErrorCode(err: unknown): PhotoError {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return (
    ((PHOTO_ERRORS as readonly string[]).find((c) => msg.includes(c)) as PhotoError) ?? "LP_FAILED"
  );
}
