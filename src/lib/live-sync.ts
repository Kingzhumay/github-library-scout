import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";
import { keysFor, toneFor, type Change } from "@/lib/live-sync-helpers";
import { playTone, unlockSoundsOnFirstTap } from "@/lib/sounds";

const BACK_AFTER_MS = 2 * 60 * 1000;
const FALLBACK_MS = 2 * 60 * 1000;

/**
 * 27 Dec: keeps every screen fresh without asking the server again and again.
 * - Data stays cached on the phone (fast, few requests).
 * - Supabase Realtime tells us the moment a row changes (another phone, staff, Super Admin);
 *   only the screens that use that table refresh. RLS decides which rows reach this device.
 * - Coming back to the app after 2 min away refreshes what is on screen (fewer repeat fetches
 *   on quick app switches; live updates cover changes in between).
 * - If live updates are not switched on yet (migration pending), the open screen refreshes
 *   every 2 minutes while the app is visible instead.
 */
export function useLiveSync({
  admin,
  orgId,
  branchId,
  enabled = true,
}: {
  admin: boolean;
  orgId?: string | null | undefined;
  branchId?: string | null | undefined;
  enabled?: boolean;
}) {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  useEffect(() => {
    unlockSoundsOnFirstTap();
  }, []);

  // Refresh what's on screen when the user comes back to the app.
  useEffect(() => {
    if (!enabled) return;
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > BACK_AFTER_MS)
        void queryClient.invalidateQueries({ refetchType: "active" });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [enabled, queryClient]);

  useEffect(() => {
    const supabase = getSupabase();
    if (!enabled || !supabase || (!admin && !orgId)) return;

    const pending = new Map<string, string[]>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      for (const key of pending.values()) void queryClient.invalidateQueries({ queryKey: key });
      pending.clear();
    };
    const onChange = (c: Change) => {
      for (const k of keysFor(c.table, admin)) pending.set(k.join("|"), k);
      timer ??= setTimeout(flush, 400);
      const tone = toneFor(c, admin);
      if (!tone) return;
      const id = `${c.table}:${String(c.new["id"] ?? "")}:${tone}`;
      playTone(tone, id);
      if (admin && tone === "payment") toast(t("sa27.live.newPayment"));
      if (tone === "accepted")
        toast.success(t(admin ? "sa27.live.verified" : "sa27.live.accepted"));
      if (tone === "referral")
        toast(t("sa27.live.newReferral", { name: String(c.new["name"] ?? "") }));
    };

    const subs: { table: string; filter?: string }[] = admin
      ? [{ table: "organizations" }, { table: "payment_requests" }, { table: "plan_history" }]
      : [
          { table: "organizations", filter: `id=eq.${orgId}` },
          { table: "payment_requests", filter: `org_id=eq.${orgId}` },
          { table: "plan_history", filter: `org_id=eq.${orgId}` },
          { table: "announcements" },
          ...(branchId
            ? ["students", "bookings", "payments", "expenses", "waitlist"].map((table) => ({
                table,
                filter: `branch_id=eq.${branchId}`,
              }))
            : []),
        ];

    let live = false;
    const channel = supabase.channel(`lp-live-${admin ? "admin" : `${orgId}-${branchId ?? ""}`}`);
    for (const s of subs) {
      channel.on(
        "postgres_changes" as never,
        { event: "*", schema: "public", table: s.table, ...(s.filter ? { filter: s.filter } : {}) },
        (payload: {
          eventType: Change["eventType"];
          new: Record<string, unknown>;
          old: Record<string, unknown>;
        }) =>
          onChange({
            table: s.table,
            eventType: payload.eventType,
            new: payload.new ?? {},
            old: payload.old ?? {},
          }),
      );
    }
    channel.subscribe((status: string) => {
      live = status === "SUBSCRIBED";
    });

    // Fallback while live updates aren't available: refresh the open screen every 2 minutes.
    const poll = setInterval(() => {
      if (!live && document.visibilityState === "visible")
        void queryClient.invalidateQueries({ refetchType: "active" });
    }, FALLBACK_MS);

    return () => {
      clearInterval(poll);
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [enabled, admin, orgId, branchId, queryClient, t]);
}
