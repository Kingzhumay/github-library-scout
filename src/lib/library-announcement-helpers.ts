/**
 * Step 7.4b — owner → students library announcements (table from 7.4a).
 * Pure rules only (no network), so they are easy to test.
 */

/** A row of public.library_announcements. */
export type LibraryAnnouncement = {
  id: string;
  org_id: string;
  title: string;
  message: string;
  source: "owner" | "auto";
  expires_at: string | null;
  pushed_at: string | null;
  push_sent: number;
  created_at: string;
  /** 7.4d2 columns (absent until that SQL runs): all phones / last phone handed out. */
  push_total?: number;
  push_cursor?: string | null;
};

export const LIB_ANN_FIELDS =
  "id, org_id, title, message, source, expires_at, pushed_at, push_sent, created_at";
/** With the 7.4d2 progress columns; falls back to LIB_ANN_FIELDS until that SQL runs. */
export const LIB_ANN_FIELDS_PROGRESS = `${LIB_ANN_FIELDS}, push_total, push_cursor`;

/** Column not there yet (7.4d2 SQL not run): Postgres 42703 / PostgREST PGRST204. */
export function isColumnMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "42703" ||
    err.code === "PGRST204" ||
    /push_total|push_cursor/.test(err.message ?? "")
  );
}

/** Push started but phones still waiting (7.4d3: the owner's open screen sends the rest). */
export function isLibAnnPushPending(
  a: Pick<LibraryAnnouncement, "pushed_at" | "push_cursor">,
): boolean {
  return !!a.pushed_at && !!a.push_cursor;
}

/** Same limits as the table checks in the 7.4a migration. */
export const LIB_ANN_TITLE_MAX = 80;
export const LIB_ANN_MESSAGE_MAX = 1000;
/** Newest first, this many on screen (older ones stay in the database). */
export const LIB_ANN_LIST_MAX = 50;

/** "Show until" choices: days from today (IST), or 0 = no end date. */
export const LIB_ANN_EXPIRY_DAYS = [0, 1, 7, 30] as const;
export type LibAnnExpiry = (typeof LIB_ANN_EXPIRY_DAYS)[number];

export type LibAnnInvalid = "titleEmpty" | "titleLong" | "messageEmpty" | "messageLong";

/** Error key for the form, or null when the text can be saved. */
export function validateLibAnn(title: string, message: string): LibAnnInvalid | null {
  const t = title.trim();
  const m = message.trim();
  if (!t) return "titleEmpty";
  if (t.length > LIB_ANN_TITLE_MAX) return "titleLong";
  if (!m) return "messageEmpty";
  if (m.length > LIB_ANN_MESSAGE_MAX) return "messageLong";
  return null;
}

const IST_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * End time for "show for N days": the end of the Nth day in IST (1 = end of today).
 * 0 = no end date (null).
 */
export function expiryFor(days: LibAnnExpiry, now: number = Date.now()): string | null {
  if (!days) return null;
  const istMidnight = Math.floor((now + IST_MS) / DAY_MS) * DAY_MS - IST_MS;
  return new Date(istMidnight + days * DAY_MS).toISOString();
}

/** Already past its end date (students no longer see it; the owner still does). */
export function isLibAnnExpired(
  a: Pick<LibraryAnnouncement, "expires_at">,
  now: number = Date.now(),
): boolean {
  if (!a.expires_at) return false;
  const end = Date.parse(a.expires_at);
  return Number.isFinite(end) && end <= now;
}

/** Shape check for the saved phone copy. */
export function isLibAnnList(d: unknown): d is { ready: boolean; rows: LibraryAnnouncement[] } {
  if (!d || typeof d !== "object" || Array.isArray(d)) return false;
  const o = d as Record<string, unknown>;
  return (
    typeof o["ready"] === "boolean" &&
    Array.isArray(o["rows"]) &&
    o["rows"].every(
      (r) =>
        !!r &&
        typeof r === "object" &&
        typeof (r as Record<string, unknown>)["id"] === "string" &&
        typeof (r as Record<string, unknown>)["title"] === "string" &&
        typeof (r as Record<string, unknown>)["message"] === "string",
    )
  );
}

/** Table not made yet (42P01) or not in the API cache yet (PGRST205). */
export function isLibAnnMissing(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  return code === "42P01" || code === "PGRST205" || /library_announcements/.test(err.message ?? "");
}

export type AnnSendErrorKey =
  "alreadySent" | "expired" | "locked" | "notSetUp" | "tooMany" | "dbMissing" | "failed";

/** Server error code (message text) -> `libAnn.sendErr.*` key for the 7.4c "Send" button. */
export function annSendErrorKey(message: string): AnnSendErrorKey {
  if (message.includes("LP_ANN_ALREADY_SENT")) return "alreadySent";
  if (message.includes("LP_ANN_EXPIRED")) return "expired";
  if (message.includes("LP_LOCKED") || message.includes("LP_FORBIDDEN")) return "locked";
  if (message.includes("LP_PUSH_NOT_SET_UP")) return "notSetUp";
  if (message.includes("LP_RATE_LIMITED")) return "tooMany";
  if (message.includes("LP_ANN_DB_MISSING")) return "dbMissing";
  if (message.includes("LP_ANN_NOT_STARTED")) return "failed";
  return "failed";
}
