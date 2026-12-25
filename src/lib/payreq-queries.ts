import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { isMissingPaymentTables } from "@/lib/subscription-pricing";

/** Pending owner payments for the Super Admin badge (0 until the 13D-1 migration runs). */
export function usePendingPaymentCount(enabled: boolean) {
  return useQuery({
    queryKey: ["payment-requests", "pending-count"],
    enabled,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<number> => {
      const supabase = getSupabase();
      if (!supabase) return 0;
      const { count, error } = await supabase
        .from("payment_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (error) {
        if (isMissingPaymentTables(error)) return 0;
        throw error;
      }
      return count ?? 0;
    },
  });
}
