import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import { FEE_PLAN_FIELDS, type FeePlan } from "@/lib/fee-plan-helpers";
import { versioned } from "@/lib/versioned-query";
import { isReadyRows } from "@/lib/version-cache";

/**
 * The library's own plans. `ready` is false until the fee_plans migration has run;
 * the booking form then falls back to built-in 1/2/3/6 month + trial choices.
 */
export function useFeePlans(branchId: string | undefined) {
  return useQuery({
    queryKey: ["fee-plans", branchId],
    enabled: !!branchId,
    staleTime: 5 * 60 * 1000,
    queryFn: (): Promise<{ ready: boolean; rows: FeePlan[] }> =>
      versioned({
        branchId: branchId!,
        lists: ["fee_plans"],
        sub: `fee-plans:${branchId}`,
        keep: (d) => d.ready,
        isData: isReadyRows<FeePlan>,
        fetcher: async (): Promise<{ ready: boolean; rows: FeePlan[] }> => {
          const supabase = getSupabase();
          if (!supabase) return { ready: false, rows: [] };
          const { data, error } = await supabase
            .from("fee_plans")
            .select(FEE_PLAN_FIELDS)
            .eq("branch_id", branchId!)
            .order("sort")
            .order("created_at");
          if (error) {
            // 42P01 = table missing; PGRST205 = not in the API schema cache yet.
            const code = (error as { code?: string }).code ?? "";
            if (code === "42P01" || code === "PGRST205" || /fee_plans/.test(error.message ?? ""))
              return { ready: false, rows: [] };
            throw error;
          }
          return {
            ready: true,
            rows: ((data ?? []) as FeePlan[]).map((p) => ({
              ...p,
              price: Number(p.price) || 0,
              locker_fee: Number(p.locker_fee) || 0,
            })),
          };
        },
      }),
  });
}
