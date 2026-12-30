import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import type { WaitRow } from "@/lib/waitlist-helpers";
import { versioned } from "@/lib/versioned-query";
import { isRows } from "@/lib/version-cache";

/** Open waiting list (waiting + notified) of a branch, oldest first. */
export function useWaitlist(branchId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["waitlist", branchId],
    enabled: !!branchId && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: (): Promise<WaitRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["waitlist"],
        sub: `waitlist:${branchId}`,
        isData: isRows<WaitRow>,
        fetcher: async (): Promise<WaitRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("waitlist")
            .select("id, branch_id, name, phone, shift_mask, note, status, created_at")
            .eq("branch_id", branchId!)
            .in("status", ["waiting", "notified"])
            .order("created_at")
            .limit(300);
          if (error) throw error;
          return (data ?? []) as WaitRow[];
        },
      }),
  });
}

/** Opens the waiting list popup from anywhere (Home card, Seats, "seat freed" toast). */
export const OPEN_WAITLIST = "lp-open-waitlist";
export function openWaitlist() {
  window.dispatchEvent(new Event(OPEN_WAITLIST));
}
