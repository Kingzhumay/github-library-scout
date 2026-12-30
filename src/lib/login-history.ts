/**
 * 30 Dec: "who changed this password last, and when" for Super Admin → Logins.
 * Pure helper so it can be tested. Sources:
 *  - login_passwords.set_at / set_by: last password the Super Admin or owner gave.
 *  - audit_log action "password_self_changed": the person picked their own password
 *    (we only keep the time, never the password they chose).
 */
export type ChangedBy = "self" | "admin" | "owner";

export type LastChange = { at: string; by: ChangedBy } | null;

const ms = (iso: string | null | undefined) => {
  const v = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(v) ? v : null;
};

export function lastPasswordChange(
  given: { setAt: string | null; byOwner: boolean } | null,
  selfChangedAt: string | null,
): LastChange {
  const g = given ? ms(given.setAt) : null;
  const s = ms(selfChangedAt);
  if (g == null && s == null) return null;
  if (s != null && (g == null || s >= g)) return { at: selfChangedAt!, by: "self" };
  return { at: given!.setAt!, by: given!.byOwner ? "owner" : "admin" };
}

/** Newest "password_self_changed" time per user from audit rows (any order). */
export function newestSelfChange(
  rows: readonly { entity_id: string | null; created_at: string }[],
): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (!r.entity_id) continue;
    const prev = out.get(r.entity_id);
    if (!prev || (ms(r.created_at) ?? 0) > (ms(prev) ?? 0)) out.set(r.entity_id, r.created_at);
  }
  return out;
}

/** "30 Dec 2026, 5:40 pm" in IST, always with the date. null for a bad time. */
export function formatChangeTime(iso: string | null | undefined, lang = "en"): string | null {
  const v = ms(iso);
  if (v == null) return null;
  return new Date(v).toLocaleString(lang === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
