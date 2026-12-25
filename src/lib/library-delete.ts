/**
 * Step 13C-3: Delete library → recycle bin (30 days, can be restored) → delete forever.
 * Pure helpers here; the permanent delete runs on the server
 * (src/lib/delete-library.functions.ts) because it also removes logins and photos.
 */

export const LIBRARY_RESTORE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The organizations.deleted_at column is missing until the 13C-3 migration runs. */
export function isMissingDeletedAt(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err &&
    (err.code === "42703" || err.code === "PGRST204" || /deleted_at/.test(err.message ?? ""))
  );
}

/** When a library in the bin is removed for good. */
export function purgeAt(deletedAt: string): Date {
  return new Date(new Date(deletedAt).getTime() + LIBRARY_RESTORE_DAYS * DAY_MS);
}

/** Whole days left to restore (0 = due today / overdue). */
export function restoreDaysLeft(deletedAt: string, now: Date = new Date()): number {
  const left = purgeAt(deletedAt).getTime() - now.getTime();
  return left <= 0 ? 0 : Math.ceil(left / DAY_MS);
}

/** 30 days have passed: the library can no longer be restored and is removed for good. */
export function isPurgeDue(deletedAt: string | null, now: Date = new Date()): boolean {
  return !!deletedAt && purgeAt(deletedAt).getTime() <= now.getTime();
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/** Confirm box: the typed text must be the library's name (spaces and capitals don't matter). */
export function nameMatches(typed: string, name: string): boolean {
  return norm(typed).length > 0 && norm(typed) === norm(name);
}

/** Server error codes from deleteLibraryForever, mapped to translations. */
export const DELETE_LIBRARY_ERRORS = [
  "LP_NOT_CONFIGURED",
  "LP_UNAUTHORIZED",
  "LP_FORBIDDEN",
  "LP_NOT_FOUND",
  "LP_NOT_DELETED",
  "LP_PHOTOS_PENDING",
  "LP_MIGRATION_PENDING",
  "LP_FAILED",
] as const;
export type DeleteLibraryError = (typeof DELETE_LIBRARY_ERRORS)[number];

export function deleteLibraryErrorCode(err: unknown): DeleteLibraryError {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return DELETE_LIBRARY_ERRORS.find((c) => msg.includes(c)) ?? "LP_FAILED";
}
