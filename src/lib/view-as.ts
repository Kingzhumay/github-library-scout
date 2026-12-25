/**
 * Super admin "view a library's dashboard" mode. Kept in sessionStorage so it ends
 * when the tab closes. The dashboard runs read-only (limits.writable = false) and
 * only shows branches of that library; RLS still protects the data.
 */
export type ViewAs = { id: string; name: string };
const KEY = "lp.viewAsOrg";

export function getViewAs(): ViewAs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<ViewAs>;
    return typeof v.id === "string" && v.id ? { id: v.id, name: String(v.name ?? "") } : null;
  } catch {
    return null;
  }
}

export function startViewAs(v: ViewAs) {
  window.sessionStorage.setItem(KEY, JSON.stringify(v));
}

export function stopViewAs() {
  window.sessionStorage.removeItem(KEY);
}
