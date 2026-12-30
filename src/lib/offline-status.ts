import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";

/**
 * Step 6.6a — "Offline, last updated 4:05 PM".
 *
 * - Online / offline comes from the browser (`navigator.onLine` + online / offline events).
 *   No server call, no polling.
 * - "Last updated" = the newest time a list now on screen was loaded from the server (or its
 *   phone copy was confirmed by the version check). Falls back to any loaded list, else none.
 * - Times are India time (IST). Same IST day → only the time; older → date + time.
 */

type QueryLike = Pick<Query, "state"> & { getObserversCount: () => number };

/** Newest load time (ms) among lists on screen; if none on screen, among all lists. */
export function lastUpdatedAt(queries: readonly QueryLike[]): number | null {
  let onScreen = 0;
  let any = 0;
  for (const q of queries) {
    const at = q.state.dataUpdatedAt;
    if (!Number.isFinite(at) || at <= 0) continue;
    if (at > any) any = at;
    if (q.getObserversCount() > 0 && at > onScreen) onScreen = at;
  }
  const best = onScreen || any;
  return best > 0 ? best : null;
}

const IST = "Asia/Kolkata";

function istDay(ms: number): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: IST });
}

/** "4:05 pm" today (IST), "29 Dec, 4:05 pm" on an older day. null for a bad time. */
export function formatLastUpdated(
  ms: number | null | undefined,
  now: number = Date.now(),
  lang = "en",
): string | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null;
  const locale = lang === "hi" ? "hi-IN" : "en-IN";
  const sameDay = istDay(ms) === istDay(now);
  return new Date(ms).toLocaleString(locale, {
    ...(sameDay ? {} : { day: "numeric", month: "short" }),
    hour: "numeric",
    minute: "2-digit",
    timeZone: IST,
  });
}

function subscribeOnline(cb: () => void): () => void {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

/** true while the browser says there is no internet. Server render = online. */
export function useIsOffline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => typeof navigator !== "undefined" && navigator.onLine === false,
    () => false,
  );
}

function readLastUpdated(qc: QueryClient): number | null {
  return lastUpdatedAt(qc.getQueryCache().getAll());
}

/**
 * Last load time of what is on screen, kept current only while offline (when online nothing
 * is shown, so nothing is watched).
 */
export function useLastUpdated(active: boolean): number | null {
  const qc = useQueryClient();
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setAt(readLastUpdated(qc));
    return qc.getQueryCache().subscribe(() => setAt(readLastUpdated(qc)));
  }, [active, qc]);
  return active ? at : null;
}
