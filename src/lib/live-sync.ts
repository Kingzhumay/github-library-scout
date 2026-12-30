import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { fetchVersions, type Versions } from "@/lib/version-cache";
import {
  changedLists,
  countRose,
  justUnlocked,
  LOCK_KEYS,
  onReturn,
  rootsFor,
} from "@/lib/live-sync-helpers";
import { playTone, unlockSoundsOnFirstTap } from "@/lib/sounds";

/**
 * Step 6.4 (replaces the 27 Dec Realtime version): keeps screens fresh with NO open
 * connection and NO polling (Realtime has a 200-connection limit on the free plan).
 * - Screen opens (route change) → one tiny `lp_library_versions` call (shared 3 s with the
 *   lists on that screen). A list changed → only the screens that read it refresh; those
 *   refreshes reuse the same call and the phone copy where nothing changed.
 * - App comes back after 2+ min → everything on screen refreshes (same cheap check).
 * - Library locked (plan over / waiting for Super Admin) → lock rows refresh on every return
 *   and screen change, so the lock opens as soon as payment is verified. Tone + toast then.
 * - Super Admin: pending payment count rising after a refresh → payment tone.
 * - Pull-to-refresh / Refresh buttons: Step 6.5.
 */
export function useLiveSync({
  admin,
  orgId,
  pathname,
  locked,
  pendingCount,
  enabled = true,
}: {
  admin: boolean;
  orgId?: string | null | undefined;
  pathname: string;
  /** Owner's library is locked (limits loaded and not writable). null = not known yet. */
  locked: boolean | null;
  /** Super Admin pending subscription payments (badge). */
  pendingCount?: number | null | undefined;
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const lastSeen = useRef(new Map<string, Versions>());
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  useEffect(() => {
    unlockSoundsOnFirstTap();
  }, []);

  const refreshLock = () => {
    for (const k of LOCK_KEYS) void queryClient.invalidateQueries({ queryKey: [...k] });
  };

  // Screen opens → "anything changed?" for this library.
  useEffect(() => {
    const supabase = getSupabase();
    if (!enabled || admin || !orgId || !supabase) return;
    if (lockedRef.current) refreshLock();
    let stop = false;
    void fetchVersions(supabase, orgId).then((r) => {
      if (stop || r.check !== "ok" || !r.versions) return;
      const prev = lastSeen.current.get(orgId) ?? null;
      lastSeen.current.set(orgId, r.versions);
      for (const root of rootsFor(changedLists(prev, r.versions)))
        void queryClient.invalidateQueries({ queryKey: [root] });
    });
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, admin, orgId, pathname, queryClient]);

  // App comes back → refresh what's on screen (2+ min) or just the lock rows (locked).
  useEffect(() => {
    if (!enabled) return;
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (!hiddenAt) return;
      const r = onReturn(Date.now() - hiddenAt, !admin && lockedRef.current === true);
      hiddenAt = 0;
      if (r.all) void queryClient.invalidateQueries({ refetchType: "active" });
      else if (r.lock) refreshLock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, admin, queryClient]);

  // Lock opened (Super Admin verified / plan extended) → same tone + toast as before.
  const prevLocked = useRef<boolean | null>(null);
  useEffect(() => {
    if (admin || locked === null) return;
    if (justUnlocked(prevLocked.current, locked)) {
      playTone("accepted", `unlock:${orgId ?? ""}:${Date.now()}`);
      toast.success(t("sa27.live.accepted"));
    }
    prevLocked.current = locked;
  }, [admin, locked, orgId, t]);

  // Super Admin: new subscription payment showed up after a refresh.
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (!admin || typeof pendingCount !== "number") return;
    if (countRose(prevCount.current, pendingCount)) {
      playTone("payment", `payreq:${pendingCount}:${Date.now()}`);
      toast(t("sa27.live.newPayment"));
    }
    prevCount.current = pendingCount;
  }, [admin, pendingCount, t]);
}
