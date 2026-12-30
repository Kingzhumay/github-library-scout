import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BACKUP_SAVED_EVENT, getLastBackup, istDay } from "@/lib/backup";
import {
  buildPurgeReminder,
  dismissReminder,
  isReminderDismissed,
  markPurgeRan,
  purgeRanToday,
  reminderCutoff,
  REMINDER_EVENT,
  type PurgeReminder,
} from "@/lib/purge-helpers";
import { purgeDueStudents } from "@/lib/purge-students.functions";
import { getSupabase } from "@/lib/supabase";
import { STALE_MS } from "@/lib/refresh";

/** Runs the 30-day recycle-bin purge once a day per phone and login (Step 14B). */
export function useAutoPurge(enabled: boolean) {
  const queryClient = useQueryClient();
  const purge = useServerFn(purgeDueStudents);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      const supabase = getSupabase();
      const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
      const session = data.session;
      if (!session || cancelled) return;
      const today = istDay(new Date());
      if (purgeRanToday(session.user.id, today)) return;
      try {
        const res = await purge({ data: { accessToken: session.access_token } });
        markPurgeRan(session.user.id, today);
        if (res.purged > 0) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["students"] }),
            queryClient.invalidateQueries({ queryKey: ["purge-reminder"] }),
          ]);
        }
      } catch (e) {
        // Not set up yet or offline: try again on the next app open.
        console.warn("auto purge skipped", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, purge, queryClient]);
}

/** Owner reminder: deleted students that will be removed within 10 days. */
export function usePurgeReminder(orgId: string | undefined, enabled: boolean) {
  const q = useQuery({
    queryKey: ["purge-reminder", orgId],
    enabled: enabled && !!orgId,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ deleted_at: string | null }[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("students")
        .select("deleted_at, branches!inner(org_id)")
        .eq("branches.org_id", orgId!)
        .not("deleted_at", "is", null)
        .lt("deleted_at", reminderCutoff())
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as { deleted_at: string | null }[];
    },
  });

  // Re-check after a backup or "Later" on this phone (also from the other hook instance).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const events = [BACKUP_SAVED_EVENT, REMINDER_EVENT, "storage"];
    for (const e of events) window.addEventListener(e, bump);
    return () => {
      for (const e of events) window.removeEventListener(e, bump);
    };
  }, []);

  const [reminder, setReminder] = useState<PurgeReminder | null>(null);
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!orgId || !q.data) {
      setReminder(null);
      return;
    }
    const r = buildPurgeReminder(q.data, getLastBackup({ kind: "org", orgId, orgName: "" }));
    setReminder(r);
    setDismissed(r ? isReminderDismissed(orgId, r) : false);
  }, [orgId, q.data, tick]);

  return {
    reminder: enabled ? reminder : null,
    dismissed,
    dismiss: () => {
      if (!orgId || !reminder) return;
      dismissReminder(orgId, reminder);
      setDismissed(true);
    },
  };
}
