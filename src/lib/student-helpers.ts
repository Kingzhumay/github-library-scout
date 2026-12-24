export type StudentStatus = "active" | "left";

export type StudentRow = {
  id: string;
  branch_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  target_exam: string | null;
  photo_path: string | null;
  thumb_path: string | null;
  joined_on: string;
  status: StudentStatus;
  deleted_at: string | null;
};

export const STUDENT_FIELDS =
  "id, branch_id, name, phone, address, target_exam, photo_path, thumb_path, joined_on, status, deleted_at";

export const STUDENTS_PAGE_SIZE = 30;
export const RECYCLE_DAYS = 30;

/** Keeps the last 10 digits of an Indian mobile number; "" when empty, null when invalid. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (!digits) return "";
  const ten = digits.length > 10 && digits.startsWith("91") ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

export type StudentInput = {
  name: string;
  phone: string;
  address: string;
  target_exam: string;
  joined_on: string;
};

export type StudentFormError = "name" | "phone" | "joined";

export function validateStudent(input: StudentInput): StudentFormError | null {
  if (input.name.trim().length < 2) return "name";
  if (normalizePhone(input.phone) === null) return "phone";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.joined_on)) return "joined";
  return null;
}

/** Row payload for insert/update, with empty optional fields stored as null. */
export function studentPayload(input: StudentInput) {
  const empty = (v: string) => (v.trim() ? v.trim() : null);
  return {
    name: input.name.trim(),
    phone: normalizePhone(input.phone) || null,
    address: empty(input.address),
    target_exam: empty(input.target_exam),
    joined_on: input.joined_on,
  };
}

/** Days until a binned student is due for purge (0 = due now). */
export function purgeDaysLeft(deletedAt: string, now: Date = new Date()): number {
  const ms = new Date(deletedAt).getTime() + RECYCLE_DAYS * 86400000 - now.getTime();
  return Math.max(0, Math.ceil(ms / 86400000));
}

/**
 * Permanent delete is allowed only from the recycle bin, and only when no photo
 * is stored (R2 photo cleanup arrives in Step 7b).
 */
export function canPermanentlyDeleteStudent(
  s: Pick<StudentRow, "deleted_at" | "photo_path" | "thumb_path">,
): boolean {
  return !!s.deleted_at && !s.photo_path && !s.thumb_path;
}

/** Escapes characters that have meaning inside a PostgREST ilike/or filter. */
export function searchPattern(q: string): string | null {
  const clean = q
    .trim()
    .replace(/[%_,()*\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean ? `%${clean}%` : null;
}
