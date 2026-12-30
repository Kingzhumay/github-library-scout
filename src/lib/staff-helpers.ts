import { z } from "zod";
import { MOBILE_RE } from "@/lib/owner-credentials";

/** Permission flags in staff_permissions, in the order the UI shows them. */
export const STAFF_PERMS = [
  "can_view_seats",
  "can_add_students",
  "can_collect_fees",
  "can_view_expenses",
  "can_view_analytics",
] as const;
/** Only the staff_permissions columns the Staff screen uses (Step 6.6c: no select("*")). */
// Literal string (not .join) so Supabase can type the rows; the test keeps it in sync with STAFF_PERMS.
export const STAFF_PERMS_SELECT =
  "user_id, branch_ids, can_view_seats, can_add_students, can_collect_fees, can_view_expenses, can_view_analytics" as const;
export type StaffPermKey = (typeof STAFF_PERMS)[number];
export type StaffPerms = Record<StaffPermKey, boolean>;

export const NO_PERMS: StaffPerms = {
  can_view_seats: false,
  can_add_students: false,
  can_collect_fees: false,
  can_view_expenses: false,
  can_view_analytics: false,
};
export const ALL_PERMS: StaffPerms = {
  can_view_seats: true,
  can_add_students: true,
  can_collect_fees: true,
  can_view_expenses: true,
  can_view_analytics: true,
};
/** Sensible starting point for a new staff member (front-desk work). */
export const DEFAULT_STAFF_PERMS: StaffPerms = {
  ...NO_PERMS,
  can_view_seats: true,
  can_add_students: true,
  can_collect_fees: true,
};

/** Owners can do everything; staff get exactly their row (missing row = nothing). */
export function effectivePerms(
  role: string | null | undefined,
  row: Partial<StaffPerms> | null | undefined,
): StaffPerms {
  if (role === "owner") return ALL_PERMS;
  if (role !== "staff" || !row) return NO_PERMS;
  const out = { ...NO_PERMS };
  for (const k of STAFF_PERMS) out[k] = row[k] === true;
  return out;
}

/** plans.features.staff must be exactly true (Basic plan has it false). */
export function planAllowsStaff(features: Record<string, unknown> | null | undefined): boolean {
  return features?.["staff"] === true;
}

export const staffEmail = (mobile: string) => `${mobile}@librarypro.app`;

/** "9876543210@librarypro.app" → "9876543210"; anything else → "". */
export function mobileFromEmail(email: string | null | undefined): string {
  const m = /^(\d{10})@librarypro\.app$/i.exec(email ?? "");
  return m ? m[1]! : "";
}

/** Badge text input: "all" when every branch is assigned, otherwise the branch names. */
export function branchSummary(
  branchIds: string[],
  branches: { id: string; name: string }[],
): { all: boolean; names: string[] } {
  const names = branches.filter((b) => branchIds.includes(b.id)).map((b) => b.name);
  const all = branches.length > 0 && branches.every((b) => branchIds.includes(b.id));
  return { all, names };
}

/** Temporary password like Staff@58291, from a cryptographic random source. */
export function generateStaffPassword(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return `Staff@${(10000 + (buf[0]! % 90000)).toString()}`;
}

const permsSchema = z.object({
  can_view_seats: z.boolean(),
  can_add_students: z.boolean(),
  can_collect_fees: z.boolean(),
  can_view_expenses: z.boolean(),
  can_view_analytics: z.boolean(),
});

export const createStaffInput = z.object({
  accessToken: z.string().min(1),
  mobile: z.string().regex(MOBILE_RE),
  branchIds: z.array(z.uuid()).min(1).max(50),
  perms: permsSchema,
});
export const updateStaffInput = z.object({
  accessToken: z.string().min(1),
  userId: z.uuid(),
  branchIds: z.array(z.uuid()).min(1).max(50),
  perms: permsSchema,
});
export const removeStaffInput = z.object({
  accessToken: z.string().min(1),
  userId: z.uuid(),
});
export const staffPhotoInput = z.object({
  accessToken: z.string().min(1),
  userId: z.uuid(),
  has: z.boolean(),
});

/** Staff photos live in the library's own R2 folder, so deleting a library removes them too. */
export function staffPhotoKeys(orgId: string, userId: string) {
  const base = `${orgId}/staff/${userId}`;
  return { photo: `${base}.webp`, thumb: `${base}_thumb.webp` };
}

export const listStaffInput = z.object({ accessToken: z.string().min(1) });

export type StaffMember = {
  userId: string;
  mobile: string;
  branchIds: string[];
  perms: StaffPerms;
  mustChangePassword: boolean;
  /** Signed R2 URLs (1 hour) when the staff member has a photo. */
  photoUrl: string | null;
  thumbUrl: string | null;
};
export type StaffCredentials = { mobile: string; password: string };

export const STAFF_ERRORS = [
  "LP_NOT_CONFIGURED",
  "LP_UNAUTHORIZED",
  "LP_FORBIDDEN",
  "LP_LOCKED",
  "LP_NO_STAFF_PLAN",
  "LP_BAD_BRANCH",
  "LP_DUPLICATE_MOBILE",
  "LP_NOT_FOUND",
  "LP_FAILED",
] as const;
export type StaffErrorCode = (typeof STAFF_ERRORS)[number];

export function staffErrorCode(err: unknown): StaffErrorCode {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return STAFF_ERRORS.find((c) => msg.includes(c)) ?? "LP_FAILED";
}
