import { useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import type { PaymentMode } from "@/lib/booking-helpers";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { isReadyRows } from "@/lib/version-cache";
import { STALE_MS } from "@/lib/refresh";

export type RefundRow = {
  id: string;
  amount: number | string;
  mode: PaymentMode;
  kind: "refund" | "correction";
  invoice_no: string | null;
  note: string | null;
  refunded_on: string;
  student: { name: string } | null;
};

/** Refund log since `from` (YYYY-MM-DD). `ready` is false until the refunds migration has run. */
export function useRefunds(branchId: string | undefined, from: string, enabled = true) {
  return useQuery({
    queryKey: ["refunds", branchId, from],
    enabled: !!branchId && enabled,
    staleTime: STALE_MS,
    queryFn: (): Promise<{ ready: boolean; rows: RefundRow[] }> =>
      versioned({
        branchId: branchId!,
        lists: ["payments", "students"],
        sub: `refunds:${branchId}:${from}:${todayIST()}`,
        keep: (d) => d.ready,
        isData: isReadyRows<RefundRow>,
        fetcher: async (): Promise<{ ready: boolean; rows: RefundRow[] }> => {
          const supabase = getSupabase();
          if (!supabase) return { ready: false, rows: [] };
          const { data, error } = await supabase
            .from("refunds")
            .select("id, amount, mode, kind, invoice_no, note, refunded_on, student:students(name)")
            .eq("branch_id", branchId!)
            .gte("refunded_on", from)
            .lte("refunded_on", todayIST())
            .order("created_at", { ascending: false })
            .limit(2000);
          if (error) {
            // Table not created yet (migration pending) → show a hint, not an error.
            if (["42P01", "PGRST205", "PGRST200"].includes(String(error.code)))
              return { ready: false, rows: [] };
            throw error;
          }
          return { ready: true, rows: (data ?? []) as unknown as RefundRow[] };
        },
      }),
  });
}

/** Totals of refund rows in [from, to] by kind. */
export function refundTotals(rows: RefundRow[], from: string, to: string) {
  const inRange = rows.filter((r) => r.refunded_on >= from && r.refunded_on <= to);
  const sum = (k: RefundRow["kind"]) =>
    Math.round(
      inRange.filter((r) => r.kind === k).reduce((a, r) => a + (Number(r.amount) || 0), 0) * 100,
    ) / 100;
  return {
    rows: inRange,
    refunded: sum("refund"),
    refundCount: inRange.filter((r) => r.kind === "refund").length,
    corrected: sum("correction"),
    correctionCount: inRange.filter((r) => r.kind === "correction").length,
  };
}
